#!/usr/bin/env python3
"""Restore a complete snapshot into a NEW isolated Compose project only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
import time
import uuid
import urllib.request


def run(command, **kwargs):
    return subprocess.run(command, check=True, **kwargs)


def env_file(path):
    values = {}
    for line in path.read_text().splitlines():
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key] = value
    return values


def extract(archive, destination, allowed):
    for member in archive.getmembers():
        parts = Path(member.name).parts
        if not parts or Path(member.name).is_absolute() or ".." in parts or parts[0] not in allowed or not (member.isfile() or member.isdir()):
            raise ValueError("Invalid snapshot member")
    archive.extractall(destination, filter="data")


def restore(args):
    if not args.apply:
        raise ValueError("Use --apply to create a new isolated restored installation; existing installations are never overwritten")
    if not re.fullmatch(r"[a-z][a-z0-9_-]{2,45}", args.project):
        raise ValueError("Invalid new Compose project name")
    if not 1024 <= args.shop_port <= 65535 or not 1024 <= args.admin_port <= 65535 or args.shop_port == args.admin_port:
        raise ValueError("Use two different loopback ports between 1024 and 65535")
    target = args.target.absolute()
    if target.exists() or target.resolve() != target:
        raise ValueError("Target must be a new real directory")
    for kind in ("container", "volume", "network"):
        command = ["docker", "ps", "-aq"] if kind == "container" else ["docker", kind, "ls", "-q"]
        if run(command + ["--filter", "label=com.docker.compose.project=" + args.project], capture_output=True, text=True).stdout.strip():
            raise ValueError("The requested Compose project already has Docker resources")
    for kind, names in (("volume",("postgres18-data","redis-data","media-data","import-data")),("network",("default",))):
        for name in names:
            if subprocess.run(["docker",kind,"inspect",args.project+"_"+name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:
                raise ValueError("A Docker resource with the restored project's name already exists")
    with tempfile.TemporaryDirectory(prefix="commerce-restore-input-") as temporary:
        root = Path(temporary)
        source = args.archive.resolve()
        if args.identity:
            decrypted = root / "decrypted.tar.gz"
            run(["age", "--decrypt", "--identity", str(args.identity), "--output", str(decrypted), str(source)])
            source = decrypted
        expected = {"manifest.json", "database.dump", "files.tar", "configuration.tar"}
        with tarfile.open(source, "r:gz") as archive:
            members = archive.getmembers()
            if len(members) != 4 or {member.name for member in members} != expected or any(not member.isfile() for member in members):
                raise ValueError("Invalid snapshot layout")
            extract(archive, root, expected)
        manifest = json.loads((root / "manifest.json").read_text())
        if manifest.get("format") != 1 or set(manifest.get("sha256", {})) != expected - {"manifest.json"}:
            raise ValueError("Invalid snapshot manifest")
        for name, checksum in manifest["sha256"].items():
            with (root / name).open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != checksum:
                    raise ValueError("Snapshot checksum mismatch")
        configuration = root / "configuration"
        configuration.mkdir()
        with tarfile.open(root / "configuration.tar") as archive:
            allowed = {"store.env", "store.lock.env", ".env.db", ".env.backend", ".store", "store", "backup-store.py", "restore-store.py", "Caddyfile"}
            allowed.update(member.name for member in archive.getmembers() if "/" not in member.name and re.fullmatch(r"compose[\w.-]*\.yaml", member.name))
            extract(archive, configuration, allowed)
        for required in ("store.env", ".env.backend", "store"):
            if not (configuration / required).is_file():
                raise ValueError("Missing installation configuration: " + required)
        lock = configuration / ".store/active"
        if not lock.is_file():
            lock = configuration / "store.lock.env"
        pins = env_file(lock)
        images = {name: pins[name] for name in ("BACKEND_IMAGE", "ADMIN_IMAGE", "STOREFRONT_IMAGE")}
        if args.backend_image:
            images["BACKEND_IMAGE"] = args.backend_image
            pins["BACKEND_IMAGE"] = args.backend_image
        if any(not re.fullmatch(r"(?:[A-Za-z0-9._:/-]+@)?sha256:[a-f0-9]{64}", image) for image in images.values()):
            raise ValueError("Restore requires immutable image digests")
        for image in images.values():
            run(["docker", "image", "inspect", image], stdout=subprocess.DEVNULL)
        marker = run(["docker", "image", "inspect", "--format", '{{index .Config.Labels "com.commerce.restore-read-only"}}', images["BACKEND_IMAGE"]], capture_output=True, text=True).stdout.strip()
        if marker != "1":
            raise ValueError("Backend image must support read-only restore; use --backend-image with a reviewed compatible digest")
        files = root / "files"
        files.mkdir()
        with tarfile.open(root / "files.tar") as archive:
            extract(archive, files, {"media", "imports"})
        if not (files / "media").is_dir() or not (files / "imports").is_dir():
            raise ValueError("Snapshot is missing media or import files")
        target.mkdir(parents=True, mode=0o700)
        shutil.copytree(configuration, target / ".restore-original")
        for name in ("store", ".env.backend", "store.env"):
            shutil.copy2(configuration / name, target / name)
        shutil.copy2(Path(__file__), target / "restore-store.py")
        shutil.copy2(Path(__file__).with_name("backup-store.py"), target / "backup-store.py")
        (target / ".store").mkdir(mode=0o700)
        lock_bytes = "".join(key + "=" + value + "\n" for key,value in pins.items()).encode()
        (target / ".store/active").write_bytes(lock_bytes)
        (target / "store.lock.env").write_bytes(lock_bytes)
        settings = env_file(target / "store.env")
        settings["STORE_PROJECT_NAME"] = args.project
        (target / "store.env").write_text("".join(key + "=" + value + "\n" for key, value in settings.items()))
        password, redis_password = secrets.token_hex(24), secrets.token_hex(24)
        database = "postgres://commerce:" + password + "@postgres:5432/commerce?sslmode=disable"
        redis = "redis://:" + redis_password + "@redis:6379/0"
        (target / ".env.db").write_text("POSTGRES_USER=commerce\nPOSTGRES_DB=commerce\nPOSTGRES_PASSWORD=" + password + "\nREDIS_PASSWORD=" + redis_password + "\nDATABASE_URL=" + database + "\nREDIS_URL=" + redis + "\n")
        profile = {"SHOP_DOMAIN": settings["SHOP_DOMAIN"], "ADMIN_DOMAIN": settings["ADMIN_DOMAIN"]}
        services = {
            "postgres": {"image": "postgres:18-alpine", "environment": {"POSTGRES_DB": "commerce", "POSTGRES_USER": "commerce", "POSTGRES_PASSWORD": "${POSTGRES_PASSWORD:?}"}, "volumes": ["postgres18-data:/var/lib/postgresql"], "healthcheck": {"test": ["CMD-SHELL", "pg_isready -U commerce -d commerce"], "interval": "5s", "timeout": "5s", "retries": 30}},
            "redis": {"image": "redis:8.4-alpine", "environment": {"REDIS_PASSWORD": "${REDIS_PASSWORD:?}"}, "command": ["sh", "-ec", 'exec redis-server --appendonly yes --requirepass "$REDIS_PASSWORD"'], "volumes": ["redis-data:/data"]},
            "backend": {"image": images["BACKEND_IMAGE"], "env_file": [".env.backend"], "environment": {"DATABASE_URL": "${DATABASE_URL:?}", "REDIS_URL": "${REDIS_URL:?}", "APP_ENV": "production", "APP_ORIGIN": "https://" + profile["SHOP_DOMAIN"], "PUBLIC_API_URL": "https://" + profile["SHOP_DOMAIN"], "MEDIA_BASE_URL": "https://" + profile["SHOP_DOMAIN"] + "/media"}, "volumes": ["media-data:/data/media", "import-data:/data/imports"]},
            "admin": {"image": images["ADMIN_IMAGE"], "environment": {"INTERNAL_API_URL": "http://backend:8080/api/v1", "PUBLIC_URL": "https://" + profile["ADMIN_DOMAIN"], "ADMIN_STOREFRONT_URL": "https://" + profile["SHOP_DOMAIN"]}},
            "storefront": {"image": images["STOREFRONT_IMAGE"], "environment": {"INTERNAL_API_URL": "http://backend:8080/api/v1", "COMMERCE_API_ORIGIN": "http://backend:8080", "PUBLIC_URL": "https://" + profile["SHOP_DOMAIN"], "ADMIN_ORIGIN": "https://" + profile["ADMIN_DOMAIN"], "PORT": "3000", "HOSTNAME": "0.0.0.0"}},
            "caddy": {"image": "caddy:2.11.9-alpine", "ports": [f"127.0.0.1:{args.shop_port}:8080", f"127.0.0.1:{args.admin_port}:8081"], "volumes": ["./Caddyfile:/etc/caddy/Caddyfile:ro"]},
        }
        services["backend"]["environment"]["COMMERCE_RESTORE_READ_ONLY"] = "1"
        services["migrate"] = {"image": images["BACKEND_IMAGE"], "profiles": ["maintenance"], "entrypoint": ["/app/migrate"], "environment": {"DATABASE_URL": "${DATABASE_URL:?}"}}
        # Carry only runtime environment values from the theme override. Never
        # restore old host mounts, shared networks, ports or external volumes.
        override = configuration / "compose.storefront.yaml"
        if override.exists():
            theme = json.loads(override.read_text()).get("services", {}).get("storefront", {})
            environment = theme.get("environment", {})
            if not isinstance(environment, dict):
                raise ValueError("Unsupported storefront environment")
            for name in ("STOREFRONT_THEME", "STOREFRONT_THEME_VERSION"):
                if name in environment:
                    services["storefront"]["environment"][name] = environment[name]
        for service in services.values():
            service["restart"] = "unless-stopped"
        compose_file = {"name": args.project, "services": services, "networks":{"default":{"internal":True}}, "volumes": {name: {} for name in ("postgres18-data", "redis-data", "media-data", "import-data")}}
        (target / "compose.yaml").write_text(json.dumps(compose_file, indent=2) + "\n")
        block = 'http://:PORT {\n @api path /api/v1 /api/v1/* /media/* /torob_api/* /torob/*\n handle @api {\n reverse_proxy backend:8080\n }\n handle {\n reverse_proxy SERVICE:3000\n }\n}\n'
        (target / "Caddyfile").write_text(block.replace("PORT", "8080").replace("SERVICE", "storefront") + block.replace("PORT", "8081").replace("SERVICE", "admin"))
        command = ["docker", "compose", "--env-file", "store.env", "--env-file", ".env.db", "--env-file", ".store/active", "-f", "compose.yaml"]
        execute = lambda arguments, **options: run(command + arguments, cwd=target, **options)
        receipt = {"format": 1, "project": args.project, "snapshot_sha256": manifest["sha256"], "state": "restoring", "loopback_shop_port": args.shop_port, "loopback_admin_port": args.admin_port}
        try:
            execute(["up", "-d", "--wait", "--wait-timeout", "180", "postgres", "redis"])
            with (root / "database.dump").open("rb") as stream:
                execute(["exec", "-T", "postgres", "pg_restore", "--exit-on-error", "--no-owner", "--no-acl", "-U", "commerce", "-d", "commerce"], stdin=stream)
            execute(["run", "--rm", "-T", "--no-deps", "migrate"])
            execute(["exec","-T","postgres","psql","-U","commerce","-d","commerce","-v","ON_ERROR_STOP=1","-c","UPDATE storefront_state SET epoch=gen_random_uuid();"])
            with (root / "files.tar").open("rb") as stream:
                execute(["run", "--rm", "-T", "--no-deps", "--user", "0", "--entrypoint", "sh", "backend", "-ec", "cd /data && tar -xf - && chown -R app:app media imports"], stdin=stream)
            execute(["up", "-d", "backend", "admin", "storefront", "caddy"])
            for _ in range(60):
                result = subprocess.run(command + ["exec", "-T", "backend", "/app/server", "healthcheck"], cwd=target, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                if result.returncode == 0:
                    break
                time.sleep(2)
            else:
                raise RuntimeError("Restored API did not become ready")
            class NoRedirect(urllib.request.HTTPRedirectHandler):
                def redirect_request(self, *arguments, **options):
                    return None
            opener=urllib.request.build_opener(NoRedirect())
            for port, route in ((args.shop_port,"/"),(args.admin_port,"/admin-login")):
                for attempt in range(30):
                    try:
                        with opener.open(f"http://127.0.0.1:{port}{route}",timeout=10) as response:
                            content=response.read((8<<20)+1)
                            if response.status==200 and len(content)<=8<<20 and b"</html>" in content.lower():
                                break
                    except (OSError,ValueError):
                        pass
                    if attempt==29:
                        raise RuntimeError("Restored frontend did not return its own HTML; redirects to the original site are not accepted")
                    time.sleep(2)
            receipt["state"] = "restored-awaiting-tls-and-cutover"
        except BaseException:
            receipt["state"] = "failed-services-stopped"
            subprocess.run(command + ["stop"], cwd=target)
            raise
        finally:
            (target / ".store/restore-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
        print("Restored into a new isolated project: " + str(target))
        print("Original installation and shared databases were not changed. Connect the TLS reverse proxy to the two loopback ports after review; no DNS or public routing was changed.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--target", type=Path, required=True)
    parser.add_argument("--project", required=True)
    parser.add_argument("--shop-port", type=int, required=True)
    parser.add_argument("--admin-port", type=int, required=True)
    parser.add_argument("--identity", type=Path)
    parser.add_argument("--backend-image", help="Reviewed immutable image supporting read-only restore; upgrades only the new isolated database")
    parser.add_argument("--apply", action="store_true")
    restore(parser.parse_args())
