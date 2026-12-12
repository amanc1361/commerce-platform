#!/usr/bin/env python3
"""Configure a new store against existing infrastructure. Never provisions databases."""
import getpass
import os
from pathlib import Path
import re
import secrets
from urllib.parse import urlsplit


def configure():
    os.umask(0o077)
    if any(Path(p).exists() for p in ('.env.db', '.env.backend', '.store/active', '.store/started', '.store/shared', 'compose.local.yaml')):
        raise SystemExit('Only a fresh store is supported. Existing installations require a planned data migration; no files changed.')
    print('Use a dedicated, already-created database/user and an unused Redis database number. Existing infrastructure will not be modified.')
    database = getpass.getpass('Store DATABASE_URL (container-reachable): ')
    redis = getpass.getpass('Store REDIS_URL (explicit /database-number): ')
    for value, schemes in ((database, ('postgres', 'postgresql')), (redis, ('redis', 'rediss'))):
        if re.search(r"[\s\x00-\x1f$#'\"\\]", value):
            raise SystemExit('URL-encode special characters in connection URLs; no files changed.')
        u = urlsplit(value)
        if u.scheme not in schemes or not u.hostname or u.hostname in ('localhost', '127.0.0.1', '::1'):
            raise SystemExit('Use a URL reachable from Docker, not localhost; no files changed.')
        if not u.path or u.path == '/' or (schemes[0] == 'redis' and not re.fullmatch(r'/\d+', u.path)):
            raise SystemExit('Specify an explicit database in each URL; no files changed.')
        _ = u.port
    network = input('Existing Docker infrastructure network: ').strip()
    port = input('Unique loopback gateway port (e.g. 18081): ').strip()
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]*', network) or not port.isdecimal() or not 1024 <= int(port) <= 65535:
        raise SystemExit('Invalid network or port; no files changed.')
    expected = urlsplit(database).path[1:]
    if input(f'Type the dedicated store database name to authorize future migrations ({expected}): ') != expected:
        raise SystemExit('Database not confirmed; no files changed.')
    Path('.store').mkdir(exist_ok=True)
    # Exclusive creation protects existing credentials even if the command is retried.
    with Path('.env.db').open('x') as f:
        f.write(f'DATABASE_URL={database}\nREDIS_URL={redis}\nINFRA_NETWORK={network}\nGATEWAY_PORT={port}\n')
    with Path('.env.backend').open('x') as f:
        f.write(f'JWT_ACCESS_SECRET={secrets.token_hex(40)}\nJWT_REFRESH_SECRET={secrets.token_hex(40)}\nSETTINGS_ENCRYPTION_KEY={secrets.token_hex(32)}\nSMS_PROVIDER=console\nPAYMENT_PROVIDER=disabled\n')
    Path('.store/shared').write_text('external-infrastructure-v1\n')
    print('Configured. Configure the existing HTTPS proxy to forward the shop domain to 127.0.0.1:' + port)
    print('No database, Redis service, network or existing container was created or changed.')


if __name__ == '__main__':
    configure()
