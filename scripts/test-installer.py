#!/usr/bin/env python3
"""Installer API and non-destructive configuration tests (stdlib only)."""
import copy
import importlib.util
import json
import os
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("finish_install", ROOT / "scripts/finish-install.py")
finish_install = importlib.util.module_from_spec(spec)
spec.loader.exec_module(finish_install)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.handle_request()

    def do_POST(self):
        self.handle_request()

    def do_PUT(self):
        self.handle_request()

    def handle_request(self):
        state = self.server.state
        path = self.path.removeprefix("/api/v1")
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length)) if length else None
        state["calls"].append((self.command, path))
        status, result = 200, None
        if path == "/storefront/revision":
            result = {"epoch": state["epoch"]}
        elif path == "/api/commerce/manifest":
            if state["manifest"] is None:
                status = 404
            else:
                result = state["manifest"]
        elif path == "/auth/password":
            if body != {"username": "owner-admin", "password": "test-password-private"}:
                status = 401
            else:
                result = {"access_token": "test-private-token"}
        elif self.headers.get("Authorization") != "Bearer test-private-token":
            status = 401
        elif path in ("/store-profile", "/admin/store-profile"):
            if self.command == "PUT":
                state["profile"] = body
            result = state["profile"]
        elif path == "/admin/storefront/themes":
            state["registered"] = body
            result = body
        elif path == "/admin/storefront/templates":
            result = state["templates"]
        elif path.startswith("/admin/storefront/templates/"):
            identifier = path.split("/")[4]
            template = next(item for item in state["templates"] if item["id"] == identifier)
            if body["revision"] != template["revision"] or state["conflict"]:
                status = 409
            elif path.endswith("/publish"):
                template["published_release_id"] = "published-" + identifier
                result = {"release_id": template["published_release_id"]}
            else:
                template["document"] = body["document"]
                template["revision"] += 1
                result = template
        else:
            status = 404
        # The compiled-theme endpoint is a raw object; all other successful data
        # endpoints use the real platform's data wrapper.
        if path in ("/api/commerce/manifest", "/auth/password"):
            payload = result or {}
        else:
            payload = {"data": result}
        encoded = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


class InstallerAPI(unittest.TestCase):
    def setUp(self):
        self.state = {
            "epoch": "local-database", "profile": {"name": "", "menu_links": []},
            "calls": [], "manifest": None, "conflict": False,
            "templates": [{"id": kind, "kind": kind, "key": "default", "revision": 1,
                           "published_release_id": None, "document": {"version": 1, "theme": "reference", "seo": {},
                           "sections": [{"id": "intro", "type": "hero", "settings": {"title": "My draft"}}]}}
                          for kind in ("home", "product", "category")],
        }
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.state = self.state
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.worker.start()
        self.url = "http://127.0.0.1:" + str(self.server.server_port)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.worker.join()

    def finish(self, **changes):
        options = dict(api=finish_install.API(self.url + "/api/v1"), shop_url=self.url,
                       username="owner-admin", password="test-password-private", name="فروشگاه نمونه",
                       requested_theme="auto", expected_epoch="local-database")
        options.update(changes)
        return finish_install.finish(**options)

    def custom_theme(self, compiled):
        self.state["manifest"] = {"manifest": {"id": "studio", "version": "1.1.0", "contract_version": 1,
                                                  "sections": [{"type": "size-guide"}]}, "sections": compiled}

    def test_publishes_initial_pages_and_preserves_draft_content(self):
        self.assertEqual(self.finish(), "reference")
        self.assertEqual(self.state["profile"]["name"], "فروشگاه نمونه")
        self.assertEqual(self.state["profile"]["menu_links"], [])
        self.assertNotIn("email", self.state["profile"], "TLS email must not be published")
        self.assertTrue(all(item["published_release_id"] for item in self.state["templates"]))
        self.assertEqual(self.state["templates"][0]["document"]["sections"][0]["settings"]["title"], "My draft")

    def test_rerun_preserves_live_content_and_profile(self):
        self.finish()
        original = copy.deepcopy((self.state["profile"], self.state["templates"]))
        self.finish(name="Do not replace the owner name")
        self.assertEqual((self.state["profile"], self.state["templates"]), original)

    def test_wrong_domain_never_receives_administrator_credentials(self):
        with self.assertRaises(finish_install.SetupError):
            self.finish(expected_epoch="different-local-db")
        self.assertNotIn(("POST", "/auth/password"), self.state["calls"])

    def test_uninstalled_sections_are_rejected_before_writes(self):
        self.custom_theme(["size-guide"])
        with self.assertRaises(finish_install.SetupError):
            self.finish()
        self.assertEqual(self.state["profile"]["name"], "")
        self.assertFalse(any(method == "PUT" for method, _ in self.state["calls"]))

    def test_custom_theme_registers_and_pins_manifest_version(self):
        self.custom_theme(["size-guide", "hero"])
        self.assertEqual(self.finish(), "studio")
        self.assertEqual(self.state["registered"]["version"], "1.1.0")
        self.assertTrue(all(item["document"]["theme_version"] == "1.1.0" for item in self.state["templates"]))

    def test_external_frontend_never_falls_back_to_reference(self):
        with self.assertRaisesRegex(finish_install.SetupError, "no default theme"):
            self.finish(requested_theme="external")
        self.assertFalse(any(method in ("PUT", "POST") and path.startswith("/admin/") for method, path in self.state["calls"]))
        self.assertEqual(self.state["profile"]["name"], "")

    def test_external_frontend_is_registered(self):
        self.custom_theme(["size-guide", "hero"])
        self.assertEqual(self.finish(requested_theme="external"), "studio")

    def test_conflict_is_reported_without_credentials(self):
        self.state["conflict"] = True
        with self.assertRaises(finish_install.SetupError) as caught:
            self.finish()
        self.assertIn("409", str(caught.exception))
        self.assertNotIn("test-password", str(caught.exception))


