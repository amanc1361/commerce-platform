#!/usr/bin/env python3
"""Snapshot source only into isolated temporary Git bundles; never commit the source repo."""
import hashlib,json,os,shutil,subprocess,sys,tarfile,tempfile
from pathlib import Path

def run(*args,**kw):return subprocess.check_output(args,stderr=subprocess.PIPE,**kw).decode().strip()
def package(core,frontend,output):
 os.umask(0o077)
 roots={'core':Path(core).expanduser().resolve(),'frontend':Path(frontend).expanduser().resolve()}
 required={'core':['install','new-store','scripts/git-source-build.py','scripts/finish-install.py','backend/Dockerfile','admin/Dockerfile'], 'frontend':['Dockerfile','package.json','package-lock.json','theme/manifest.json','.dockerignore']}
 for name,root in roots.items():
  for file in required[name]:
   if not (root/file).is_file():raise ValueError(f'{name}: سورس کامل لازم است؛ فایل مفقود: {root/file}')
 p=json.loads((roots['frontend']/'package.json').read_text());lock=json.loads((roots['frontend']/'package-lock.json').read_text())
 if p.get('dependencies',{}).get('next') != lock.get('packages',{}).get('node_modules/next',{}).get('version'):raise ValueError('نسخه Next در package.json باید دقیق و برابر lockfile باشد.')
 output_path=Path(output).expanduser().resolve()
 if output_path.exists():raise ValueError('Output exists; choose a new archive path.')
 if any(output_path.is_relative_to(path) for path in roots.values()):raise ValueError('Output must be outside source roots.')
 # Fail closed for paths typically containing credentials, database/media or local artifacts.
 excluded={'.git','.next','.next-validation','.deploy','__pycache__','.cache','.turbo','node_modules','.aws','.ssh','.codex','.agents','.store','backups','backend-admin','delivery','coverage','playwright-report','test-results','uploads','media-data','postgres-data','redis-data','dist','build'}
 secret_names={'credentials.txt','secrets.json','id_rsa','id_ed25519','.npmrc','.netrc','.pypirc','local.settings.json'}
 secret_suffix={'.pem','.key','.p12','.pfx','.dump','.sql.gz','.sqlite','.db','.tsbuildinfo','.log'}
 def allowed(path):
  return not (path.name in secret_names or path.name.startswith('.env') and path.name not in {'.env.example','.env.sample','.env.template'} or any(path.name.endswith(s) for s in secret_suffix))
 report={}
 with tempfile.TemporaryDirectory(prefix='commerce-snapshot-') as tmp:
  temp=Path(tmp)
  for name,src in roots.items():
   dest=temp/name;dest.mkdir();count=0
   for directory,dirs,files in os.walk(src,followlinks=False):
    rel=Path(directory).relative_to(src)
    for dirname in dirs:
     if dirname not in excluded and (Path(directory)/dirname).is_symlink():raise ValueError('Source directory symlinks are not supported: '+str(Path(directory)/dirname))
    dirs[:]=[d for d in dirs if d not in excluded]
    for filename in files:
     source=Path(directory)/filename
     if not allowed(source):continue
     target=dest/rel/filename;target.parent.mkdir(parents=True,exist_ok=True)
     if source.is_symlink():
      raise ValueError('Source symlinks are not supported in deployment snapshots: '+str(source))
     elif source.is_file():shutil.copy2(source,target)
     count+=1
   # Start an isolated repository; ignore rules must not omit required snapshot files.
   run('git','init','-q','-b','main',str(dest))
   run('git','-C',str(dest),'-c','core.hooksPath=/dev/null','add','--force','--all')
   run('git','-C',str(dest),'-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','user.name=Commerce local snapshot','-c','user.email=snapshot@localhost','commit','-q','-m','Local deployment snapshot',env=dict(os.environ,GIT_AUTHOR_DATE='2000-01-01T00:00:00Z',GIT_COMMITTER_DATE='2000-01-01T00:00:00Z'))
   sha=run('git','-C',str(dest),'rev-parse','HEAD');bundle=temp/(name+'.bundle')
   run('git','-C',str(dest),'bundle','create',str(bundle),'refs/heads/main')
   report[name]={'commit':sha,'sha256':hashlib.sha256(bundle.read_bytes()).hexdigest(),'files':count}
   print(name,':',count,'files; snapshot',sha)
  (temp/'sources.json').write_text(json.dumps(report,indent=2))
  with output_path.open('xb') as output_stream,tarfile.open(fileobj=output_stream,mode='w') as archive:
   for name in ['core.bundle','frontend.bundle','sources.json']:archive.add(temp/name,arcname=name)
 output_path.chmod(0o600)
 print('بسته سورس ساخته شد؛ مخزن اصلی commit/push یا تغییر نکرد. فایل سورس را فقط به سرور خودتان منتقل کنید؛ رمزهای داخل کد به‌طور عمومی قابل تشخیص نیستند.')
if __name__=='__main__':
 if len(sys.argv)!=4:raise SystemExit('Usage: package-local.py CORE_SOURCE FRONTEND_SOURCE OUTPUT.tar')
 try:package(*sys.argv[1:])
 except (ValueError,subprocess.CalledProcessError) as e:raise SystemExit(str(e))
