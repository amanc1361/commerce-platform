#!/usr/bin/env python3
"""Register a supplied theme on first installation without replacing merchant drafts."""
import argparse
import json
import urllib.error
import urllib.request
import urllib.parse
from pathlib import Path


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        if urllib.parse.urlsplit(request.full_url)[:2] != urllib.parse.urlsplit(url)[:2]:
            response.close()
            raise RuntimeError('Setup API redirected to another origin; authentication was not forwarded.')
        return super().redirect_request(request, response, code, message, headers, url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('store', type=Path)
    parser.add_argument('defaults', type=Path)
    args = parser.parse_args()
    store = args.store
    cfg = json.loads((store / '.store/image-deployer.json').read_text())
    release = json.loads((store / '.store/incoming-release.json').read_text())
    base = 'http://127.0.0.1:' + str(cfg['port'])
    token = None
    opener = urllib.request.build_opener(SameOriginRedirect())

    def request(path, method='GET', body=None):
        headers = {'Accept': 'application/json', 'Host': cfg['domain']}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        if body is not None:
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(base + path, method=method, headers=headers,
                                     data=json.dumps(body).encode() if body is not None else None)
        try:
            with opener.open(req, timeout=30) as response:
                payload = json.load(response)
        except urllib.error.HTTPError as error:
            code = error.code
            error.close()
            raise RuntimeError(f'Initial setup API {method} {path}: HTTP {code}') from None
        return payload.get('data', payload) if isinstance(payload, dict) else payload

    defaults = json.loads(args.defaults.read_text())
    # This generic starter must never seed a brand's categories or slide images.
    if defaults.get('categories') or defaults.get('slides'):
        raise RuntimeError('Generic starter expects empty defaults; configure the real shop explicitly.')
    password = (store / '.store/initial-admin-password.txt').read_text().strip()
    token = request('/api/v1/auth/password', 'POST',
                    {'username': 'owner-admin', 'password': password})['access_token']
    installed = request('/api/commerce/manifest')
    manifest = installed['manifest']
    if manifest.get('id') != release['theme_id']:
        raise RuntimeError('Installed storefront identity differs from the incoming release.')
    request('/api/v1/admin/storefront/themes', 'POST', manifest)
    templates = request('/api/v1/admin/storefront/templates')
    existing = {(row['kind'], row['key']) for row in templates}
    for definition in installed['pages']:
        identity = (definition['kind'], definition['key'])
        # An unpublished draft may be intentional. Never overwrite or publish it.
        if identity in existing:
            continue
        created = request('/api/v1/admin/storefront/templates', 'POST', definition)
        request('/api/v1/admin/storefront/templates/' + created['id'] + '/publish',
                'POST', {'revision': created['revision']})
        existing.add(identity)
    marker = store / '.store/content-initialized'
    marker.write_text('1\n')
    marker.chmod(0o600)
    print('Theme registered. No catalog, slides, products, customers or existing drafts were changed.')


if __name__ == '__main__':
    main()