class InstallerConfiguration(unittest.TestCase):
    def test_plan_does_not_create_files(self):
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "new-shop"
            command = ["bash", str(ROOT / "install"), "--plan", "--non-interactive", "--shop", "shop.example.com",
                       "--admin", "admin.example.com", "--email", "owner@example.com", "--name", "فروشگاه",
                       "--dir", str(destination)]
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse(destination.exists())
            command[command.index("admin.example.com")] = "shop.example.com"
            same_domain = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(same_domain.returncode, 0, same_domain.stderr)
            self.assertFalse(destination.exists())

    def test_compose_override_preserves_locked_images(self):
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / "store"
            subprocess.run(["bash", str(ROOT / "new-store"), str(target), "shop.example.com", "admin.example.com", "owner@example.com"], check=True, capture_output=True)
            (target / ".env.db").write_text("POSTGRES_USER=commerce\nPOSTGRES_DB=commerce\nPOSTGRES_PASSWORD=test\nREDIS_PASSWORD=test\nDATABASE_URL=postgres://commerce:test@postgres/commerce\nREDIS_URL=redis://:test@redis/0\n")
            (target / ".env.backend").write_text("PAYMENT_PROVIDER=disabled\n")
            digest = "@sha256:" + "a" * 64
            lock = {key: "ghcr.io/example/" + key.lower() + digest for key in ("BACKEND_IMAGE", "ADMIN_IMAGE", "STOREFRONT_IMAGE")}
            (target / "store.lock.env").write_text("".join(f"{key}={value}\n" for key, value in lock.items()))
            (target / "compose.storefront.yaml").write_text(json.dumps({"services": {"storefront": {"environment": {"STOREFRONT_THEME": "studio"}}}}))
            command = ["docker", "compose", "--env-file", "store.env", "--env-file", ".env.db", "--env-file", "store.lock.env",
                       "-f", "compose.yaml", "-f", "compose.storefront.yaml", "config", "--format", "json"]
            result = subprocess.run(command, cwd=target, capture_output=True, text=True, check=True)
            config = json.loads(result.stdout)
            self.assertEqual(config["services"]["storefront"]["image"], lock["STOREFRONT_IMAGE"])
            self.assertEqual(config["services"]["storefront"]["environment"]["STOREFRONT_THEME"], "studio")
            self.assertEqual(config["services"]["backend"]["environment"]["APP_ENV"], "production")
            # Exercise the actual store wrapper too: it must load the override,
            # including refusing a malformed file rather than silently ignoring it.
            (target / ".store").mkdir()
            (target / ".store/active").write_text((target / "store.lock.env").read_text())
            tools = target / "test-tools"
            tools.mkdir()
            (tools / "curl").write_text("#!/usr/bin/env python3\nimport json,sys\nif any('storefront/revision' in arg for arg in sys.argv):print(json.dumps({'data':{'epoch':'test-instance'}}))\n")
            (tools / "curl").chmod(0o755)
            actual_docker=shutil.which("docker")
            (tools / "docker").write_text("#!/usr/bin/env python3\nimport json,os,sys\nif 'wget' in sys.argv:print(json.dumps({'data':{'epoch':'test-instance'}}))\nelse:os.execv("+repr(actual_docker)+",["+repr(actual_docker)+"]+sys.argv[1:])\n")
            (tools / "docker").chmod(0o755)
            environment = {**os.environ, "PATH": str(tools) + ":" + os.environ["PATH"]}
            checked = subprocess.run(["bash", str(target / "store"), "check"], env=environment, capture_output=True)
            self.assertEqual(checked.returncode, 0, checked.stderr.decode())
            (target / "compose.storefront.yaml").write_text("{invalid: [")
            checked = subprocess.run(["bash", str(target / "store"), "check"], env=environment, capture_output=True)
            self.assertNotEqual(checked.returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
