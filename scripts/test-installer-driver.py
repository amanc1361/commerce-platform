#!/usr/bin/env python3
"""Run the privileged driver in an isolated CI/container host using simulated Docker.

No real Docker socket is used. HTTP/TLS, the Bash driver and finish-install.py are
real; container/database commands are simulated. API/DB integration is tested by
test-installer-integration.py separately.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
if os.geteuid() != 0 or os.environ.get("COMMERCE_INSTALLER_DRIVER_TEST") != "1":
    raise SystemExit("Run only in an isolated test container/CI host with COMMERCE_INSTALLER_DRIVER_TEST=1")

spec = importlib.util.spec_from_file_location("installer_tests", ROOT / "scripts/test-installer.py")
tests = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tests)


class Handler(tests.Handler):
    def handle_request(self):
        if self.path in ("/", "/shop", "/admin-login"):
            self.send_response(200)
            self.send_header("Content-Length", "5")
            self.end_headers()
            self.wfile.write(b"Ready")
        elif self.path == "/api/v1/store-profile" and self.command == "GET":
            payload = json.dumps({"data": self.server.state["profile"]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        else:
            super().handle_request()


DOCKER = r'''#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
root=Path(os.environ['HARNESS_DIR']);args=sys.argv[1:]
with (root/'docker.calls').open('a')as log:log.write(json.dumps(args)+'\n')
if args[:2]==['image','inspect']:
 print(args[2].rsplit(':',1)[0]+'@sha256:'+'a'*64)
elif args and args[0]=='ps':
 if (root/'serve').exists():print('fixture-caddy')
elif args and args[0]=='compose':
 if 'up'in args and 'caddy'in args:(root/'serve').touch()
 if 'pg_dump'in ' '.join(args):print('disposable backup fixture')
 if 'SELECT EXISTS'in ' '.join(args):
  if "r.code= 'administrator'"not in ' '.join(args):raise SystemExit('Malformed administrator SQL')
  print('t'if(root/'bootstrapped').exists()else'f')
 if 'SELECT epoch'in ' '.join(args):print('local-database')
 if 'wget'in args:print(json.dumps({'data':{'epoch':'local-database'}}))
 if '/app/bootstrap-admin'in args:
  with(root/'bootstrap.calls').open('a')as log:log.write('called\n')
  (root/'bootstrapped').touch();print('test-password-private')
'''


with tempfile.TemporaryDirectory(prefix="commerce-driver-") as temporary:
    work = Path(temporary)
    tools = work / "tools"
    tools.mkdir()
    (tools / "docker").write_text(DOCKER)
    (tools / "docker").chmod(0o755)
    certificate, key = work / "tls.crt", work / "tls.key"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-keyout", str(key), "-out", str(certificate), "-subj", "/CN=shop.installer.test",
                    "-addext", "subjectAltName=DNS:shop.installer.test,DNS:admin.installer.test"],
                   check=True, capture_output=True)
    # Reuse only the fixture data, not its unprivileged HTTP server lifecycle.
    state = {"epoch": "local-database", "profile": {"name": "", "menu_links": []}, "calls": [],
             "manifest": None, "conflict": True, "templates": [
                 {"id": kind, "kind": kind, "key": "default", "revision": 1,
                  "published_release_id": None, "document": {"version": 1, "theme": "reference", "seo": {},
                  "sections": [{"id": "intro", "type": "hero", "settings": {"title": "Draft content"}}]}}
                 for kind in ("home", "product", "category")
             ]}
    server = ThreadingHTTPServer(("0.0.0.0", 443), Handler, bind_and_activate=False)
    server.state = state
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certificate, key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    activated = threading.Event()
    stopping = threading.Event()

    def serve():
        while not (work / "serve").exists():
            if stopping.wait(0.03):
                return
        server.server_bind()
        server.server_activate()
        activated.set()
        server.serve_forever()

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    hosts = Path("/etc/hosts")
    original_hosts = hosts.read_text()
    environment = dict(os.environ, PATH=str(tools) + ":" + os.environ["PATH"], HARNESS_DIR=str(work),
                       SSL_CERT_FILE=str(certificate), CURL_CA_BUNDLE=str(certificate),
                       NO_PROXY="shop.installer.test,admin.installer.test,localhost,127.0.0.1",
                       no_proxy="shop.installer.test,admin.installer.test,localhost,127.0.0.1")
    destination = work / "store"
    command = ["bash", str(ROOT / "install"), "--non-interactive", "--shop", "shop.installer.test",
               "--admin", "admin.installer.test", "--email", "owner@example.com", "--name", "فروشگاه تست",
               "--dir", str(destination), "--source-dir", str(ROOT)]

    def run():
        result = subprocess.run(command, env=environment, text=True, capture_output=True, timeout=90)
        if "test-password-private" in result.stdout + result.stderr:
            raise AssertionError("The driver printed administrator credentials")
        return result

    try:
        hosts.write_text(original_hosts + "\n127.0.0.1 shop.installer.test admin.installer.test\n")
        failed = run()
        assert failed.returncode != 0, "API conflict was ignored"
        assert (destination / ".store/initial-admin-password.txt").exists(), failed.stdout + failed.stderr
        assert not (destination / ".store/setup-complete").exists()
        password = (destination / ".store/initial-admin-password.txt").read_bytes()
        state["conflict"] = False
        resumed = run()
        assert resumed.returncode == 0, resumed.stdout + resumed.stderr
        assert (destination / ".store/setup-complete").exists()
        assert all(item["published_release_id"] for item in state["templates"])
        assert (destination / ".store/initial-admin-password.txt").read_bytes() == password
        assert (work / "bootstrap.calls").read_text().count("called") == 1
        assert (destination / ".store/initial-admin-password.txt").stat().st_mode & 0o077 == 0
        assert (destination / "compose.storefront.yaml").is_file()
        state["profile"]["name"] = "Owner changed this name"
        snapshot = copy.deepcopy((state["profile"], state["templates"]))
        calls_before = (work / "docker.calls").read_text().count('"pull"')
        repeated = run()
        assert repeated.returncode == 0, repeated.stdout + repeated.stderr
        assert snapshot == (state["profile"], state["templates"])
        assert (work / "docker.calls").read_text().count('"pull"') == calls_before
        assert (work / "bootstrap.calls").read_text().count("called") == 1
        print("Privileged driver passed: HTTPS, recoverable API failure, preserved credentials/data, published pages and non-destructive repeat")
    finally:
        stopping.set()
        if activated.is_set():
            server.shutdown()
        server.server_close()
        thread.join(timeout=3)
        hosts.write_text(original_hosts)
