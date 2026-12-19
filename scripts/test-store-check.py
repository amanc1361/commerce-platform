#!/usr/bin/env python3
"""Check custom routes and store identity without running Docker or touching data."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
class StoreCheck(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory();self.addCleanup(self.temporary.cleanup)
        self.root=Path(self.temporary.name);shutil.copytree(ROOT/'deploy/template',self.root,dirs_exist_ok=True)
        (self.root/'.store').mkdir();(self.root/'bin').mkdir()
        (self.root/'store.env').write_text('SHOP_DOMAIN=shop.test\nADMIN_DOMAIN=admin.test\n')
        (self.root/'.env.db').write_text('test=true\n');(self.root/'.env.backend').write_text('test=true\n')
        (self.root/'.store/active').write_text(''.join(f'{name}=ghcr.io/test/image@sha256:'+ 'a'*64+'\n' for name in ('BACKEND_IMAGE','ADMIN_IMAGE','STOREFRONT_IMAGE')))
        docker=self.root/'bin/docker';docker.write_text('''#!/usr/bin/env python3
import json,sys
if 'wget' in sys.argv:print(json.dumps({'data':{'epoch':'local-store'}}))
''');docker.chmod(0o700)
        curl=self.root/'bin/curl';curl.write_text('''#!/usr/bin/env python3
import json,os,sys
from urllib.parse import urlsplit
from pathlib import Path
url=sys.argv[-1];path=urlsplit(url).path
with Path('requests.jsonl').open('a') as log:log.write(json.dumps(url)+'\\n')
if path=='/' and os.environ.get('NO_HOME')=='1':sys.exit(22)
if path=='/api/v1/storefront/revision':print(json.dumps({'data':{'epoch':os.environ.get('PUBLIC_EPOCH','local-store')}}))
''');curl.chmod(0o700)
        self.env={**os.environ,'PATH':str(self.root/'bin')+os.pathsep+os.environ['PATH']}
    def check(self,**environment):
        return subprocess.run(['bash','store','check'],cwd=self.root,env={**self.env,**environment},text=True,capture_output=True)
    def requests(self):return [json.loads(line) for line in (self.root/'requests.jsonl').read_text().splitlines()]
    def test_custom_home_does_not_require_shop(self):
        result=self.check();self.assertEqual(result.returncode,0,result.stderr)
        self.assertNotIn('https://shop.test/shop',self.requests())
    def test_unpublished_home_can_fall_back_to_shop(self):
        result=self.check(NO_HOME='1');self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('https://shop.test/shop',self.requests())
    def test_explicit_health_path(self):
        with (self.root/'store.env').open('a') as file:file.write('SHOP_HEALTH_PATH=/catalog-check\n')
        result=self.check();self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('https://shop.test/catalog-check',self.requests())
    def test_successful_http_from_wrong_store_is_rejected(self):
        result=self.check(PUBLIC_EPOCH='other-store');self.assertNotEqual(result.returncode,0)
        self.assertIn('different store',result.stderr)
    def test_health_path_cannot_switch_origin(self):
        with (self.root/'store.env').open('a') as file:file.write('SHOP_HEALTH_PATH=//elsewhere.test\n')
        result=self.check();self.assertNotEqual(result.returncode,0)
        self.assertIn('local absolute path',result.stderr)

if __name__=='__main__':unittest.main()
