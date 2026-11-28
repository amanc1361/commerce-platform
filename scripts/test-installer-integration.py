#!/usr/bin/env python3
"""Test installer initialization against a real, isolated Go API and PostgreSQL."""
import importlib.util
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
spec = importlib.util.spec_from_file_location("finish_install", ROOT / "scripts/finish-install.py")
finish_install = importlib.util.module_from_spec(spec)
spec.loader.exec_module(finish_install)
admin_dsn = os.environ["DATABASE_URL"]
redis_url = os.environ["REDIS_URL"]
database = "commerce_installer_" + uuid.uuid4().hex[:12]
parsed = urllib.parse.urlsplit(admin_dsn)
dsn = urllib.parse.urlunsplit(parsed._replace(path="/" + database))
environment = dict(os.environ, DATABASE_URL=dsn)
environment.setdefault("GOCACHE", "/tmp/commerce-go-cache")
process = None
created = False


def sql(statement, target=admin_dsn):
    return subprocess.run(["psql", "--dbname", target, "-v", "ON_ERROR_STOP=1", "-At", "-c", statement],
                          text=True, capture_output=True, check=True).stdout.strip()


def run(command, **kwargs):
    result = subprocess.run(command, cwd=BACKEND, env=environment, capture_output=True, text=True, **kwargs)
    if result.returncode:
        raise RuntimeError("Integration command failed: " + command[0] + "\n" + result.stderr[-3000:])
    return result.stdout.strip()


try:
    sql('CREATE DATABASE "' + database + '"')
    created = True
    environment["MIGRATIONS_DIR"] = str(BACKEND / "migrations_v2")
    run(["go", "run", "./cmd/migrate"])
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    origin = "http://127.0.0.1:" + str(port)
    with tempfile.TemporaryDirectory(prefix="commerce-installer-") as temporary:
        environment.update(APP_ENV="test", REDIS_URL=redis_url, HTTP_ADDRESS="127.0.0.1:" + str(port),
                           APP_ORIGIN=origin, PUBLIC_API_URL=origin, MEDIA_BASE_URL=origin + "/media",
                           JWT_ACCESS_SECRET=secrets.token_hex(32), JWT_REFRESH_SECRET=secrets.token_hex(32),
                           SETTINGS_ENCRYPTION_KEY=secrets.token_hex(32), PAYMENT_PROVIDER="disabled",
                           SMS_PROVIDER="console", MEDIA_ROOT=temporary + "/media", IMPORT_ROOT=temporary + "/imports")
        with open(temporary + "/api.log", "w") as log:
            process = subprocess.Popen(["go", "run", "./cmd/api"], cwd=BACKEND, env=environment,
                                       stdout=log, stderr=log, start_new_session=True)
            ready = False
            for _ in range(150):
                if process.poll() is not None:
                    raise RuntimeError("The isolated API stopped before readiness")
                try:
                    with urllib.request.urlopen(origin + "/readyz", timeout=1) as response:
                        ready = response.status == 200
                except (urllib.error.URLError, TimeoutError):
                    pass
                if ready:
                    break
                time.sleep(0.2)
            if not ready:
                raise RuntimeError("The isolated API did not become ready")
            password = run(["go", "run", "./cmd/bootstrap-admin", "--username", "owner-admin"])
            assert password and "\n" not in password
            epoch = sql("SELECT epoch::text FROM storefront_state", dsn)
            api = finish_install.API(origin + "/api/v1")
            # A DNS/proxy mismatch must fail before sending credentials.
            try:
                finish_install.finish(api, origin, "owner-admin", password, "Wrong target", "auto", "wrong-epoch")
            except finish_install.SetupError:
                pass
            else:
                raise AssertionError("Wrong DB identity was accepted")
            assert sql("SELECT count(*) FROM storefront_templates WHERE published_release_id IS NOT NULL", dsn) == "0"
            theme = finish_install.finish(api, origin, "owner-admin", password, "فروشگاه نصب خودکار", "auto", epoch)
            assert theme == "reference"
            assert api.request("/store-profile")["name"] == "فروشگاه نصب خودکار"
            published = sql("SELECT string_agg(published_release_id::text,',' ORDER BY id) FROM storefront_templates", dsn)
            assert sql("SELECT count(*) FROM storefront_templates WHERE published_release_id IS NOT NULL", dsn) == "3"
            assert sql("SELECT count(*) FROM products", dsn) == "0", "Installer must not add demo products"
            assert api.request("/storefront/templates/resolve?kind=home")["document"]["theme"] == "reference"
            finish_install.finish(finish_install.API(origin + "/api/v1"), origin, "owner-admin", password,
                                  "Do not overwrite", "auto", epoch)
            assert api.request("/store-profile")["name"] == "فروشگاه نصب خودکار"
            assert sql("SELECT string_agg(published_release_id::text,',' ORDER BY id) FROM storefront_templates", dsn) == published
            duplicate = subprocess.run(["go", "run", "./cmd/bootstrap-admin", "--username", "another-admin"],
                                       cwd=BACKEND, env=environment, capture_output=True)
            assert duplicate.returncode != 0, "Existing administrator was replaced"
            assert sql("SELECT count(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='administrator'", dsn) == "1"
            print("Real installer integration passed: administrator, profile, three published pages, retry preservation and DB identity guard")
finally:
    if process:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        process.wait(timeout=15)
    if created:
        sql('DROP DATABASE "' + database + '" WITH (FORCE)')
