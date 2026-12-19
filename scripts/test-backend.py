#!/usr/bin/env python3
"""Run fresh-install, upgrade and per-package integration checks on disposable DBs."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlsplit, urlunsplit
import uuid

root = Path(__file__).resolve().parents[1]
backend = root / "backend"
dsn = os.environ["DATABASE_URL"]
parsed = urlsplit(dsn)
prefix = "commerce_test_" + uuid.uuid4().hex[:10]
databases = []
container = os.environ.get("COMMERCE_TEST_POSTGRES_CONTAINER")
env = dict(os.environ)
env.pop("TEST_DATABASE_URL", None)
env.setdefault("GOCACHE", str(Path(tempfile.gettempdir()) / "commerce-go-cache"))

def run(command, environment=None, cwd=backend):
    result = subprocess.run(command, env=environment or env, cwd=cwd, text=True, capture_output=True)
    if result.returncode:
        print(result.stdout, result.stderr, flush=True)
        if env.get("GITHUB_ACTIONS") == "true":
            # Keep the actionable failure visible in public check annotations too.
            # Do not include command environments or connection credentials.
            detail = "\n".join((result.stdout + "\n" + result.stderr).splitlines()[-35:])
            detail = detail.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
            print("::error title=Backend validation failed::" + detail, flush=True)
        raise RuntimeError("Check failed: " + command[0])
    return result.stdout.strip()

def connection(database):
    return urlunsplit(parsed._replace(path="/" + database))

def sql(statement, database="postgres"):
    if container:
        command = ["docker", "exec", container, "psql", "-U", os.environ.get("COMMERCE_TEST_DATABASE_USER", "postgres"), "-d", database]
        return run(command + ["-v", "ON_ERROR_STOP=1", "-At", "-c", statement])
    return run(["psql", "--dbname", connection(database), "-v", "ON_ERROR_STOP=1", "-At", "-c", statement])

def create(suffix, template=None):
    name = prefix + "_" + suffix
    assert re.fullmatch(r"[a-z0-9_]+", name)
    statement = f'CREATE DATABASE "{name}"'
    if template:
        statement += f' TEMPLATE "{template}"'
    sql(statement)
    databases.append(name)
    return name

def migrate(database, directory=backend / "migrations_v2"):
    run(["go", "run", "./cmd/migrate"], {**env, "DATABASE_URL": connection(database), "MIGRATIONS_DIR": str(directory)})

try:
    print("Running backend unit checks", flush=True)
    print(run(["go", "test", "./..."]), flush=True)
    base = create("base")
    migrate(base)
    migrate(base)
    print("Fresh install and repeated migration passed", flush=True)
    # A historical file can COMMIT midway and continue with more statements.
    # Even that entire file, including the version record, must roll back on error.
    with tempfile.TemporaryDirectory(prefix="commerce-atomicity-") as temporary:
        probe = Path(temporary, "1000000_atomicity_probe.sql")
        probe.write_text("BEGIN; CREATE TABLE migration_atomicity_probe(value int); COMMIT; SELECT 1/0;")
        failed = subprocess.run(["go", "run", "./cmd/migrate"], cwd=backend, env={**env, "DATABASE_URL": connection(base), "MIGRATIONS_DIR": temporary}, capture_output=True)
        assert failed.returncode != 0
        assert sql("SELECT to_regclass('public.migration_atomicity_probe') IS NULL AND NOT EXISTS(SELECT 1 FROM schema_migrations WHERE version=1000000)", base) == "t"
        probe.write_text("BEGIN; CREATE TABLE migration_atomicity_probe(value int); COMMIT; INSERT INTO migration_atomicity_probe VALUES(42);")
        migrate(base, temporary)
        migrate(base, temporary)
        assert sql("SELECT value FROM migration_atomicity_probe", base) == "42"
    print("Failed migration rolled back entirely and retry succeeded", flush=True)
    upgrade = create("upgrade")
    with tempfile.TemporaryDirectory(prefix="commerce-migrations-") as temporary:
        for source in (backend / "migrations_v2").glob("*.sql"):
            if int(source.name.split("_")[0]) <= 35:
                Path(temporary, source.name).write_bytes(source.read_bytes())
        migrate(upgrade, temporary)
    sql("""INSERT INTO products(id,slug,name) VALUES('10000000-0000-4000-8000-000000000001','upgrade-fixture','Upgrade fixture');
    INSERT INTO product_variants(id,product_id,sku) VALUES('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','UPGRADE-FIXTURE');
    INSERT INTO inventory(variant_id,on_hand) VALUES('10000000-0000-4000-8000-000000000002',7);
    INSERT INTO variant_prices(variant_id,price_rial) VALUES('10000000-0000-4000-8000-000000000002',490000);""", upgrade)
    migrate(upgrade)
    assert sql("SELECT on_hand,price_rial FROM inventory JOIN variant_prices USING(variant_id) WHERE variant_id='10000000-0000-4000-8000-000000000002'", upgrade) == "7|490000"
    print("Upgrade from migration 35 preserved inventory and prices", flush=True)
    packages = sorted({test.parent for tree in ("internal", "cmd") for test in (backend / tree).rglob("*_test.go") if "TEST_DATABASE_URL" in test.read_text()})
    for index, package in enumerate(packages):
        database = create("package_" + str(index), base)
        name = "./" + str(package.relative_to(backend))
        print(run(["go", "test", "-count=1", "-p", "1", name], {**env, "TEST_DATABASE_URL": connection(database)}), flush=True)
    print(f"All {len(packages)} database-backed packages passed", flush=True)
finally:
    for database in reversed(databases):
        sql(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)')
