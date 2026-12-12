#!/usr/bin/env python3
"""Source installation regression tests; never builds images or contacts GitHub."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('git_source_build', ROOT / 'scripts/git-source-build.py')
source = importlib.util.module_from_spec(spec)
spec.loader.exec_module(source)


class SourceInstall(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.work = self.root / 'work'
        self.store = self.root / 'store'
        (self.store / '.store').mkdir(parents=True)
        self.args = argparse.Namespace(state=self.store / '.store/git-source.json', work=self.work,
            core_repo='https://github.com/owner/core.git', core_ref='main',
            frontend_repo='git@github.com:owner/custom.git', frontend_ref='v1.0.0')

    def fetch(self):
        with patch.object(source, 'run') as command, patch.object(source.subprocess, 'check_output', side_effect=['a'*40, 'b'*40]):
            source.checkout(self.args)
        return command

    def prepare_build(self):
        self.fetch()
        for path in ('core/backend', 'core/admin', 'frontend'):
            folder = self.work / path
            folder.mkdir(parents=True, exist_ok=True)
            (folder / 'Dockerfile').write_text('FROM scratch\n')
        return argparse.Namespace(work=self.work, store=self.store, shop_url='https://shop.example.com')

    def test_exact_commits_are_reused_on_resume(self):
        self.fetch()
        state = json.loads(self.args.state.read_text())
        self.args.work = self.root / 'resume-work'
        command = self.fetch()
        fetched = [call.args[0][-1] for call in command.call_args_list if 'fetch' in call.args[0]]
        self.assertEqual(fetched, [state['commits']['core'], state['commits']['frontend']])

    def test_git_checkout_uses_public_source_permissions(self):
        command = self.fetch()
        checkouts = [call for call in command.call_args_list if 'checkout' in call.args[0]]
        self.assertEqual(len(checkouts), 2)
        self.assertTrue(all(call.kwargs.get('umask') == 0o022 for call in checkouts))

    def test_restrictive_installer_umask_does_not_hide_tracked_files(self):
        repo = self.root / 'permission-repo'
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        migration = repo / 'migrations/001_schema.sql'
        migration.parent.mkdir()
        migration.write_text('SELECT 1;')
        subprocess.run(['git', '-C', str(repo), 'add', '.'], check=True)
        subprocess.run(['git', '-C', str(repo), '-c', 'user.name=Test', '-c', 'user.email=test@example.com',
                        '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture'], check=True)
        migration.unlink()
        migration.parent.rmdir()
        previous = os.umask(0o077)
        try:
            source.run(['git', '-C', str(repo), 'checkout', 'HEAD', '--', '.'], umask=0o022)
            private = self.root / 'private.json'
            source.atomic_json(private, {'secret': 'fixture'})
        finally:
            os.umask(previous)
        self.assertEqual(migration.stat().st_mode & 0o777, 0o644)
        self.assertEqual(migration.parent.stat().st_mode & 0o777, 0o755)
        self.assertEqual(private.stat().st_mode & 0o777, 0o600)

    def test_changed_repository_preserves_previous_state(self):
        self.fetch()
        original = self.args.state.read_bytes()
        self.args.frontend_repo = 'https://github.com/owner/other.git'
        with self.assertRaises(SystemExit), patch.object(source, 'run') as command:
            source.checkout(self.args)
        command.assert_not_called()
        self.assertEqual(self.args.state.read_bytes(), original)

    def test_credentials_and_options_rejected_before_fetch(self):
        for repo in ('https://TOKEN@github.com/owner/core.git', 'file:///tmp/core', '--upload-pack=bad'):
            self.args.core_repo = repo
            with self.assertRaises(SystemExit), patch.object(source, 'run') as command:
                source.checkout(self.args)
            command.assert_not_called()

    def test_three_builds_only_use_custom_frontend(self):
        args = self.prepare_build()
        def docker(command, **kwargs):
            if command[-1] == 'version':
                return
            Path(command[command.index('--iidfile') + 1]).write_text('sha256:' + 'c'*64)
        with patch.object(source, 'run', side_effect=docker) as command, patch.object(source.subprocess, 'check_output', return_value='sha256:' + 'c'*64):
            source.build(args)
        self.assertEqual(command.call_count, 4)
        for call in command.call_args_list[1:]:
            self.assertEqual(call.args[0][:3], ['docker', 'buildx', 'build'])
            self.assertIn('--load', call.args[0])
        self.assertEqual(command.call_args.args[0][-1], str(self.work / 'frontend'))
        self.assertNotIn('storefront-runtime', repr(command.call_args_list))
        self.assertEqual(len((self.store / 'store.lock.env').read_text().splitlines()), 3)

    def test_failed_build_never_writes_lock(self):
        args = self.prepare_build()
        with patch.object(source, 'run', side_effect=[None, subprocess.CalledProcessError(1, 'docker')]):
            with self.assertRaises(subprocess.CalledProcessError):
                source.build(args)
        self.assertFalse((self.store / 'store.lock.env').exists())

    def test_missing_buildx_fails_before_build_or_lock(self):
        args = self.prepare_build()
        with patch.object(source, 'run', side_effect=subprocess.CalledProcessError(1, 'docker')) as command:
            with self.assertRaisesRegex(SystemExit, 'Buildx is required'):
                source.build(args)
        self.assertEqual(command.call_count, 1)
        self.assertFalse((self.store / 'store.lock.env').exists())

    def test_missing_frontend_dockerfile_fails_before_build(self):
        args = self.prepare_build()
        (self.work / 'frontend/Dockerfile').unlink()
        with self.assertRaises(SystemExit), patch.object(source, 'run') as command:
            source.build(args)
        command.assert_not_called()

    def test_permission_repair_preserves_secrets_and_refuses_active_store(self):
        repair_spec = importlib.util.spec_from_file_location('repair_source', ROOT / 'scripts/repair-source-permissions.py')
        repair = importlib.util.module_from_spec(repair_spec)
        repair_spec.loader.exec_module(repair)
        checkout = self.root / 'checkout'
        (checkout / 'scripts').mkdir(parents=True)
        helper = checkout / 'scripts/git-source-build.py'
        helper.write_text("run(['git', '-C', str(destination), 'checkout', '-q', '--detach', 'FETCH_HEAD'])")
        (self.store / 'store.env').write_text('SHOP_DOMAIN=shop.example.com')
        (self.store / '.env.db').write_text('private fixture')
        (self.store / 'store.lock.env').write_text('old image ids')
        (self.store / '.store/active').write_text('active image ids')
        with self.assertRaises(SystemExit):
            repair.repair(checkout, self.store)
        self.assertNotIn('umask=', helper.read_text())
        self.assertTrue((self.store / 'store.lock.env').exists())
        (self.store / '.store/active').unlink()
        repair.repair(checkout, self.store)
        self.assertIn('umask=0o022', helper.read_text())
        self.assertFalse((self.store / 'store.lock.env').exists())
        backup = list((self.store / '.store').glob('images-before-permissions-*.env'))
        self.assertEqual(len(backup), 1)
        self.assertEqual(backup[0].read_text(), 'old image ids')
        self.assertEqual((self.store / '.env.db').read_text(), 'private fixture')

    def test_existing_lock_is_preserved(self):
        args = self.prepare_build()
        (self.store / 'store.lock.env').write_text('original')
        with self.assertRaises(SystemExit), patch.object(source, 'run') as command:
            source.build(args)
        command.assert_not_called()
        self.assertEqual((self.store / 'store.lock.env').read_text(), 'original')

    def test_plan_requires_both_repositories_and_writes_nothing(self):
        destination = self.root / 'installation'
        cmd = ['bash', str(ROOT / 'install'), '--from-git', '--plan', '--non-interactive',
            '--shop', 'shop.example.com', '--email', 'owner@example.com', '--name', 'shop', '--dir', str(destination)]
        self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
        result = subprocess.run(cmd + ['--core-repo', self.args.core_repo, '--frontend-repo', self.args.frontend_repo], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('No bundled storefront', result.stdout)
        self.assertFalse(destination.exists())


if __name__ == '__main__':
    unittest.main()
