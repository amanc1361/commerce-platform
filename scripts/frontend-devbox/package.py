#!/usr/bin/env python3
import argparse, datetime, json, pathlib, secrets, shutil, subprocess, tarfile
import yaml
ROOT=pathlib.Path(__file__).resolve().parents[2]
p=argparse.ArgumentParser();p.add_argument('output');p.add_argument('work');p.add_argument('backend');p.add_argument('admin');a=p.parse_args();out=pathlib.Path(a.output);work=pathlib.Path(a.work)
out.mkdir(parents=True,exist_ok=True)
for name in ('compose.yaml','Caddyfile','README.fa.md','AI-INSTRUCTIONS.md'):shutil.copy2(ROOT/'scripts/frontend-devbox'/name,out/name)
for name in ('HTML-TO-COMMERCE.fa.md','CONTINUE-PROJECT-PROMPT.fa.md','PROJECT-BRIEF.example.fa.md','apply-guides.py'):shutil.copy2(ROOT/'scripts/designer-kit'/name,out/name)
config=yaml.safe_load((out/'compose.yaml').read_text())
for service in config['services'].values():service['platform']='linux/amd64'
(out/'compose.yaml').write_text(yaml.safe_dump(config,sort_keys=False,allow_unicode=True))
# Remove artifacts retained from older seeded packages, never persistent Docker data.
for name in ('pilot','api/runtime-examples.json','admin-dashboard.png','admin-login.png','api-explorer.png','verification.json'):
    stale=out/name
    if stale.is_dir():shutil.rmtree(stale)
    elif stale.exists():stale.unlink()
if (out/'api').exists():shutil.rmtree(out/'api')
subprocess.run(['python3',str(ROOT/'scripts/frontend-devbox/export_api.py'),str(work/'routes.json'),str(out/'api')],check=True)
with tarfile.open(work/'swagger-ui-dist-5.36.0.tgz') as archive:
    for name in ('swagger-ui.css','swagger-ui-bundle.js','swagger-ui-standalone-preset.js','swagger-ui-bundle.js.LICENSE.txt','swagger-ui-standalone-preset.js.LICENSE.txt','LICENSE','NOTICE'):
        try:blob=archive.extractfile('package/'+name)
        except KeyError:continue
        if blob:(out/'api'/name).write_bytes(blob.read())
for name in ('index.html','swagger-init.js'):shutil.copy2(ROOT/'scripts/frontend-devbox'/name,out/'api'/name)
values={'BACKEND_IMAGE':a.backend,'ADMIN_IMAGE':a.admin,'DB_PASSWORD':secrets.token_hex(24),'ADMIN_PASSWORD':secrets.token_hex(12),'ACCESS_SECRET':secrets.token_hex(32),'REFRESH_SECRET':secrets.token_hex(32),'ENCRYPTION_KEY':secrets.token_hex(32),'API_PORT':'18880','ADMIN_PORT':'18881','FRONTEND_ORIGIN':'http://localhost:3000'}
if not (out/'.env').exists():(out/'.env').write_text(''.join(f'{k}={v}\n' for k,v in values.items()));(out/'.env').chmod(0o600)
else:values.update(dict(line.split('=',1) for line in (out/'.env').read_text().splitlines() if '='in line))
(out/'credentials.txt').write_text(f'LOCAL TEST ENVIRONMENT ONLY\nAdmin URL: http://localhost:{values["ADMIN_PORT"]}/admin-login\nUsername: devbox-admin\nPassword: {values["ADMIN_PASSWORD"]}\nAPI + Swagger: http://localhost:{values["API_PORT"]}/\nOTP: development_code in /api/v1/auth/otp/request response\n')
(out/'credentials.txt').chmod(0o600)
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
manifest={'created_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source_revision':revision,'working_tree_has_changes':bool(subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip()),'platform':'linux/amd64','images':[a.backend,a.admin,'postgres:16','redis:8.4-alpine','caddy:2.11.9-alpine'],'swagger_ui':'5.36.0','initial_data':'empty except administrator and required system access configuration','payment_provider':'disabled'}
manifest['image_ids']={name:subprocess.check_output(['docker','image','inspect',name,'--format','{{.Id}}'],text=True).strip() for name in manifest['images']}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2))
print('Prepared:',out)
