#!/usr/bin/env python3
"""Build locally, transfer immutable Docker images, install/update one isolated shop."""
import argparse, gzip, hashlib, json, os, re, shlex, shutil, subprocess, tarfile, tempfile, time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
STATE=ROOT/'.deploy'
EXCLUDE={'.git','node_modules','.next','.next-validation','test-results','playwright-report','coverage','__pycache__','.cache','.turbo','.deploy','backups','.store','delivery','backend-admin'}

def run(args,**kw): return subprocess.run([str(x) for x in args],check=True,**kw)
def output(args): return subprocess.check_output([str(x) for x in args],text=True).strip()
def file_digest(path):
    h=hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda:source.read(1024*1024),b''): h.update(block)
    return h.hexdigest()

def ask(label,default=''):
    value=input(f'{label}'+(f' [{default}]' if default else '')+': ').strip()
    return value or default

def digest(root):
    value=hashlib.sha256()
    for directory,dirs,files in os.walk(root):
        for name in dirs:
            if (Path(directory)/name).is_symlink(): raise ValueError('Source directory symlinks are not supported: '+str(Path(directory)/name))
        dirs[:]=sorted(d for d in dirs if d not in EXCLUDE)
        for name in sorted(files):
            path=Path(directory)/name
            if name.startswith('.env') or name.endswith(('.log','.tsbuildinfo')): continue
            relative=path.relative_to(root).as_posix()
            value.update(relative.encode()+b'\0'+str(path.stat().st_mode & 0o777).encode()+b'\0')
            if path.is_symlink(): raise ValueError('Source file symlinks are not supported: '+str(path))
            else:
                with path.open('rb') as source:
                    for block in iter(lambda:source.read(1024*1024),b''): value.update(block)
            value.update(b'\0')
    return value.hexdigest()

