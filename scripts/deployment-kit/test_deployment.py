#!/usr/bin/env python3
"""Local fixture checks only: no Docker daemon, SSH, host packages or live database."""
import contextlib
import hashlib
import importlib.util
import io
import json
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BASE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), BASE / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


server = load('image-server')
local = load('package-local')
images = load('deploy-images')
bootstrap = load('bootstrap-shop')


class DeploymentChecks(unittest.TestCase):
    def stage(self, directory):
        root = Path(directory)
        for name in ['runtime.tar', 'image-server.py', 'proxy-host.sh', 'bootstrap-shop.py',
                     'default-catalog.json', 'ubuntu-packages.sh']:
            (root / name).write_bytes(b'fixture')
        meta = {'format': 1, 'release': '20261222T120000Z-' + 'a' * 12,
                'domain': 'shop.example.com', 'email': 'ops@example.com', 'theme_id': 'blank',
                'images': {key: 'sha256:' + 'b' * 64 for key in
                           ['backend', 'admin', 'storefront', 'postgres', 'redis', 'caddy']}}
        (root / 'release.json').write_text(json.dumps(meta))
        self.checksum(root)
        return root

    def checksum(self, root):
        records = [hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n'
                   for p in sorted(root.iterdir()) if p.is_file() and p.name != 'SHA256SUMS']
        (root / 'SHA256SUMS').write_text(''.join(records))

    def test_setup_refuses_cross_origin_redirect(self):
        handler = bootstrap.SameOriginRedirect()
        req = bootstrap.urllib.request.Request('http://127.0.0.1:18081/api/v1/admin/profile',
                                              headers={'Authorization': 'Bearer fixture'})
        response = io.BytesIO(b'')
        with self.assertRaisesRegex(RuntimeError, 'another origin'):
            handler.redirect_request(req, response, 302, 'Found', {}, 'https://other.example.com/capture')
        self.assertTrue(response.closed)

    def test_generic_stage_is_accepted(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(server.verify_stage(self.stage(tmp))['theme_id'], 'blank')

    def test_unchecksummed_image_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.stage(tmp)
            (root / 'images.tar').write_bytes(b'unlisted')
            with self.assertRaisesRegex(RuntimeError, 'Unlisted'):
                server.verify_stage(root)

    def test_duplicate_checksum_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.stage(tmp)
            records = (root / 'SHA256SUMS').read_text()
            (root / 'SHA256SUMS').write_text(records + records.splitlines()[0] + '\n')
            with self.assertRaisesRegex(RuntimeError, 'Invalid release manifest'):
                server.verify_stage(root)

    def test_modified_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.stage(tmp)
            (root / 'runtime.tar').write_bytes(b'changed')
            with self.assertRaisesRegex(RuntimeError, 'checksum mismatch'):
                server.verify_stage(root)

    def test_symlink_manifest_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.stage(tmp)
            (root / 'SHA256SUMS').rename(root / 'saved')
            (root / 'SHA256SUMS').symlink_to('saved')
            with self.assertRaisesRegex(RuntimeError, 'symlink'):
                server.verify_stage(root)

    def test_incomplete_runtime_does_not_mutate_store(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            store = root / 'store-dir'
            store.mkdir()
            (store / 'store').write_text('original')
            with tarfile.open(root / 'runtime.tar', 'w') as archive:
                info = tarfile.TarInfo('store')
                info.size = 3
                archive.addfile(info, io.BytesIO(b'new'))
            with self.assertRaisesRegex(RuntimeError, 'Incomplete'):
                server.install_runtime(root, store, {}, {})
            self.assertEqual((store / 'store').read_text(), 'original')

    def test_stopped_store_gateway_port_is_reserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            marker = root / 'stopped.example.com/.store/image-deployer.json'
            marker.parent.mkdir(parents=True)
            marker.write_text('{"port":18081}')
            with patch.object(server, 'HOME', root), patch.object(server.socket, 'socket'):
                self.assertEqual(server.free_port(), 18082)

    def test_digest_tracks_executable_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            script = root / 'script'
            script.write_text('fixture')
            script.chmod(0o600)
            first = images.digest(root)
            script.chmod(0o700)
            self.assertNotEqual(first, images.digest(root))

    def test_digest_rejects_source_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'link').symlink_to('/etc/hosts')
            with self.assertRaisesRegex(ValueError, 'symlink'):
                images.digest(root)

    def test_snapshot_repeatability_and_secret_exclusion(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            core = root / 'core'
            front = root / 'frontend'
            for name in ['install', 'new-store', 'scripts/git-source-build.py',
                         'scripts/finish-install.py', 'backend/Dockerfile', 'admin/Dockerfile']:
                target = core / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text('fixture\n')
            front.mkdir()
            (front / 'theme').mkdir()
            (front / 'theme/manifest.json').write_text('{}')
            (front / 'Dockerfile').write_text('fixture')
            (front / '.dockerignore').write_text('.env*')
            (front / 'package.json').write_text(json.dumps({'dependencies': {'next': '1.2.3'}}))
            (front / 'package-lock.json').write_text(json.dumps({'packages': {'node_modules/next': {'version': '1.2.3'}}}))
            (front / '.env.local').write_text('SECRET=private')
            (front / '.deploy').mkdir()
            (front / '.deploy/host.json').write_text('private host')
            for index in (1, 2):
                with contextlib.redirect_stdout(io.StringIO()):
                    local.package(core, front, root / f'{index}.tar')
            with tarfile.open(root / '1.tar') as first, tarfile.open(root / '2.tar') as second:
                one = json.load(first.extractfile('sources.json'))
                two = json.load(second.extractfile('sources.json'))
                self.assertEqual(one, two)
                bundle = root / 'frontend.bundle'
                bundle.write_bytes(first.extractfile('frontend.bundle').read())
            checkout = root / 'checkout'
            subprocess.run(['git', 'clone', '-q', '--branch', 'main', str(bundle), str(checkout)], check=True)
            self.assertTrue((checkout / 'package.json').is_file())
            self.assertFalse((checkout / '.env.local').exists())
            self.assertFalse((checkout / '.deploy').exists())
            self.assertFalse((core / '.git').exists())
            self.assertFalse((front / '.git').exists())
            with self.assertRaisesRegex(ValueError, 'exists'):
                local.package(core, front, root / '1.tar')

    def test_bootstrap_preserves_existing_unpublished_draft(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state = root / '.store'
            state.mkdir()
            (state / 'image-deployer.json').write_text(json.dumps({'port': 18081, 'domain': 'shop.example.com'}))
            (state / 'incoming-release.json').write_text(json.dumps({'theme_id': 'blank'}))
            (state / 'initial-admin-password.txt').write_text('fixture-password')
            defaults = root / 'defaults.json'
            defaults.write_text('{"categories":[],"slides":[]}')
            calls = []
            def urlopen(req, timeout):
                calls.append((req.method, req.full_url))
                if req.full_url.endswith('/auth/password'):
                    payload = {'data': {'access_token': 'fixture-token'}}
                elif req.full_url.endswith('/api/commerce/manifest'):
                    payload = {'manifest': {'id': 'blank'}, 'pages': [{'kind': 'home', 'key': 'default', 'document': {}}]}
                elif req.full_url.endswith('/storefront/templates'):
                    payload = {'data': [{'kind': 'home', 'key': 'default', 'published_release_id': None}]}
                else:
                    payload = {'data': {}}
                return io.BytesIO(json.dumps(payload).encode())
            with patch.object(sys, 'argv', ['bootstrap-shop.py', str(root), str(defaults)]), \
                    patch.object(bootstrap.urllib.request.OpenerDirector, 'open', side_effect=urlopen), \
                    contextlib.redirect_stdout(io.StringIO()):
                bootstrap.main()
            self.assertFalse(any(method == 'PUT' or '/publish' in url for method, url in calls))
            self.assertTrue((state / 'content-initialized').exists())


if __name__ == '__main__':
    unittest.main()
