#!/usr/bin/env python3
"""Fetch exact store sources and build immutable local images; no application activation."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess


def run(command, **kwargs):
    return subprocess.run(command, check=True, **kwargs)


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.pending')
    temporary.write_text(json.dumps(value, indent=2) + '\n')
    temporary.replace(path)


def checkout(args):
    request = {key: getattr(args, key) for key in ('core_repo', 'core_ref', 'frontend_repo', 'frontend_ref')}
    # No credential-bearing URLs, shell execution, Git options or file transports.
    for key in ('core_repo', 'frontend_repo'):
        if not re.fullmatch(r'(?:https://github\.com/|git@github\.com:)[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', request[key]):
            raise SystemExit('Use a GitHub SSH or HTTPS URL without embedded credentials.')
    for key in ('core_ref', 'frontend_ref'):
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._/-]*', request[key]) or '..' in request[key]:
            raise SystemExit('Invalid Git ref.')
    previous = json.loads(args.state.read_text()) if args.state.exists() else None
    if previous and previous['request'] != request:
        raise SystemExit('Source parameters changed. Resume with the original repositories and refs; no images or services changed.')
    commits = {}
    for component in ('core', 'frontend'):
        destination = args.work / component
        destination.mkdir(parents=True)
        run(['git', 'init', '-q', str(destination)])
        run(['git', '-C', str(destination), 'remote', 'add', 'origin', request[component + '_repo']])
        ref = previous['commits'][component] if previous else request[component + '_ref']
        # Avoid prompts in unattended installs; SSH agent / Git credential helper must be ready.
        env = {**os.environ, 'GIT_TERMINAL_PROMPT': '0'}
        run(['git', '-C', str(destination), 'fetch', '--depth=1', 'origin', ref], env=env)
        # Private installer metadata stays 0600; tracked source must remain
        # readable by the non-root users in the final Docker images.
        run(['git', '-C', str(destination), 'checkout', '-q', '--detach', 'FETCH_HEAD'], umask=0o022)
        commits[component] = subprocess.check_output(['git', '-C', str(destination), 'rev-parse', 'HEAD'], text=True).strip()
    atomic_json(args.state, {'request': request, 'commits': commits})
    print('Pinned core and frontend commits:', commits, flush=True)


def build(args):
    state = json.loads((args.store / '.store/git-source.json').read_text())
    definitions = (
        ('BACKEND_IMAGE', args.work / 'core/backend', 'backend', state['commits']['core']),
        ('ADMIN_IMAGE', args.work / 'core/admin', 'admin', state['commits']['core']),
        ('STOREFRONT_IMAGE', args.work / 'frontend', 'custom-frontend', state['commits']['frontend']),
    )
    if (args.store / 'store.lock.env').exists():
        raise SystemExit('Existing image lock was preserved; source builds cannot overwrite an installation.')
    for _, context, _, _ in definitions:
        if not (context / 'Dockerfile').is_file():
            raise SystemExit(f'Missing Dockerfile: {context}. The custom frontend must provide its own production Dockerfile.')
    try:
        run(['docker', 'buildx', 'version'], capture_output=True, text=True)
    except (subprocess.CalledProcessError, FileNotFoundError):
        raise SystemExit('Docker Buildx is required for RUN --mount. Install the matching Buildx plugin (docker-buildx-plugin for Docker CE, or docker-buildx for Ubuntu docker.io), then resume the same install. No application services were changed.') from None
    images = []
    for key, context, component, commit in definitions:
        iidfile = args.work / (component + '.iid')
        tag = f'commerce-source/{component}:{commit}'
        command = ['docker', 'buildx', 'build', '--load', '--provenance=false', '--iidfile', str(iidfile),
                   '--label', 'org.opencontainers.image.revision=' + commit,
                   '--build-arg', 'INTERNAL_API_URL=http://backend:8080/api/v1',
                   '--build-arg', 'NEXT_PUBLIC_API_URL=/api/v1',
                   '--build-arg', 'NEXT_PUBLIC_SITE_URL=' + args.shop_url,
                   '-t', tag, str(context)]
        run(command)
        # Compose needs a local image ID, not a registry manifest/index digest.
        image = subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{.Id}}', tag], text=True).strip()
        if not re.fullmatch(r'sha256:[0-9a-f]{64}', image):
            raise SystemExit('Docker returned an invalid image ID; no application services were changed.')
        images.append(key + '=' + image)
    temporary = args.store / '.store/git-images.pending'
    temporary.write_text('\n'.join(images) + '\n')
    temporary.replace(args.store / 'store.lock.env')
    print('All three custom source images built and pinned; no bundled storefront was built.', flush=True)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    fetch = commands.add_parser('checkout')
    fetch.add_argument('--state', type=Path, required=True)
    fetch.add_argument('--work', type=Path, required=True)
    for key in ('core-repo', 'core-ref', 'frontend-repo', 'frontend-ref'):
        fetch.add_argument('--' + key, required=True)
    builder = commands.add_parser('build')
    builder.add_argument('--work', type=Path, required=True)
    builder.add_argument('--store', type=Path, required=True)
    builder.add_argument('--shop-url', required=True)
    args = parser.parse_args()
    try:
        (checkout if args.command == 'checkout' else build)(args)
    except subprocess.CalledProcessError:
        raise SystemExit('Git checkout or Docker build failed; existing application services were not changed.') from None


if __name__ == '__main__':
    main()
