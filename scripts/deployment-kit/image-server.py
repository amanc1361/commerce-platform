#!/usr/bin/env python3
"""Server half of image deployment. Invoked by deploy.sh; never builds application source."""
import fcntl, hashlib, json, os, platform, re, secrets, shutil, socket, subprocess, sys, tarfile, time, urllib.request
from pathlib import Path

HOME=Path('/opt/banizhe')

def run(args,**kw): return subprocess.run([str(x) for x in args],check=True,**kw)
def output(args,**kw): return subprocess.check_output([str(x) for x in args],text=True,**kw).strip()
def fail(text): raise RuntimeError(text)
def atomic(path,text):
    pending=path.with_name(path.name+'.pending');pending.write_text(text);pending.chmod(0o600);pending.replace(path)
def read_env(path): return dict(line.split('=',1) for line in path.read_text().splitlines() if '=' in line and not line.startswith('#'))
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''): h.update(block)
    return h.hexdigest()
def validate_domain(domain):
    if not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*',domain): fail('Invalid domain')
def compose(store,*args,**kw):
    return run(['docker','compose','--env-file',store/'store.env','--env-file',store/'.env.db','--env-file',store/'store.lock.env','-f',store/'compose.yaml',*args],cwd=store,**kw)
def captured_compose(store,*args):
    result=compose(store,*args,stdout=subprocess.PIPE,text=True);return result.stdout.strip()
def psql(store,sql): return captured_compose(store,'exec','-T','postgres','psql','-X','-v','ON_ERROR_STOP=1','-U','commerce','-d','commerce','-tAc',sql)

def ubuntu_packages(*packages):
    run(['bash',Path(__file__).resolve().with_name('ubuntu-packages.sh'),*packages])

