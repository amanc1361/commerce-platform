#!/usr/bin/env python3
"""Coordinated store snapshots and restore drills in disposable PostgreSQL."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import time
import uuid


def run(command, **kwargs):
    return subprocess.run(command, check=True, **kwargs)


def compose():
    command = ["docker", "compose", "--env-file", "store.env", "--env-file", ".env.db",
               "--env-file", ".store/active", "-f",
               "compose.shared.yaml" if Path(".store/shared").exists() else "compose.yaml"]
    for name in ("compose.storefront.yaml", "compose.local.yaml"):
        if Path(name).exists():
            command += ["-f", name]
    return command


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def create(export_dir=None, recipient=None):
    if bool(export_dir) != bool(recipient):
        raise ValueError("Export requires both --export-dir and --age-recipient")
    if export_dir and (not export_dir.is_dir() or not shutil.which("age")):
        raise ValueError("Export directory must exist and age must be installed")
    command = compose()
    # The caller holds .store/install.lock, also used by the theme worker.
    running = run(command + ["ps", "--status", "running", "--services"], capture_output=True, text=True).stdout.split()
    writers = [service for service in ("backend", "storefront") if service in running]
    destination = Path("backups")
    destination.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=destination) as temporary:
        root = Path(temporary)
        try:
            if writers:
                # Stop the storefront first to drain server-side actions, then API jobs.
                for service in reversed(writers):
                    run(command + ["stop", "--timeout", "45", service])
            with (root / "database.dump").open("wb") as output:
                if Path(".store/shared").exists():
                    dump = command + ["run", "--rm", "-T", "--no-deps", "dbtools", "sh", "-ec", 'exec pg_dump -Fc --dbname="$DATABASE_URL"']
                else:
                    dump = command + ["exec", "-T", "postgres", "sh", "-ec", 'exec pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"']
                run(dump, stdout=output)
            # Use the pinned image and actual Compose volume mappings. Hidden private
            # product files are included by archiving the whole media directory.
            with (root / "files.tar").open("wb") as output:
                run(command + ["run", "--rm", "-T", "--no-deps", "--user", "0", "--entrypoint", "tar", "backend",
                               "-C", "/data", "-cf", "-", "media", "imports"], stdout=output)
            with tarfile.open(root / "configuration.tar", "w") as archive:
                names = ["store.env", "store.lock.env", ".env.db", ".env.backend", ".store", "store", "backup-store.py", "restore-store.py", "Caddyfile"]
                names += sorted(str(p) for p in Path(".").glob("compose*.yaml"))
                for name in names:
                    if not Path(name).exists():
                        continue
                    def exclude_lock(info):
                        return None if info.name == ".store/install.lock" else info
                    archive.add(name, filter=exclude_lock)
            manifest = {"format": 1, "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        "sha256": {name: digest(root / name) for name in ("database.dump", "files.tar", "configuration.tar")}}
            (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
            output = destination / ("store-" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime()) + "-" + uuid.uuid4().hex[:8] + ".tar.gz")
            partial = output.with_suffix(output.suffix + ".partial")
            try:
                with tarfile.open(partial, "w:gz") as archive:
                    for item in sorted(root.iterdir()):
                        archive.add(item, arcname=item.name)
                os.replace(partial, output)
            finally:
                partial.unlink(missing_ok=True)
        finally:
            if writers:
                run(command + ["start", *writers])
        print(output)
        if export_dir:
            encrypted = export_dir / (output.name + ".age")
            partial = export_dir / (encrypted.name + "." + uuid.uuid4().hex + ".partial")
            try:
                with partial.open("xb") as target:
                    run(["age", "--encrypt", "--recipient", recipient, str(output)], stdout=target)
                if encrypted.exists():
                    raise ValueError("Export destination already exists")
                os.replace(partial, encrypted)
            finally:
                partial.unlink(missing_ok=True)
            print(encrypted)
        return output


def verify(path, image):
    # Never extract an arbitrary path, symlink, or device from a supplied backup.
    expected = {"manifest.json", "database.dump", "files.tar", "configuration.tar"}
    with tempfile.TemporaryDirectory(prefix="commerce-restore-") as temporary:
        root = Path(temporary)
        with tarfile.open(path, "r:gz") as archive:
            members = archive.getmembers()
            if len(members) != len(expected) or {m.name for m in members} != expected or any(not m.isfile() for m in members):
                raise ValueError("Invalid backup layout")
            archive.extractall(root, filter="data")
        manifest = json.loads((root / "manifest.json").read_text())
        if manifest.get("format") != 1 or set(manifest.get("sha256", {})) != expected - {"manifest.json"}:
            raise ValueError("Invalid backup manifest")
        for name, checksum in manifest["sha256"].items():
            if digest(root / name) != checksum:
                raise ValueError("Backup checksum mismatch: " + name)
        with tarfile.open(root / "files.tar") as archive:
            for member in archive:
                parts = Path(member.name).parts
                if not parts or parts[0] not in {"media", "imports"} or ".." in parts or not (member.isfile() or member.isdir()):
                    raise ValueError("Invalid stored file path")
            archive.extractall(root / "restored-files", filter="data")
        container = "commerce-restore-" + uuid.uuid4().hex[:12]
        try:
            run(["docker", "run", "--pull=never", "-d", "--name", container, "--network", "none",
                 "-e", "POSTGRES_PASSWORD=restore-drill-only", image], stdout=subprocess.DEVNULL)
            for _ in range(60):
                if subprocess.run(["docker", "exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                    break
                time.sleep(0.5)
            else:
                raise RuntimeError("Restore database did not start")
            with (root / "database.dump").open("rb") as source:
                run(["docker", "exec", "-i", container, "pg_restore", "--exit-on-error", "--no-owner", "--no-acl", "-h", "127.0.0.1", "-U", "postgres", "-d", "postgres"], stdin=source)
            run(["docker", "exec", container, "psql", "-h", "127.0.0.1", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
                 "SELECT count(*) AS products FROM products; SELECT count(*) AS orders FROM orders; SELECT max(version) AS migration FROM schema_migrations;"])
        finally:
            subprocess.run(["docker", "rm", "-fv", container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("Checksums, file extraction and isolated PostgreSQL restore passed.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    snapshot = sub.add_parser("create")
    snapshot.add_argument("--export-dir", type=Path)
    snapshot.add_argument("--age-recipient")
    check = sub.add_parser("verify")
    check.add_argument("archive", type=Path)
    check.add_argument("--postgres-image", default="postgres:18-alpine")
    check.add_argument("--identity", type=Path)
    args = parser.parse_args()
    if args.action == "create":
        create(args.export_dir, args.age_recipient)
    else:
        if args.identity:
            with tempfile.TemporaryDirectory(prefix="commerce-decrypt-") as temporary:
                decrypted = Path(temporary) / "snapshot.tar.gz"
                run(["age", "--decrypt", "--identity", str(args.identity), "--output", str(decrypted), str(args.archive)])
                verify(decrypted, args.postgres_image)
        else:
            verify(args.archive, args.postgres_image)
