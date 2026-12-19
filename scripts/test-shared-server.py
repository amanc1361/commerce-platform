import importlib.util, tempfile, os, shutil, subprocess, json, unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('configure_shared', ROOT/'deploy/template/configure-shared.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class SharedTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.old=Path.cwd();os.chdir(self.tmp.name)
  shutil.copytree(ROOT/'deploy/template', '.', dirs_exist_ok=True)
  Path('store.env').write_text('STORE_PROJECT_NAME=test-shop\nSHOP_DOMAIN=shop.example.com\nADMIN_DOMAIN=shop.example.com\nACME_EMAIL=a@example.com\n')
  Path('store.lock.env').write_text(''.join(f'{k}=ghcr.io/test/image@sha256:'+ 'a'*64+'\n' for k in ('BACKEND_IMAGE','ADMIN_IMAGE','STOREFRONT_IMAGE')))
 def tearDown(self): os.chdir(self.old);self.tmp.cleanup()
 def configure(self, db='postgresql://shop:secret@existing-pg/shop', redis='redis://:secret@existing-redis/3'):
  with patch.object(m.getpass,'getpass',side_effect=[db,redis]),patch('builtins.input',side_effect=['existing-net','18081','shop']):m.configure()
 def test_valid_config_and_compose(self):
  self.configure()
  cmd=['docker','compose','--env-file','store.env','--env-file','.env.db','--env-file','store.lock.env','-f','compose.shared.yaml','config','--format','json']
  config=json.loads(subprocess.check_output(cmd))
  self.assertNotIn('postgres',config['services']);self.assertNotIn('redis',config['services'])
  self.assertEqual(config['services']['caddy']['ports'][0]['host_ip'],'127.0.0.1')
  self.assertEqual(set(config['services']['storefront']['networks']),{'default'})
  self.assertTrue(config['networks']['infrastructure']['external'])
  self.assertEqual(Path('.env.db').stat().st_mode & 0o777,0o600)
  original=Path('.env.db').read_bytes()
  with self.assertRaises(SystemExit): self.configure()
  self.assertEqual(Path('.env.db').read_bytes(),original)
 def run_install_and_backup(self, local=False):
  self.configure()
  if local:
   Path("store.lock.env").write_text("".join(key+"=sha256:"+"a"*64+"\n" for key in ("BACKEND_IMAGE", "ADMIN_IMAGE", "STOREFRONT_IMAGE")))
  bin_path=Path('bin');bin_path.mkdir()
  docker=bin_path/'docker'
  docker.write_text('#!/usr/bin/env python3\nimport sys,json\nfrom pathlib import Path\nwith Path("docker-calls.jsonl").open("a") as f:f.write(json.dumps(sys.argv[1:])+"\\n")\nif "pg_dump" in " ".join(sys.argv):print("mock dump")\nif "wget" in sys.argv:print(json.dumps({"data":{"epoch":"test-store"}}))\n')
  docker.chmod(0o700)
  curl=bin_path/'curl';curl.write_text('#!/usr/bin/env python3\nimport sys,json\nif any("storefront/revision" in arg for arg in sys.argv):print(json.dumps({"data":{"epoch":"test-store"}}))\n');curl.chmod(0o700)
  env={**os.environ,'PATH':str(bin_path.resolve())+os.pathsep+os.environ['PATH']}
  subprocess.run(['bash','store','install'],env=env,check=True)
  calls=[json.loads(line) for line in Path('docker-calls.jsonl').read_text().splitlines()]
  self.assertTrue(all('compose.shared.yaml' in call for call in calls if call[0] == 'compose'))
  self.assertFalse(any('postgres' in call or 'redis' in call for call in calls))
  self.assertTrue(any('pg_dump' in ' '.join(call) and 'dbtools' in call for call in calls))
  self.assertEqual(len(list(Path('backups').glob('*.dump'))),1)
  self.assertTrue(Path('.store/active').exists())
  if local:
   self.assertTrue(any(call[:2] == ['image', 'inspect'] for call in calls))
   self.assertFalse(any('pull' in call and any(service in call for service in ('backend','admin','storefront')) for call in calls))
 def test_install_and_backup_never_start_shared_infrastructure(self):
  self.run_install_and_backup()
 def test_local_source_images_are_never_pulled(self):
  self.run_install_and_backup(local=True)
 def test_reject_loopback_without_mutation(self):
  with self.assertRaises(SystemExit):self.configure(db='postgresql://shop:secret@localhost/shop')
  self.assertFalse(Path('.env.db').exists())
 def test_reject_redis_missing_partition(self):
  with self.assertRaises(SystemExit):self.configure(redis='redis://existing-redis')
  self.assertFalse(Path('.env.db').exists())
 def test_reject_interpolation(self):
  with self.assertRaises(SystemExit):self.configure(db='postgresql://shop:$SECRET@existing-pg/shop')
  self.assertFalse(Path('.env.db').exists())
 def test_existing_install_preserved(self):
  Path('.env.backend').write_text('original')
  with self.assertRaises(SystemExit):self.configure()
  self.assertEqual(Path('.env.backend').read_text(),'original')
if __name__=='__main__': unittest.main()
