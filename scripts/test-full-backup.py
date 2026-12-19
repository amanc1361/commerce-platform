#!/usr/bin/env python3
"""Exercise a real snapshot and restore using disposable Compose resources."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[1]
if os.environ.get("COMMERCE_FULL_BACKUP_TEST") != "1":
    raise SystemExit("Set COMMERCE_FULL_BACKUP_TEST=1 to create disposable Docker resources.")
image = os.environ.get("COMMERCE_BACKUP_TEST_BACKEND_IMAGE", "commerce-backend-local-latest:review-37")
spec = importlib.util.spec_from_file_location("backup_store", ROOT / "deploy/template/backup-store.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
project = "commerce-backup-test-" + uuid.uuid4().hex[:8]
with tempfile.TemporaryDirectory(prefix=project) as directory:
    os.chdir(directory)
    Path(".store").mkdir()
    Path(".store/active").write_text("BACKEND_IMAGE=" + image + "\n")
    Path("store.env").write_text("COMPOSE_PROJECT_NAME=" + project + "\n")
    Path(".env.db").write_text("POSTGRES_PASSWORD=backup-test-only\n")
    Path(".env.backend").write_text("SETTINGS_ENCRYPTION_KEY=backup-test-key\n")
    Path("compose.yaml").write_text('''services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_PASSWORD: backup-test-only
      POSTGRES_USER: postgres
      POSTGRES_DB: postgres
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres"]
      interval: 1s
      retries: 60
  backend:
    image: ${BACKEND_IMAGE}
    user: "0"
    healthcheck:
      test: ["CMD", "true"]
      interval: 1s
      retries: 5
    entrypoint: ["sh", "-c", "trap 'exit 0' TERM INT; sleep 3600 & wait"]
    environment:
      DATABASE_URL: postgres://postgres:backup-test-only@postgres/postgres?sslmode=disable
    volumes:
      - media:/data/media
      - imports:/data/imports
      - ''' + str(ROOT / "backend/migrations_v2") + ''':/app/migrations_v2:ro
volumes:
  media:
  imports:
''')
    command = module.compose()
    try:
        module.run(command + ["up", "-d", "--wait", "postgres", "backend"])
        module.run(command + ["run", "--rm", "-T", "--no-deps", "--entrypoint", "/app/migrate", "backend"])
        module.run(command + ["exec", "-T", "postgres", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
                              "INSERT INTO products(slug,name) VALUES('backup-probe','Backup probe');"])
        module.run(command + ["exec", "-T", "backend", "sh", "-ec",
                              "mkdir -p /data/media/.private-products; printf private-file > /data/media/.private-products/probe; printf public-image > /data/media/probe.png"])
        module.create()
        archive, = Path("backups").glob("store-*.tar.gz")
        module.verify(archive, "postgres:18-alpine")
        import tarfile
        import io
        with tarfile.open(archive, "r:gz") as outer:
            with tarfile.open(fileobj=io.BytesIO(outer.extractfile("files.tar").read())) as files:
                assert files.extractfile("media/.private-products/probe").read() == b"private-file"
        running = module.run(command + ["ps", "--status", "running", "--services"], capture_output=True, text=True).stdout.split()
        assert "backend" in running, "Snapshot did not resume the original writer"
        # A corrupt member must fail before any restore container starts.
        broken=Path("broken.tar.gz")
        with tarfile.open(archive,"r:gz") as source,tarfile.open(broken,"w:gz") as output:
            for member in source:
                data=source.extractfile(member).read()
                if member.name=="database.dump":data=b"corrupted dump"
                info=tarfile.TarInfo(member.name);info.size=len(data)
                output.addfile(info,io.BytesIO(data))
        try:module.verify(broken,"postgres:18-alpine")
        except ValueError as error:assert "checksum" in str(error)
        else:raise AssertionError("Corrupt archive was accepted")
        print("Full snapshot includes private files, restores schema/data, and resumes writers.")
    finally:
        subprocess.run(command + ["down", "--volumes", "--remove-orphans"], check=True)