def configure(target):
    STATE.mkdir(mode=0o700,exist_ok=True)
    files=list(STATE.glob('*.json'))
    if not target and len(files)==1: target=files[0].stem
    domain=target or ask('دامنه فروشگاه، بدون https').lower()
    if not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*',domain): raise ValueError('دامنه معتبر نیست.')
    path=STATE/(domain+'.json')
    if path.exists(): data=json.loads(path.read_text())
    else:
        data={'domain':domain,'host':ask('IPv4 یا hostname سرور SSH'),'user':ask('کاربر SSH','root'),'port':ask('پورت SSH','22'),'email':ask('ایمیل SSL'),'name':ask('نام فروشگاه','فروشگاه'),'registry':ask('رجیستری ایمیج‌های پایه','docker.arvancloud.ir')}
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]*',data['host']) or not re.fullmatch(r'[a-z_][a-z0-9_-]*',data['user']): raise ValueError('مقصد SSH معتبر نیست.')
    if not str(data['port']).isdigit() or not 1<=int(data['port'])<=65535: raise ValueError('پورت معتبر نیست.')
    if not re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',data['email']): raise ValueError('ایمیل معتبر نیست.')
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.:-]*',data['registry']): raise ValueError('نام رجیستری معتبر نیست.')
    if not data['name'] or '\n' in data['name'] or len(data['name'])>200: raise ValueError('نام فروشگاه معتبر نیست.')
    data['domain']=domain
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n');path.chmod(0o600)
    return data

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target',help='Saved domain; first run asks for server settings')
    parser.add_argument('--yes',action='store_true',help='Apply to the saved target without the final prompt')
    actions=parser.add_mutually_exclusive_group()
    actions.add_argument('--rollback',action='store_true',help='Restore previous application images; database is not rewound')
    actions.add_argument('--status',action='store_true')
    args=parser.parse_args()
    os.umask(0o077)
    for tool in (['ssh'] if args.status or args.rollback else ['ssh','scp','docker','git']):
        if not shutil.which(tool): raise ValueError(f'{tool} روی کامپیوتر محلی لازم است.')
    cfg=configure(args.target)
    host=cfg['user']+'@'+cfg['host'];elevate=[] if cfg['user']=='root' else ['sudo'];ssh=['ssh','-p',str(cfg['port']),'-o','StrictHostKeyChecking=ask',host]
    print(f"مقصد: {host} / {cfg['domain']}",flush=True)
    if args.status or args.rollback:
        store='/opt/banizhe/'+cfg['domain']
        if args.status:
            # Status must work even before Python/the remote controller is installed.
            script='''set -eu
store=$1
project=$2
if [ ! -e "$store" ]; then
  printf '%s\n' 'این فروشگاه هنوز در مسیر نصب ساخته نشده است؛ --status فقط وضعیت را می‌خواند و نصب را شروع نمی‌کند.'
elif [ ! -f "$store/.store/image-deployer.json" ]; then
  printf '%s\n' 'این مسیر وجود دارد ولی نصب متعلق به این ابزار در آن ثبت نشده است؛ هیچ چیزی تغییر نکرد.'
elif [ ! -f "$store/.store/active-release.json" ]; then
  printf '%s\n' 'نصب شروع شده ولی هنوز انتشار موفقی ثبت نشده است. فرمان معمول deploy را برای ادامه اجرا کنید؛ داده‌ای reset نمی‌شود.'
else
  printf '%s\n' 'آخرین انتشار موفق ثبت‌شده:'
  cat "$store/.store/active-release.json"
fi
if command -v docker >/dev/null 2>&1; then
  docker ps -a --filter "label=com.docker.compose.project=$project" --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
fi
'''
            project='banizhe-'+hashlib.sha256(cfg['domain'].encode()).hexdigest()[:12]
            command=[*elevate,'sh','-c',script,'banizhe-status',store,project]
        else:
            if not args.yes and ask('برای بازگشت ایمیج‌ها ROLLBACK بنویسید')!='ROLLBACK': return
            script='''set -eu
store=$1
domain=$2
if [ ! -f "$store/image-server.py" ] || [ ! -s "$store/.store/previous" ]; then
  printf '%s\n' 'نسخه موفق قبلی برای بازگشت پیدا نشد؛ هیچ تغییری انجام نشد.' >&2
  exit 1
fi
exec python3 "$store/image-server.py" rollback "$domain"
'''
            command=[*elevate,'sh','-c',script,'banizhe-rollback',store,cfg['domain']]
        run(ssh[:-1]+['-t',host,shlex.join(command)]);return
    if not args.yes and ask('ساخت/انتقال و نصب یا به‌روزرسانی همین مقصد؟ DEPLOY بنویسید')!='DEPLOY': return
    # Fail before a costly build/upload if the destination cannot run this release.
    preflight='''set -eu
[ "$(uname -m)" = x86_64 ] || { echo 'AMD64 server required' >&2; exit 1; }
[ -d /run/systemd/system ] || { echo 'systemd required' >&2; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] && [ "${VERSION_ID%%.*}" -ge 24 ] || { echo 'Ubuntu 24.04 or newer required' >&2; exit 1; }
'''
    run(ssh+['sh','-s'],input=preflight,text=True)
    run(['docker','info'],stdout=subprocess.DEVNULL)
    run(['docker','buildx','version'],stdout=subprocess.DEVNULL)
    try: revision=output(['git','-C',ROOT,'rev-parse','HEAD']) if (ROOT/'.git').exists() else 'filesystem-snapshot'
    except subprocess.CalledProcessError: revision='uncommitted-source'
    components={'backend':ROOT/'core/backend','admin':ROOT/'core/admin','storefront':ROOT/'frontend'}
    for component,context in components.items():
        if not (context/'Dockerfile').is_file(): raise ValueError('Missing source Dockerfile: '+str(context))
    theme=json.loads((ROOT/'frontend/theme/manifest.json').read_text())
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',theme.get('id','')): raise ValueError('Invalid frontend theme ID')
    hashes={name:digest(path) for name,path in components.items()}
    controller_hash=digest(ROOT/'deployment')
    runtime_hash=digest(ROOT/'core/deploy/template')
    identity=hashlib.sha256(json.dumps({'controller':controller_hash,'runtime':runtime_hash,'sources':hashes,'origin':'https://'+cfg['domain'],'registry':cfg['registry']},sort_keys=True).encode()).hexdigest()
    release=time.strftime('%Y%m%dT%H%M%SZ',time.gmtime())+'-'+identity[:12]
    images={};tags=[]
    for component,context in components.items():
        component_hash=hashlib.sha256((hashes[component]+cfg['domain']+cfg['registry']).encode()).hexdigest()[:20]
        tag=f'banizhe/{component}:{component_hash}'
        present=subprocess.run(['docker','image','inspect',tag],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
        if present:
            label=output(['docker','image','inspect','--format','{{index .Config.Labels "ir.banizhe.source-sha256"}}',tag])
            present=label==hashes[component]
        if not present:
            print('ساخت ایمیج '+component,flush=True)
            run(['docker','buildx','build','--platform','linux/amd64','--load','--provenance=false','--label','org.opencontainers.image.revision='+revision,'--label','ir.banizhe.source-sha256='+hashes[component],'--build-arg','DOCKER_REGISTRY='+cfg['registry'],'--build-arg','INTERNAL_API_URL=http://backend:8080/api/v1','--build-arg','PUBLIC_URL=https://'+cfg['domain'],'--build-arg','ADMIN_ORIGIN=https://'+cfg['domain'],'--build-arg','NEXT_PUBLIC_SITE_URL=https://'+cfg['domain'],'-t',tag,context])
        images[component]=output(['docker','image','inspect','--format','{{.Id}}',tag]);tags.append(tag)
    # Transfer infrastructure images too: the server never needs Docker Hub access.
    for component,base in [('postgres','postgres:18-alpine'),('redis','redis:8.4-alpine'),('caddy','caddy:2.11.9-alpine')]:
        tag=cfg['registry']+'/library/'+base
        if subprocess.run(['docker','image','inspect',tag],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
            run(['docker','pull','--platform','linux/amd64',tag])
        images[component]=output(['docker','image','inspect','--format','{{.Id}}',tag]);tags.append(tag)
    # Refuse a mixed release if the editor changed sources while images were built.
    if digest(ROOT/'deployment')!=controller_hash or digest(ROOT/'core/deploy/template')!=runtime_hash or any(digest(path)!=hashes[name] for name,path in components.items()): raise ValueError('سورس حین ساخت تغییر کرد؛ چیزی به سرور ارسال نشد. دوباره اجرا کنید.')
    with tempfile.TemporaryDirectory(prefix='banizhe-images-') as temporary:
        stage=Path(temporary)
        # Skip layers/images already present on a root/noninteractive-sudo server.
        inventory=subprocess.run(ssh+[shlex.join([*elevate,*(['-n'] if elevate else []),'docker','image','ls','--no-trunc','--quiet'])],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        remote_ids=set(inventory.stdout.split()) if inventory.returncode==0 else set()
        transfer=[tag for tag in tags if output(['docker','image','inspect','--format','{{.Id}}',tag]) not in remote_ids]
        if transfer:
            process=subprocess.Popen(['docker','image','save',*transfer],stdout=subprocess.PIPE)
            try:
                with gzip.open(stage/'images.tar.gz','wb',compresslevel=1) as stream:
                    shutil.copyfileobj(process.stdout,stream,1024*1024)
            finally: process.stdout.close()
            if process.wait()!=0: raise ValueError('Docker image export failed; nothing was uploaded.')
        # Runtime operations only: backend/admin/frontend source and local data stay here.
        with tarfile.open(stage/'runtime.tar','w') as archive:
            for filename in ['store','backup-store.py','restore-store.py','compose.yaml','compose.shared.yaml','Caddyfile','Caddyfile.shared','configure-shared.py','.gitignore']:
                path=ROOT/'core/deploy/template'/filename
                if not path.is_file(): raise ValueError('Missing runtime file: '+str(path))
                archive.add(path,arcname=filename)
        for filename in ['image-server.py','proxy-host.sh','bootstrap-shop.py','default-catalog.json','ubuntu-packages.sh']:
            shutil.copyfile(ROOT/'deployment'/filename,stage/filename)
        meta={'source_kind':'filesystem-snapshot','theme_id':theme['id'],'format':1,'release':release,'revision':revision,'sources':hashes,'images':images,'domain':cfg['domain'],'ssh_host':cfg['host'],'email':cfg['email'],'name':cfg['name']}
        (stage/'release.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
        files=[p for p in stage.iterdir() if p.is_file()]
        (stage/'SHA256SUMS').write_text(''.join(file_digest(p)+'  '+p.name+'\n' for p in files))
        remote=output(ssh+['umask 077; mktemp -d /tmp/banizhe-images.XXXXXXXX'])
        if not re.fullmatch(r'/tmp/banizhe-images\.[A-Za-z0-9]+',remote): raise ValueError('مسیر staging سرور معتبر نیست.')
        run(['scp','-P',str(cfg['port']),*[str(p) for p in stage.iterdir()],host+':'+remote+'/'])
        prepare=shlex.join([*elevate,'sh','-c','command -v python3 >/dev/null || bash ./ubuntu-packages.sh ca-certificates python3'])
        apply=shlex.join([*elevate,'python3','image-server.py','apply',remote])
        command='cd '+shlex.quote(remote)+' && sha256sum -c SHA256SUMS && '+prepare+' && '+apply
        run(ssh[:-1]+['-t',host,command])
    print('انتشار کامل شد. دفعات بعد همین فرمان با --target '+cfg['domain']+' کافی است.')

if __name__=='__main__':
    try: main()
    except (ValueError,subprocess.CalledProcessError,KeyboardInterrupt) as error: raise SystemExit(f'Local command failed (exit {error.returncode}).' if isinstance(error,subprocess.CalledProcessError) else str(error) or 'عملیات متوقف شد.')
