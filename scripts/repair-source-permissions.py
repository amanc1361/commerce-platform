#!/usr/bin/env python3
"""Repair the checkout umask of an incomplete source installation only."""
import argparse
import fcntl
import os
from pathlib import Path
import time


def repair(checkout, store):
    helper = checkout / 'scripts/git-source-build.py'
    lock = store / 'store.lock.env'
    if not helper.is_file() or not (store / 'store.env').is_file():
        raise SystemExit('Run from the commerce-platform checkout and pass the existing store installation directory.')
    if any((store / '.store' / name).exists() for name in ('active', 'setup-complete', 'previous')):
        raise SystemExit('This repair is only for a first installation that failed before activation. Existing deployments were not changed.')
    original = helper.read_text()
    old = "run(['git', '-C', str(destination), 'checkout', '-q', '--detach', 'FETCH_HEAD'])"
    new = old[:-1] + ', umask=0o022)'
    if old not in original and new not in original:
        raise SystemExit('Unrecognized helper version; no files changed.')
    stamp = str(time.time_ns())
    # Both files can be reverted; credentials, database and volumes are untouched.
    if old in original:
        backup = helper.with_name(helper.name + '.before-permissions-' + stamp)
        backup.write_bytes(helper.read_bytes())
        helper.write_text(original.replace(old, new))
    if lock.exists():
        backup = store / '.store' / ('images-before-permissions-' + stamp + '.env')
        lock.rename(backup)
        print('Saved old image lock:', backup)
    print('Checkout permissions repaired. Resume the ORIGINAL install command with the same repositories, refs and domain to rebuild images.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('store', type=Path)
    parser.add_argument('--checkout', type=Path, default=Path.cwd())
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit('Run with sudo on the server.')
    os.umask(0o077)
    store = args.store.resolve()
    if not (store / '.store').is_dir():
        raise SystemExit('Existing store installation directory not found.')
    with (store / '.setup.lock').open('a') as setup_lock, (store / '.store/install.lock').open('a') as store_lock:
        try:
            for handle in (setup_lock, store_lock):
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit('Another install/upgrade is running; no files changed.') from None
        repair(args.checkout.resolve(), store)


if __name__ == '__main__':
    main()