def system():
    if platform.machine() not in ('x86_64','amd64'): fail('This image release requires an AMD64 server.')
    release=read_env(Path('/etc/os-release'))
    if sys.version_info<(3,12): fail('Automatic deployment requires Ubuntu 24.04+ with Python 3.12+; existing services were not changed.')
    if release.get('ID','').strip('"')!='ubuntu': fail('Automatic host preparation currently requires Ubuntu.')
    if not Path('/run/systemd/system').is_dir(): fail('systemd is required.')
    packages=[package for command,package in [('curl','curl'),('openssl','openssl'),('flock','util-linux'),('ss','iproute2')] if not shutil.which(command)]
    if packages: ubuntu_packages('ca-certificates',*packages)
    if not shutil.which('docker'):
        if shutil.which('podman') or shutil.which('containerd'): fail('An existing container runtime was found; automatic replacement is refused.')
        ubuntu_packages('ca-certificates','docker.io','docker-compose-v2')
        run(['systemctl','enable','--now','docker'])
    run(['docker','info'],stdout=subprocess.DEVNULL)
    if output(['docker','context','inspect','--format','{{.Endpoints.docker.Host}}'])!='unix:///var/run/docker.sock': fail('A remote Docker context is not supported.')
    if subprocess.run(['docker','compose','version'],stdout=subprocess.DEVNULL).returncode:
        ce=subprocess.run(['dpkg-query','-W','docker-ce'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
        if ce: fail('Existing Docker CE has no Compose plugin. Install its matching docker-compose-plugin from an accessible signed Docker repository; the existing runtime was preserved.')
        ubuntu_packages('docker-compose-v2')

def active(service): return subprocess.run(['systemctl','is-active','--quiet',service]).returncode==0

def proxy_kind():
    if active('nginx'):
        text=output(['nginx','-T'],stderr=subprocess.DEVNULL)
        if '/etc/nginx/conf.d/' not in text: fail('Nginx must include conf.d/*.conf; existing configuration was not changed.')
        return 'nginx'
    if active('caddy'):
        text=output(['systemctl','show','caddy','-p','ExecStart','--value'])
        if '/etc/caddy/Caddyfile' not in text: fail('The existing Caddy uses a custom config path; automatic editing was refused.')
        return 'caddy'
    for line in output(['ss','-H','-ltn']).splitlines():
        fields=line.split()
        if len(fields)>3 and fields[3].rsplit(':',1)[-1] in ('80','443'):
            fail('An unidentified listener owns port 80/443; no existing service was stopped.')
    for port in (80,443):
        with socket.socket() as test:
            try: test.bind(('0.0.0.0',port))
            except OSError: fail(f'Port {port} is owned by an unidentified/container proxy. No existing service was stopped; identify its domain routing before continuing.')
    ubuntu_packages('caddy')
    run(['systemctl','enable','--now','caddy'])
    return 'caddy'

def free_port():
    reserved=set()
    for marker in HOME.glob('*/.store/image-deployer.json'):
        reserved.add(int(json.loads(marker.read_text())['port']))
    for port in range(18081,18281):
        if port in reserved: continue
        with socket.socket() as probe:
            try: probe.bind(('127.0.0.1',port));return port
            except OSError: pass
    fail('No free internal gateway port was found.')

def verify_stage(stage):
    if (stage/'SHA256SUMS').is_symlink(): fail('Checksum manifest cannot be a symlink.')
    allowed={'images.tar.gz','images.tar','runtime.tar','release.json','image-server.py','proxy-host.sh','bootstrap-shop.py','default-catalog.json','ubuntu-packages.sh'}
    records=(stage/'SHA256SUMS').read_text().splitlines()
    checked=set()
    for line in records:
        checksum,name=line.split('  ',1)
        if name not in allowed or name in checked or not re.fullmatch('[0-9a-f]{64}',checksum): fail('Invalid release manifest.')
        file=stage/name
        if file.is_symlink() or not file.is_file() or digest(file)!=checksum: fail('Release checksum mismatch: '+name)
        checked.add(name)
    if not {'runtime.tar','release.json','image-server.py','proxy-host.sh','bootstrap-shop.py','default-catalog.json','ubuntu-packages.sh'}<=checked: fail('Incomplete release.')
    if {path.name for path in stage.iterdir()} != checked|{'SHA256SUMS'}: fail('Unlisted release files are not allowed.')
    if {'images.tar','images.tar.gz'} <= checked: fail('Ambiguous image archive.')
    # An update may transfer no images when every pinned ID is already loaded.
    meta=json.loads((stage/'release.json').read_text());validate_domain(meta['domain'])
    if meta.get('format')!=1 or not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}',meta['release']): fail('Unsupported release format.')
    if not re.fullmatch(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',meta['email']): fail('Invalid TLS email.')
    if set(meta['images'])!={'backend','admin','storefront','postgres','redis','caddy'}: fail('Incomplete image set.')
    if not all(re.fullmatch(r'sha256:[0-9a-f]{64}',v) for v in meta['images'].values()): fail('Images must be pinned local IDs.')
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',meta.get('theme_id','')): fail('Missing or invalid theme identity.')
    return meta

def install_runtime(stage,store,meta,cfg):
    # Runtime shell scripts only; no source checkout, devbox env or local data.
    allowed={'store','backup-store.py','restore-store.py','compose.yaml','compose.shared.yaml','Caddyfile','Caddyfile.shared','configure-shared.py','.gitignore'}
    with tarfile.open(stage/'runtime.tar') as archive:
        members=archive.getmembers()
        if len(members)!=len(allowed) or {m.name for m in members}!=allowed: fail('Incomplete or duplicate runtime files.')
        if any(not m.isfile() or m.size>8*1024*1024 for m in members): fail('Invalid runtime file type or size.')
        for member in members:
            if member.name not in allowed or not member.isfile(): fail('Invalid runtime file.')
            (store/member.name).write_bytes(archive.extractfile(member).read())
    (store/'store').chmod(0o700)
    compose_text=(store/'compose.yaml').read_text()
    original='ports: ["80:80","443:443","443:443/udp"]'
    if original not in compose_text: fail('Unexpected runtime proxy template.')
    compose_text=compose_text.replace(original,'ports: ["127.0.0.1:${GATEWAY_PORT:?}:80"]')
    (store/'compose.yaml').write_text(compose_text)
    shutil.copyfile(store/'Caddyfile.shared',store/'Caddyfile')
    images=dict(meta['images'])
    old=store/'.store/active'
    if old.exists():
        prior=read_env(old)
        # Do not silently upgrade PostgreSQL/Redis/proxy with an application release.
        for component,key in [('postgres','POSTGRES_IMAGE'),('redis','REDIS_IMAGE'),('caddy','CADDY_IMAGE')]:
            images[component]=prior[key]
    keys={'backend':'BACKEND_IMAGE','admin':'ADMIN_IMAGE','storefront':'STOREFRONT_IMAGE','postgres':'POSTGRES_IMAGE','redis':'REDIS_IMAGE','caddy':'CADDY_IMAGE'}
    atomic(store/'store.lock.env',''.join(keys[k]+'='+v+'\n' for k,v in images.items()))
    atomic(store/'store.env',f"STORE_PROJECT_NAME={cfg['project']}\nSHOP_DOMAIN={meta['domain']}\nADMIN_DOMAIN={meta['domain']}\nACME_EMAIL={meta['email']}\nGATEWAY_PORT={cfg['port']}\n")
    run(['bash',store/'store','init'],cwd=store)
    return images

def migration_preflight(store,image):
    # Check pending migrations on a disposable DB, before touching the live schema.
    name='releasecheck_'+secrets.token_hex(6)
    env=read_env(store/'.env.db');project=read_env(store/'store.env')['STORE_PROJECT_NAME']
    dump=store/'.store/preflight.dump'
    with dump.open('wb') as stream: compose(store,'exec','-T','postgres','pg_dump','-Fc','-U','commerce','commerce',stdout=stream)
    psql(store,'CREATE DATABASE '+name)
    try:
        with dump.open('rb') as stream: compose(store,'exec','-T','postgres','pg_restore','--exit-on-error','--no-owner','--no-acl','-U','commerce','-d',name,stdin=stream)
        run(['docker','run','--rm','--network',project+'_default','-e','DATABASE_URL=postgres://commerce:'+env['POSTGRES_PASSWORD']+'@postgres:5432/'+name,'--entrypoint','/app/migrate',image])
    finally:
        psql(store,'DROP DATABASE '+name+' WITH (FORCE)')
        dump.unlink(missing_ok=True)

def configure_proxy(store,stage,cfg,meta):
    if shutil.which('ufw') and 'Status: active' in output(['ufw','status'],env=dict(os.environ,LC_ALL='C')):
        run(['ufw','allow','80/tcp']);run(['ufw','allow','443/tcp'])
    env=dict(os.environ,state=str(store/'.store/proxy'),domain=meta['domain'],proxy=cfg['proxy'],ipv6=cfg.get('ipv6',''),gateway_port=str(cfg['port']),email=meta['email'],caddy_config='/etc/caddy/Caddyfile')
    Path(env['state']).mkdir(mode=0o700,exist_ok=True)
    run(['bash',stage/'proxy-host.sh'],env=env)

def apply(stage):
    meta=verify_stage(stage);domain=meta['domain'];store=HOME/domain
    if HOME.is_symlink(): fail('Installation root cannot be a symlink.')
    HOME.mkdir(mode=0o700,exist_ok=True)
    lockfile=(HOME/('.'+domain+'.lock')).open('a');fcntl.flock(lockfile,fcntl.LOCK_EX|fcntl.LOCK_NB)
    system()
    if store.is_symlink(): fail('Store path cannot be a symlink.')
    marker=store/'.store/image-deployer.json'
    if store.exists() and not marker.exists(): fail('This directory belongs to another installation; it was not adopted.')
    if not marker.exists():
        # Reserve gateway assignments across stores, including stopped installations.
        with (HOME/'.allocation.lock').open('a') as allocation:
            fcntl.flock(allocation,fcntl.LOCK_EX|fcntl.LOCK_NB)
            project='banizhe-'+hashlib.sha256(domain.encode()).hexdigest()[:12]
            if output(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project]): fail('An existing Compose project already owns this identity.')
            # DNS must target this host, not a proxy/CDN or another existing shop.
            target=meta.get('ssh_host',domain)
            addresses=lambda name:{item[4][0] for item in socket.getaddrinfo(name,443,type=socket.SOCK_STREAM)}
            published=addresses(domain);expected=addresses(target)
            for interface in json.loads(output(['ip','-j','address','show'])):
                expected.update(item['local'] for item in interface.get('addr_info',[]) if item.get('scope')=='global')
            if not published or not published<=expected:
                fail(f'DNS mismatch for {domain}: resolved on this server to {", ".join(sorted(published)) or "(none)"}; '
                     f'SSH target {target}; accepted host addresses: {", ".join(sorted(expected))}. '
                     'Point all domain A/AAAA records to this SSH server (DNS-only for initial TLS), then retry.')
            ipv6=next((address for address in sorted(published) if ':' in address),'')
            proxy=proxy_kind()
            (store/'.store').mkdir(parents=True,mode=0o700)
            cfg={'domain':domain,'project':project,'proxy':proxy,'port':free_port(),'ipv6':ipv6}
            atomic(marker,json.dumps(cfg)+'\n')
    cfg=json.loads(marker.read_text())
    if cfg['domain']!=domain or cfg['project']!='banizhe-'+hashlib.sha256(domain.encode()).hexdigest()[:12]: fail('Store identity mismatch.')
    if not active(cfg['proxy']): fail('The previously selected host proxy is no longer active; no other proxy was installed.')
    first=not (store/'.store/active').exists()
    if first:
        # Leave diagnostics available even if image loading/bootstrap fails.
        shutil.copyfile(stage/'image-server.py',store/'image-server.py')
    old_files={name:(store/name).read_bytes() for name in ['store','backup-store.py','restore-store.py','configure-shared.py','compose.shared.yaml','Caddyfile.shared','image-server.py','proxy-host.sh','bootstrap-shop.py','default-catalog.json','ubuntu-packages.sh','compose.yaml','Caddyfile','store.env','store.lock.env','.store/active','.store/previous','.store/active-release.json','.store/previous-release.json'] if (store/name).exists()}
    image_file=stage/('images.tar.gz' if (stage/'images.tar.gz').exists() else 'images.tar')
    if image_file.exists(): run(['docker','image','load','-i',image_file])
    for image in meta['images'].values():
        if output(['docker','image','inspect','--format','{{.Architecture}}',image])!='amd64': fail('Wrong image architecture.')
    try:
        images=install_runtime(stage,store,meta,cfg)
        meta['images']=images
        atomic(store/'.store/incoming-release.json',json.dumps(meta,ensure_ascii=False)+'\n')
        compose(store,'up','-d','--no-recreate','--wait','--wait-timeout','180','postgres','redis')
        if first:
            compose(store,'run','--rm','--no-deps','migrate')
            compose(store,'up','-d','--no-deps','--wait','--wait-timeout','180','backend','admin','storefront','caddy')
            for attempt in range(30):
                try:
                    req=urllib.request.Request('http://127.0.0.1:'+str(cfg['port'])+'/api/v1/storefront/revision',headers={'Host':domain})
                    with urllib.request.urlopen(req,timeout=3) as response: json.load(response)
                    break
                except (OSError,ValueError):
                    if attempt==29: fail('The local API gateway did not become ready.')
                    time.sleep(1)
            password=store/'.store/initial-admin-password.txt'
            admin=psql(store,"SELECT EXISTS(SELECT 1 FROM user_roles u JOIN roles r ON r.id=u.role_id WHERE r.code='administrator')")
            if admin=='f':
                result=captured_compose(store,'exec','-T','backend','/app/bootstrap-admin','--username','owner-admin')
                atomic(password,result+'\n')
            if not password.exists(): fail('An existing administrator was found without its installer password file; no password was reset.')
            if not (store/'.store/content-initialized').exists():
                run(['python3',stage/'bootstrap-shop.py',str(store),str(stage/'default-catalog.json')])
            configure_proxy(store,stage,cfg,meta)
            run(['bash',store/'store','check-candidate'],cwd=store)
        else:
            # Keep a recovery copy before replacing operator runtime scripts.
            release_backup=store/'backups'/('runtime-'+meta['release']);release_backup.mkdir(parents=True,mode=0o700)
            for name,data in old_files.items():
                target=release_backup/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
            old_env=read_env(store/'.store/active')
            app_changed=any(images[key]!=old_env[envkey] for key,envkey in [('backend','BACKEND_IMAGE'),('admin','ADMIN_IMAGE'),('storefront','STOREFRONT_IMAGE')])
            runtime_changed=any(old_files.get(name)!=(store/name).read_bytes() for name in ['store','compose.yaml','Caddyfile','store.env'])
            if app_changed or runtime_changed:
                if images['backend']!=old_env['BACKEND_IMAGE']:
                    migration_preflight(store,images['backend'])
                else:
                    run(['bash',store/'store','backup-full'],cwd=store)
                run(['bash',store/'store','upgrade'],cwd=store)
            else:
                run(['bash',store/'store','check'],cwd=store)
        # Check the domain belongs to this database; store.check already compares epochs.
        manifest=json.load(urllib.request.urlopen('https://'+domain+'/api/commerce/manifest',timeout=30))
        if manifest.get('manifest',{}).get('id')!=meta['theme_id']: fail('The active storefront theme does not match this release.')
        if first:
            atomic(store/'.store/active',(store/'store.lock.env').read_text())
        prior=store/'.store/active-release.json'
        if prior.exists() and old_files.get('.store/active')!=(store/'.store/active').read_bytes():
            shutil.copyfile(prior,store/'.store/previous-release.json')
        atomic(prior,json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
        for name in ['image-server.py','proxy-host.sh','bootstrap-shop.py','default-catalog.json','ubuntu-packages.sh']: shutil.copyfile(stage/name,store/name)
        # Daily full DB + media + secret configuration backups, isolated by domain.
        unit='banizhe-backup-'+cfg['project']
        Path('/etc/systemd/system/'+unit+'.service').write_text(f'[Unit]\nDescription=Banizhe full backup {domain}\n[Service]\nType=oneshot\nWorkingDirectory={store}\nExecStart=/usr/bin/python3 {store}/image-server.py backup {domain}\nUMask=0077\n')
        Path('/etc/systemd/system/'+unit+'.timer').write_text('[Unit]\nDescription=Daily Banizhe backup\n[Timer]\nOnCalendar=*-*-* 03:15:00\nRandomizedDelaySec=1800\nPersistent=true\n[Install]\nWantedBy=timers.target\n')
        run(['systemctl','daemon-reload']);run(['systemctl','enable','--now',unit+'.timer'])
        image_file.unlink(missing_ok=True)
        print(f'انتشار موفق: https://{domain}\nادمین: https://{domain}/admin-login\nمدیر اولیه: owner-admin\nفایل خصوصی رمز روی سرور: {store}/.store/initial-admin-password.txt\nنسخه: {meta["release"]}',flush=True)
    except BaseException:
        if not first and old_files:
            for name,data in old_files.items(): (store/name).write_bytes(data)
            for name in ['.store/previous','.store/previous-release.json']:
                if name not in old_files: (store/name).unlink(missing_ok=True)
            # New release metadata must not survive recovery when no prior receipt existed.
            for name in ['.store/active-release.json']:
                if name not in old_files: (store/name).unlink(missing_ok=True)
            # Restoring the old lock/runtime does not reverse database migrations.
            compose(store,'up','-d','--no-deps','--wait','--wait-timeout','180','backend','admin','storefront','caddy')
            print('ایمیج و تنظیمات قبلی برگردانده شد؛ schema دیتابیس به عقب برگردانده نشده است.',file=sys.stderr)
        raise

def main():
    os.umask(0o077)
    if os.geteuid()!=0: fail('Run this server command through sudo.')
    if len(sys.argv)!=3: fail('Usage: image-server.py apply STAGING | status DOMAIN | rollback DOMAIN | backup DOMAIN')
    action,value=sys.argv[1:]
    if action=='apply': apply(Path(value).resolve());return
    validate_domain(value);store=HOME/value
    if not (store/'.store/image-deployer.json').exists(): fail('This store has not been installed by this deployer.')
    if action=='status':
        required=['store.env','.env.db','store.lock.env','compose.yaml']
        if all((store/name).is_file() for name in required): compose(store,'ps','-a')
        receipt=store/'.store/active-release.json'
        if receipt.exists(): print(receipt.read_text())
        else: print('نصب هنوز انتشار موفقی ندارد؛ فرمان معمول deploy را برای ادامه اجرا کنید. هیچ داده‌ای reset نشده است.')
        return
    if action=='backup':
        lockfile=(HOME/('.'+value+'.lock')).open('a');fcntl.flock(lockfile,fcntl.LOCK_EX)
        run(['bash',store/'store','backup-full'],cwd=store);return
    if action=='rollback':
        if not (store/'.store/previous-release.json').is_file() or not (store/'.store/active-release.json').is_file(): fail('No previous successful release receipt; rollback was not attempted.')
        lockfile=(HOME/('.'+value+'.lock')).open('a');fcntl.flock(lockfile,fcntl.LOCK_EX|fcntl.LOCK_NB)
        run(['bash',store/'store','rollback'],cwd=store)
        current=store/'.store/active-release.json';previous=store/'.store/previous-release.json'
        if previous.exists():
            old=current.read_text();atomic(current,previous.read_text());atomic(previous,old)
        return
    fail('Unknown operation')

if __name__=='__main__':
    try: main()
    except subprocess.CalledProcessError as error:
        # Commands such as migration preflight carry DATABASE_URL; never echo argv.
        raise SystemExit(f'عملیات سرور با کد {error.returncode} متوقف شد؛ جزئیات سرویس را در لاگ خصوصی همان فروشگاه بررسی کنید.') from None
    except (RuntimeError,ValueError,OSError) as error: raise SystemExit(str(error))
