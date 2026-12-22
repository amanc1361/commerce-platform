#!/usr/bin/env bash
# Run on the destination server after SSH. Supports GitHub or uploaded local source snapshots.
set -Eeuo pipefail
umask 077
SCRIPT_VERSION=3
base=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ubuntu_packages(){ bash "$base/ubuntu-packages.sh" "$@"; }
local_bundle=''
source_mode=github
stage=inputs
state=''
fail(){ printf '\nخطا: %s\n' "$*" >&2; exit 1; }
info(){ printf '\n%s\n' "$*"; }
ask(){ local key=$1 label=$2 default=${3:-} answer; printf '%s%s: ' "$label" "${default:+ [$default]}" >/dev/tty; IFS= read -r answer </dev/tty || fail 'ورودی قطع شد'; printf -v "$key" '%s' "${answer:-$default}"; }
on_error(){ local code=$?; trap - ERR; printf '\nمرحله %s کامل نشد (کد %s). داده و volume حذف نشده است. همین فایل را دوباره اجرا کنید.\n' "$stage" "$code" >&2; [[ -z $state ]] || printf 'وضعیت نصب: %s\n' "$state" >&2; exit "$code"; }
trap on_error ERR
if [[ ${1:-} == --help ]]; then
 cat <<'HELP'
Usage: sudo bash deploy-server.sh [--local-bundle /absolute/path/sources.tar]
Keep ubuntu-packages.sh beside this script.
Interactive Ubuntu AMD64 installer for a fresh server or an existing server.
Existing-host automation supports a systemd-managed host Nginx or Caddy proxy.
Uses the selected Commerce core's new-store/store/install/finish-install tools.
DNS records need domain-provider access: the script explains them and waits.
GitHub mode: root Git credentials must already be configured.
Local mode: run upload-local.sh on your computer, then use its printed server command.
Both modes build the selected source on the server; neither pushes source to GitHub.
No database reset, service removal, Docker prune, existing-site upgrade or source push.
HELP
 exit 0
fi
if [[ ${1:-} == --local-bundle ]]; then
 [[ $# == 2 && -f $2 ]] || fail 'مسیر فایل sources.tar را بدهید.'
 local_bundle=$(realpath "$2"); source_mode=local
elif (($#)); then fail 'گزینه معتبر نیست؛ --help را ببینید.'; fi
[[ -r /dev/tty && -w /dev/tty ]] || fail 'از یک ترمینال SSH تعاملی اجرا کنید.'
if ((EUID!=0)); then exec sudo --preserve-env=SSH_AUTH_SOCK,SSH_CONNECTION bash "$(realpath "$0")" "$@"; fi
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || fail 'این نسخه برای Linux AMD64 است.'
# os-release belongs to the host OS, not to the supplied template.
. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID =~ ^(22\.04|24\.04|26\.04)$ ]] || fail 'Ubuntu 22.04/24.04/26.04 لازم است.'
[[ -d /run/systemd/system ]] || fail 'systemd فعال لازم است.'
[[ -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} ]] || fail 'متغیر Docker راه دور را حذف کنید؛ نصب فقط روی همین میزبان است.'
ask mode 'نوع سرور: 1=تازه/اختصاصی، 2=دارای سایت‌های دیگر' 1
[[ $mode == 1 || $mode == 2 ]] || fail 'فقط 1 یا 2 وارد کنید.'
ask domain 'دامنه فروشگاه بدون https و مسیر'
domain=${domain,,}
[[ ${#domain} -le 253 && $domain =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])?$ ]] || fail 'دامنه معتبر ASCII یا punycode لازم است؛ IP و wildcard پذیرفته نیست.'
state="/var/lib/commerce-deploy/$domain"
store_dir="/opt/commerce/$domain"
[[ ! -L /var/lib/commerce-deploy && ! -L $state && ! -L $store_dir ]] || fail 'مسیر نصب یا وضعیت symlink است.'
if [[ -f $state/config.json ]]; then
 command -v python3 >/dev/null || fail 'برای ادامه نصب قبلی python3 را برگردانید.'
 saved_mode=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["mode"])' "$state/config.json")
 [[ $mode == "$saved_mode" ]] || fail 'نوع نصب قبلی عوض نشد؛ همان گزینه قبلی را انتخاب کنید.'
 load(){ python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],""))' "$state/config.json" "$1"; }
 email=$(load email); shop_name=$(load shop_name); core_repo=$(load core_repo); core_ref=$(load core_ref)
 front_repo=$(load front_repo); front_ref=$(load front_ref); ipv4=$(load ipv4); ipv6=$(load ipv6)
 proxy=$(load proxy); caddy_config=$(load caddy_config); gateway_port=$(load gateway_port)
 saved_source=$(load source_mode); saved_source=${saved_source:-github}
 [[ $source_mode == "$saved_source" ]] || fail 'روش منبع نصب قبلی متفاوت است؛ همان فرمان قبلی را اجرا کنید.'
 firewall=$(load firewall); backup_daily=$(load backup_daily); ssh_port=$(load ssh_port)
 info 'تنظیمات نصب قبلی خوانده شد؛ ref و کلیدها عوض نمی‌شوند.'
else
 [[ ! -e $store_dir ]] || fail 'این مسیر نصب دیگری است؛ این ابزار نصب موجود ناشناخته را تصاحب نمی‌کند.'
 ask email 'ایمیل برای SSL'
 [[ $email =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || fail 'ایمیل معتبر نیست.'
 ask shop_name 'نام فروشگاه'
 [[ -n $shop_name && ${#shop_name} -le 500 ]] || fail 'نام فروشگاه لازم است.'
 ask ipv4 'IPv4 عمومی همین سرور'
 ask ipv6 'IPv6 عمومی همین سرور، اگر رکورد AAAA دارید؛ در غیر این صورت خالی'
 if [[ $source_mode == github ]]; then
 ask core_repo 'مخزن GitHub هسته Commerce، HTTPS یا SSH بدون توکن'
 ask core_ref 'tag/commit/branch هسته سازگار با --from-git' main
 ask front_repo 'مخزن GitHub فرانت؛ Dockerfile و package.json باید در ریشه آن باشند'
 ask front_ref 'tag/commit/branch فرانت' main
 else
  core_repo=https://github.com/commerce-local/core; front_repo=https://github.com/commerce-local/frontend
  core_ref=main; front_ref=main
 fi
 proxy=''; caddy_config=''; gateway_port=''
 if [[ $mode == 2 ]]; then
  ask proxy 'پراکسی موجود روی خود میزبان: nginx یا caddy'
  [[ $proxy == nginx || $proxy == caddy ]] || fail 'پراکسی کانتینری یا سفارشی بدون شناسایی شبکه/پیکربندی قابل تغییر خودکار نیست؛ هیچ سرویسی تغییر نکرد.'
  if [[ $proxy == caddy ]]; then ask caddy_config 'مسیر Caddyfile فعال' /etc/caddy/Caddyfile; fi
  ask gateway_port 'پورت آزاد gateway داخلی فروشگاه روی 127.0.0.1' 18081
  [[ $gateway_port =~ ^[0-9]{4,5}$ && $gateway_port -ge 1024 && $gateway_port -le 65535 ]] || fail 'پورت معتبر نیست.'
 fi
 ssh_port=${SSH_CONNECTION:-}; ssh_port=${ssh_port##* }; [[ $ssh_port =~ ^[0-9]+$ ]] || ssh_port=22
 ask ssh_port 'پورت SSH فعلی، برای حفظ دسترسی فایروال' "$ssh_port"
 [[ $ssh_port =~ ^[0-9]{1,5}$ && $ssh_port -ge 1 && $ssh_port -le 65535 ]] || fail 'پورت SSH معتبر نیست.'
 ask firewall 'باز کردن SSH/80/443 در UFW موجود؟ روی سرور تازه UFW نیز فعال شود؟ yes/no' yes
 ask backup_daily 'پشتیبان روزانه دیتابیس روی همین سرور ساخته شود؟ yes/no' yes
 [[ $firewall =~ ^(yes|no)$ && $backup_daily =~ ^(yes|no)$ ]] || fail 'yes یا no وارد کنید.'
fi
for key in core_repo front_repo; do
 value=${!key}; value=${value%.git}; printf -v "$key" '%s' "$value"
 [[ $value =~ ^(https://github\.com/|git@github\.com:)[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || fail 'فقط URL گیت‌هاب بدون رمز/توکن پشتیبانی می‌شود.'
done
for ref in "$core_ref" "$front_ref"; do [[ $ref =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ && $ref != *..* ]] || fail 'Git ref معتبر نیست.'; done
if [[ $proxy == caddy ]]; then [[ $caddy_config == /* && $caddy_config != *$'\n'* && ! -L $caddy_config ]] || fail 'Caddyfile باید فایل عادی با مسیر مطلق باشد.'; fi
printf '\nنوع نصب: %s\nدامنه: %s\nمسیر: %s\nهسته: %s @ %s\nفرانت: %s @ %s\n' "$mode" "$domain" "$store_dir" "$core_repo" "$core_ref" "$front_repo" "$front_ref"
printf '\nروش دریافت سورس: %s\n' "$source_mode"
info 'این اجرا بسته‌های لازم، ایمیج‌ها، migration، مدیر اولیه، پیکربندی دامنه و SSL را آماده می‌کند. ساخت/نصب کد این دو مخزن روی همین سرور مجاز خواهد بود. دیتای devbox منتقل نمی‌شود.'
ask consent 'برای شروع دقیقاً INSTALL بنویسید'
[[ $consent == INSTALL ]] || fail 'عملی انجام نشد.'
stage=prerequisites
export DEBIAN_FRONTEND=noninteractive
missing=()
for pair in git:git curl:curl python3:python3 openssl:openssl flock:util-linux ss:iproute2 dig:dnsutils; do
 command -v "${pair%%:*}" >/dev/null || missing+=("${pair#*:}")
done
if ((${#missing[@]})); then ubuntu_packages ca-certificates "${missing[@]}"; fi
install -d -m 0700 /var/lib/commerce-deploy "$state"
exec 7>"$state/wizard.lock"; flock -n 7 || fail 'همین نصب در ترمینال دیگری فعال است.'
if [[ ! -f $state/config.json ]]; then
 python3 - "$state/config.json" "$mode" "$email" "$shop_name" "$core_repo" "$core_ref" "$front_repo" "$front_ref" "$ipv4" "$ipv6" "$proxy" "$caddy_config" "$gateway_port" "$firewall" "$backup_daily" "$ssh_port" "$source_mode" <<'PY'
import json,os,sys,ipaddress
path,*values=sys.argv[1:]
keys='mode email shop_name core_repo core_ref front_repo front_ref ipv4 ipv6 proxy caddy_config gateway_port firewall backup_daily ssh_port source_mode'.split()
ipaddress.IPv4Address(values[7])
if values[8]:ipaddress.IPv6Address(values[8])
with open(path,'x') as f:json.dump(dict(zip(keys,values)),f,ensure_ascii=False,indent=2)
PY
fi
if [[ $mode == 2 ]]; then
 command -v "$proxy" >/dev/null || fail 'پراکسی انتخاب‌شده روی خود میزبان نصب نیست.'
 systemctl is-active --quiet "$proxy" || fail 'پراکسی انتخاب‌شده سرویس systemd فعال نیست؛ هیچ سرویس موجودی شروع/متوقف نشد.'
 if [[ $proxy == nginx ]]; then
  nginx -t
  nginx -T 2>"$state/nginx-diagnostic.txt" | python3 -c 'import sys; s=sys.stdin.read(); sys.exit(0 if "/etc/nginx/conf.d/" in s else 1)' || fail 'Nginx باید conf.d/*.conf را در بلوک http وارد کند.'
 else
  [[ -f $caddy_config ]] || fail 'Caddyfile پیدا نشد.'
  systemctl show caddy -p ExecStart --value | grep -Fq -- "$caddy_config" || fail 'این فایل با ExecStart سرویس Caddy تطبیق ندارد.'
  caddy validate --config "$caddy_config" --adapter caddyfile
 fi
fi
stage=dns
while ! python3 - "$domain" "$ipv4" "$ipv6" <<'PY'
import ipaddress,socket,sys
host,v4,v6=sys.argv[1:]; allowed={ipaddress.ip_address(v4)}
if v6:allowed.add(ipaddress.ip_address(v6))
try: addresses={ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(host,443,type=socket.SOCK_STREAM)}
except OSError:raise SystemExit('DNS هنوز آماده نیست.')
print('DNS:',host,', '.join(map(str,addresses)))
if not addresses or not addresses<=allowed or ipaddress.ip_address(v4) not in addresses:raise SystemExit('A/AAAA با IPهای واردشده یکسان نیست؛ موقتاً CDN/proxy را DNS-only کنید.')
PY
 do
 printf 'در پنل دامنه A برای %s به %s تنظیم کنید. AAAA اشتباه را اصلاح/حذف کنید. این فایل بدون دسترسی حساب DNS نمی‌تواند رکورد ثبت کند.\n' "$domain" "$ipv4"
 ask retry 'پس از اصلاح، Enter برای بررسی دوباره؛ q برای خروج'
 [[ $retry != q ]] || fail 'DNS کامل نشد؛ اجرای دوباره تنظیمات را حفظ می‌کند.'
done
stage=sources
export GIT_TERMINAL_PROMPT=0
export GIT_SSH_COMMAND='ssh -o BatchMode=yes -o StrictHostKeyChecking=yes'
checkout(){
 local repo=$1 ref=$2 dest=$3
 if [[ ! -d $dest/.git ]]; then
  mkdir -p "$dest"; git init -q "$dest"; git -C "$dest" remote add origin "$repo"
 fi
 [[ $(git -C "$dest" remote get-url origin) == "$repo" ]] || fail 'مخزن مسیر cache تغییر کرده است.'
 if [[ ! -f $dest/.wizard-pinned ]]; then
  git -C "$dest" fetch --depth=1 origin "$ref" || fail 'دریافت Git ناموفق بود؛ credential/کلید و known_hosts حساب root یا SSH agent را آماده کنید؛ توکن را داخل URL نگذارید.'
  (umask 022; git -C "$dest" -c core.hooksPath=/dev/null checkout -q --detach FETCH_HEAD)
  git -C "$dest" rev-parse HEAD >"$dest/.wizard-pinned"
 fi
 [[ $(git -C "$dest" rev-parse HEAD) == "$(cat "$dest/.wizard-pinned")" ]] || fail 'commit مسیر cache تغییر کرده است.'
 [[ -z $(git -C "$dest" status --porcelain --untracked-files=no) ]] || fail 'سورس cache تغییر محلی دارد؛ reset خودکار انجام نشد.'
}
if [[ $source_mode == local ]]; then
 python3 - "$local_bundle" "$state" <<'PYIMPORT'
import sys,tarfile,json,hashlib,subprocess
from pathlib import Path
archive,state=map(Path,sys.argv[1:]);dest=state/'uploaded';dest.mkdir(exist_ok=True)
with tarfile.open(archive,'r:') as t:
 members=t.getmembers();expected={'sources.json','core.bundle','frontend.bundle'}
 if set(m.name for m in members)!=expected or len(members)!=3 or any(not m.isfile() or m.size>4*1024**3 for m in members):raise SystemExit('بسته منبع معتبر نیست.')
 meta=json.load(t.extractfile('sources.json'))
 for name in ('core','frontend'):
  path=dest/(name+'.bundle');digest=hashlib.sha256()
  temp=dest/(name+'.pending')
  with t.extractfile(name+'.bundle') as src,temp.open('wb') as out:
   for data in iter(lambda:src.read(1024*1024),b''):digest.update(data);out.write(data)
  if digest.hexdigest()!=meta[name]['sha256']:temp.unlink();raise SystemExit('checksum بسته نادرست است')
  if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()!=digest.hexdigest():temp.unlink();raise SystemExit('منبع نصب قبلی تغییر کرده؛ اجرای release جدا لازم است.')
  temp.replace(path)
  bare=dest/(name+'.git')
  if not bare.exists():subprocess.run(['git','init','--bare',str(bare)],check=True,stdout=subprocess.DEVNULL)
  subprocess.run(['git','--git-dir='+str(bare),'bundle','verify',str(path)],check=True,stdout=subprocess.DEVNULL)
  subprocess.run(['git','--git-dir='+str(bare),'-c','core.hooksPath=/dev/null','fetch',str(path),'refs/heads/main:refs/heads/main'],check=True)
PYIMPORT
 # Process-only rewrites let the official Git source installer consume local snapshots.
 # No global Git config, remote server, source patch or GitHub upload is needed.
 export GIT_CONFIG_COUNT=3
 export GIT_CONFIG_KEY_0="url.file://$state/uploaded/core.git.insteadOf"
 export GIT_CONFIG_VALUE_0=https://github.com/commerce-local/core
 export GIT_CONFIG_KEY_1="url.file://$state/uploaded/frontend.git.insteadOf"
 export GIT_CONFIG_VALUE_1=https://github.com/commerce-local/frontend
 export GIT_CONFIG_KEY_2=protocol.file.allow GIT_CONFIG_VALUE_2=always
fi
checkout "$core_repo" "$core_ref" "$state/core"
checkout "$front_repo" "$front_ref" "$state/frontend"
core_sha=$(cat "$state/core/.wizard-pinned"); front_sha=$(cat "$state/frontend/.wizard-pinned")
for file in install new-store scripts/git-source-build.py scripts/finish-install.py deploy/template/store deploy/template/compose.shared.yaml; do [[ -f $state/core/$file ]] || fail "هسته انتخاب‌شده فایل لازم را ندارد: $file"; done
grep -q -- --from-git "$state/core/install" || fail 'این commit هسته نصب از Git را ندارد؛ نسخه سازگار باید اول منتشر شود.'
python3 - "$state/frontend" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1])
for f in ('Dockerfile','package.json','package-lock.json','theme/manifest.json','.dockerignore'):
 if not (p/f).is_file():raise SystemExit('فرانت باید مستقل و این فایل در ریشه مخزن باشد: '+f)
a=json.loads((p/'package.json').read_text());lock=json.loads((p/'package-lock.json').read_text())
if a.get('dependencies',{}).get('next') != lock.get('packages',{}).get('node_modules/next',{}).get('version'):raise SystemExit('Next باید دقیقاً با lockfile برابر باشد.')
if any(str(value).startswith('file:vendor/') and not (p/str(value)[5:]).is_file() for value in a.get('dependencies',{}).values()):raise SystemExit('بسته vendor ارجاع‌شده موجود نیست.')
if '.env' not in (p/'.dockerignore').read_text():raise SystemExit('فایل‌های env خصوصی باید از Docker context حذف شوند.')
import subprocess
tracked=subprocess.check_output(['git','-C',str(p),'ls-files','-z']).decode().split('\0')
for file in tracked:
 if file in ('.env','.env.local','.env.production','credentials.txt') or file.startswith('backend-admin/'):
  raise SystemExit('فایل خصوصی/devbox در مخزن فرانت است؛ ابتدا انتشار آن اصلاح شود: '+file)
PY
if command -v docker >/dev/null; then
 [[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]] || fail 'فقط Docker محلی استاندارد پشتیبانی می‌شود.'
 docker info >/dev/null
 if ! docker buildx version >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  if dpkg-query -W docker-ce >/dev/null 2>&1; then
   fail 'Docker CE موجود افزونه لازم ندارد؛ افزونه سازگار buildx/compose را از مخزن امضاشده آن نصب کنید. runtime موجود تغییر نکرد.'
  else ubuntu_packages docker-buildx docker-compose-v2; fi
 fi
else
 command -v containerd >/dev/null && fail 'containerd موجود است؛ نصب خودکار Docker برای حفظ runtime متوقف شد.'
 command -v podman >/dev/null && fail 'Podman موجود است؛ نصب خودکار Docker متوقف شد.'
 ubuntu_packages ca-certificates docker.io docker-buildx docker-compose-v2
 systemctl enable --now docker
fi
# Check only ports owned by this installation; never stop another listener.
if [[ $mode == 1 ]]; then
 if [[ ! -f $store_dir/store.env ]]; then
  python3 - <<'PYPORT'
import socket
for port in (80,443):
 with socket.socket() as s:
  try:s.bind(('0.0.0.0',port))
  except OSError:raise SystemExit('پورت 80/443 اشغال است؛ نوع سرور را دارای سایت انتخاب کنید. هیچ سرویس قبلی متوقف نشد.')
PYPORT
 fi
else
 own_gateway=$(docker ps --filter "label=com.docker.compose.project=shop-$(printf %s "$domain" | sha256sum | cut -c1-12)" --filter label=com.docker.compose.service=caddy --format '{{.ID}}')
 if [[ -z $own_gateway ]]; then
  python3 - "$gateway_port" <<'PYPORT'
import socket,sys
with socket.socket() as s:
 try:s.bind(('127.0.0.1',int(sys.argv[1])))
 except OSError:raise SystemExit('پورت داخلی انتخاب‌شده قبلاً اشغال است؛ هیچ سرویسی متوقف نشد.')
PYPORT
 fi
fi
if [[ $mode == 2 && -f $store_dir/.store/shared ]]; then
 [[ $(sed -n 's/^GATEWAY_PORT=//p' "$store_dir/.env.db") == "$gateway_port" ]] || fail 'پورت ذخیره‌شده با نصب قبلی متفاوت است.'
fi
if [[ $firewall == yes ]]; then
 if ! command -v ufw >/dev/null && [[ $mode == 1 ]]; then apt-get install -y ufw; fi
 if command -v ufw >/dev/null; then
  if [[ $mode == 1 ]] || LC_ALL=C ufw status | grep -q '^Status: active'; then
   ufw allow "$ssh_port/tcp"; ufw allow 80/tcp; ufw allow 443/tcp
   [[ $mode != 1 ]] || ufw --force enable
  fi
 fi
fi
# Existing-host route: official new-store + configure-shared + source build + store.
# Infrastructure is dedicated to this shop; the existing proxy is reloaded gracefully.
proxy_setup(){
 local target candidate previous hash_id listen_v6_http='' listen_v6_https=''
 [[ -z $ipv6 ]] || { listen_v6_http='listen [::]:80;'; listen_v6_https='listen [::]:443 ssl;'; }
 hash_id=$(printf %s "$domain" | sha256sum | cut -c1-12)
 if [[ $proxy == nginx ]]; then
  target="/etc/nginx/conf.d/commerce-$hash_id.conf"
  if [[ ! -f $state/proxy-owner ]]; then
   [[ ! -e $target ]] || fail 'فایل پراکسی از قبل وجود دارد و متعلق به این اجرا نیست.'
   nginx -T 2>/dev/null | python3 -c 'import re,sys; d=sys.argv[1]; text=sys.stdin.read(); names=re.findall(r"server_name\s+([^;]+);",text); sys.exit(1 if any(d in s.split() for s in names) else 0)' "$domain" || fail 'دامنه از قبل در Nginx تعریف شده است؛ پیکربندی قبلی دست‌نخورده ماند.'
   touch "$state/proxy-owner"
  fi
  install -d -m 0755 "/var/lib/commerce-acme/$domain/.well-known/acme-challenge"
  candidate=$(mktemp "$state/nginx.XXXXXX")
  cat >"$candidate" <<EOF
# Managed by Commerce wizard: $domain
server {
 listen 80;
 $listen_v6_http
 server_name $domain;
 location ^~ /.well-known/acme-challenge/ { root /var/lib/commerce-acme/$domain; }
 location / { proxy_pass http://127.0.0.1:$gateway_port; proxy_set_header Host \$host; proxy_set_header X-Forwarded-Proto \$scheme; proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for; }
}
EOF
  apply_nginx "$candidate" "$target"
  if ! command -v certbot >/dev/null; then apt-get update; apt-get install -y certbot; fi
  certbot certonly --webroot -w "/var/lib/commerce-acme/$domain" --cert-name "$domain" -d "$domain" --email "$email" --agree-tos --non-interactive --keep-until-expiring --deploy-hook 'systemctl reload nginx'
  cat >"$candidate" <<EOF
# Managed by Commerce wizard: $domain
server {
 listen 80;
 $listen_v6_http
 server_name $domain;
 location ^~ /.well-known/acme-challenge/ { root /var/lib/commerce-acme/$domain; }
 location / { return 301 https://\$host\$request_uri; }
}
server {
 listen 443 ssl;
 $listen_v6_https
 server_name $domain;
 ssl_certificate /etc/letsencrypt/live/$domain/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 client_max_body_size 64m;
 location / {
  proxy_pass http://127.0.0.1:$gateway_port;
  proxy_http_version 1.1;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header Upgrade \$http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_read_timeout 120s;
 }
}
EOF
  apply_nginx "$candidate" "$target"
  systemctl enable --now certbot.timer
 else
  target="/etc/caddy/commerce-sites/$hash_id.caddy"
  install -d -m 0755 /etc/caddy/commerce-sites
  if [[ ! -f $state/caddy-main.before ]]; then
   [[ ! -e $target ]] || fail 'فایل پراکسی از قبل وجود دارد و متعلق به این اجرا نیست.'
   caddy adapt --config "$caddy_config" --adapter caddyfile 2>/dev/null | python3 -c 'import json,sys; d=sys.argv[1]; x=json.load(sys.stdin)
def walk(x):
 if isinstance(x,dict):
  if d in x.get("host",[]):raise SystemExit(1)
  for v in x.values():walk(v)
 elif isinstance(x,list):
  for v in x:walk(v)
walk(x)' "$domain" || fail 'دامنه از قبل در Caddy تعریف شده است.'
   cp -p "$caddy_config" "$state/caddy-main.before"
   sha256sum "$caddy_config" | cut -d' ' -f1 >"$state/caddy-main.sha"
  fi
  cp -p "$caddy_config" "$state/caddy-main.current"
  if [[ -f $target ]]; then cp -p "$target" "$state/caddy-site.current"; fi
  if [[ -f $target ]]; then [[ -f $state/proxy.sha && $(sha256sum "$target" | cut -d' ' -f1) == "$(cat "$state/proxy.sha")" ]] || fail 'فایل سایت Caddy ویرایش دستی دارد؛ بازنویسی نشد.'; fi
  printf '%s {\n tls %s\n reverse_proxy 127.0.0.1:%s\n}\n' "$domain" "$email" "$gateway_port" >"$target"
  chmod 0644 "$target"
  sha256sum "$target" | cut -d' ' -f1 >"$state/proxy.sha"
  if ! grep -Fxq 'import /etc/caddy/commerce-sites/*.caddy' "$caddy_config"; then
   [[ $(sha256sum "$caddy_config" | cut -d' ' -f1) == "$(cat "$state/caddy-main.sha")" ]] || fail 'Caddyfile اصلی تغییر هم‌زمان دارد؛ import خودکار انجام نشد.'
   printf '\nimport /etc/caddy/commerce-sites/*.caddy\n' >>"$caddy_config"
  fi
  if ! caddy validate --config "$caddy_config" --adapter caddyfile; then
   cp -p "$state/caddy-main.current" "$caddy_config"
   if [[ -f $state/caddy-site.current ]]; then cp -p "$state/caddy-site.current" "$target"; else rm -f -- "$target"; fi
   if [[ -f $target ]]; then sha256sum "$target" | cut -d' ' -f1 >"$state/proxy.sha"; fi
   fail 'پیکربندی Caddy معتبر نبود؛ فایل اصلی برگردانده شد و reload انجام نشد.'
  fi
  if ! systemctl reload caddy; then
   cp -p "$state/caddy-main.current" "$caddy_config"
   if [[ -f $state/caddy-site.current ]]; then cp -p "$state/caddy-site.current" "$target"; else rm -f -- "$target"; fi
   if [[ -f $target ]]; then sha256sum "$target" | cut -d' ' -f1 >"$state/proxy.sha"; fi
   fail 'reload پراکسی Caddy انجام نشد؛ پیکربندی فایل قبل از این تلاش برگردانده شد.'
  fi
 fi
}
apply_nginx(){
 local candidate=$1 target=$2 old="$state/nginx.previous"
 if [[ -f $target ]]; then
  [[ -f $state/proxy.sha && $(sha256sum "$target" | cut -d' ' -f1) == "$(cat "$state/proxy.sha")" ]] || fail 'فایل سایت Nginx ویرایش دستی دارد؛ بازنویسی نشد.'
  cp -p "$target" "$old"
 else : >"$old"; fi
 install -m 0644 "$candidate" "$target"
 if ! nginx -t || ! systemctl reload nginx; then
  if [[ -s $old ]]; then cp -p "$old" "$target"; else rm -f -- "$target"; fi
  fail 'اعمال پراکسی ناموفق بود؛ فایل قبلی برگردانده شد؛ هیچ سرویس قبلی متوقف نشد.'
 fi
 sha256sum "$target" | cut -d' ' -f1 >"$state/proxy.sha"
}
shared_compose(){
 docker compose --env-file "$store_dir/store.env" --env-file "$store_dir/.env.db" --env-file "$store_dir/store.lock.env" -f "$store_dir/compose.shared.yaml" "${extra_compose[@]}" "$@"
}
shared_install(){
 local hash_id work has_admin epoch theme_id password_file
 hash_id=$(printf %s "$domain" | sha256sum | cut -c1-12)
 if [[ ! -d $store_dir ]]; then
  bash "$state/core/new-store" "$store_dir" "$domain" "$email"
  mkdir -p "$store_dir/.store"; touch "$store_dir/.store/wizard-owned"
 fi
 [[ -f $store_dir/.store/wizard-owned ]] || fail 'نصب موجود متعلق به این فایل نیست؛ داده آن تغییر نکرد.'
 [[ $(sed -n 's/^SHOP_DOMAIN=//p' "$store_dir/store.env") == "$domain" ]] || fail 'هویت دامنه نصب متفاوت است.'
 [[ ! -f $store_dir/.store/setup-complete ]] || return 0
 if [[ ! -f $state/infra.env ]]; then
  printf 'POSTGRES_PASSWORD=%s\nREDIS_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" >"$state/infra.env"
 fi
 python3 - "$state/infra.json" "$hash_id" <<'PY'
import json,sys
path,k=sys.argv[1:]
x={'services':{
 'postgres':{'image':'postgres:18-alpine','restart':'unless-stopped','environment':{'POSTGRES_USER':'commerce','POSTGRES_DB':'commerce','POSTGRES_PASSWORD':'${POSTGRES_PASSWORD:?}'},'volumes':['database:/var/lib/postgresql'],'networks':{'default':{'aliases':['commerce-db-'+k]}},'healthcheck':{'test':['CMD-SHELL','pg_isready -U commerce -d commerce'],'interval':'5s','timeout':'5s','retries':30}},
 'redis':{'image':'redis:8.4-alpine','restart':'unless-stopped','environment':{'REDIS_PASSWORD':'${REDIS_PASSWORD:?}'},'command':['sh','-c','exec redis-server --appendonly yes --requirepass "$$REDIS_PASSWORD"'],'volumes':['redis:/data'],'networks':{'default':{'aliases':['commerce-redis-'+k]}},'healthcheck':{'test':['CMD-SHELL','REDISCLI_AUTH=$$REDIS_PASSWORD redis-cli ping | grep -qx PONG'],'interval':'5s','timeout':'5s','retries':30}}},
 'volumes':{'database':{},'redis':{}},'networks':{'default':{'name':'commerce-infra-'+k}}}
with open(path,'w') as f:json.dump(x,f)
PY
 docker compose -p "commerce-infra-$hash_id" --env-file "$state/infra.env" -f "$state/infra.json" up -d --wait --wait-timeout 180
 if [[ ! -f $store_dir/.store/shared ]]; then
  (cd "$store_dir"; python3 - "$state/infra.env" "$hash_id" "$gateway_port" <<'PY'
import builtins,getpass,runpy,sys
from pathlib import Path
v=dict(l.split('=',1) for l in Path(sys.argv[1]).read_text().splitlines());k=sys.argv[2];port=sys.argv[3]
secret=iter(['postgres://commerce:'+v['POSTGRES_PASSWORD']+'@commerce-db-'+k+':5432/commerce?sslmode=disable','redis://:'+v['REDIS_PASSWORD']+'@commerce-redis-'+k+':6379/0'])
answers=iter(['commerce-infra-'+k,port,'commerce'])
getpass.getpass=lambda prompt:next(secret)
builtins.input=lambda prompt:next(answers)
runpy.run_path('./configure-shared.py',run_name='__main__')
PY
  )
 fi
 if [[ ! -s $store_dir/store.lock.env ]]; then
  work=$(mktemp -d /tmp/commerce-source.XXXXXXXX)
  python3 "$state/core/scripts/git-source-build.py" checkout --state "$store_dir/.store/git-source.json" --work "$work" --core-repo "$core_repo" --core-ref "$core_sha" --frontend-repo "$front_repo" --frontend-ref "$front_sha"
  python3 "$state/core/scripts/git-source-build.py" build --work "$work" --store "$store_dir" --shop-url "https://$domain"
  rm -rf -- "$work"
 fi
 proxy_setup
 (cd "$store_dir"; ./store install)
 local extra_compose=()
 [[ ! -f $store_dir/compose.storefront.yaml ]] || extra_compose=(-f "$store_dir/compose.storefront.yaml")
 password_file="$store_dir/.store/initial-admin-password.txt"
 has_admin=$(docker compose -p "commerce-infra-$hash_id" --env-file "$state/infra.env" -f "$state/infra.json" exec -T postgres psql -X -qAt -U commerce -d commerce -c "SELECT EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='administrator')")
 if [[ $has_admin == f ]]; then
  [[ ! -s $password_file ]] || fail 'رمز مدیر موجود است ولی مدیر نیست؛ نیاز به بررسی بازیابی دارد.'
  shared_compose exec -T backend /app/bootstrap-admin --username owner-admin >"$password_file.pending"
  [[ -s $password_file.pending ]] || fail 'مدیر اولیه ایجاد نشد.'
  mv "$password_file.pending" "$password_file"
 fi
 [[ -s $password_file ]] || fail 'مدیر موجود است اما فایل رمز اولیه در دسترس نیست؛ رمز تغییر نکرد.'
 epoch=$(docker compose -p "commerce-infra-$hash_id" --env-file "$state/infra.env" -f "$state/infra.json" exec -T postgres psql -X -qAt -U commerce -d commerce -c 'SELECT epoch::text FROM storefront_state WHERE singleton')
 python3 "$state/core/scripts/finish-install.py" --api "https://$domain/api/v1" --shop "https://$domain" --username owner-admin --password-file "$password_file" --name "$shop_name" --theme external --expected-epoch "$epoch" --theme-output "$store_dir/.store/setup-theme"
 theme_id=$(cat "$store_dir/.store/setup-theme")
 python3 - "$store_dir/compose.storefront.yaml" "$theme_id" <<'PY'
import json,re,sys
if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',sys.argv[2]):raise SystemExit('Invalid theme identity')
with open(sys.argv[1],'w') as f:json.dump({'services':{'storefront':{'environment':{'STOREFRONT_THEME':sys.argv[2]}}}},f)
PY
 (cd "$store_dir"; ./store upgrade)
 touch "$store_dir/.store/setup-complete"
}

stage=installation
if [[ $mode == 1 ]]; then
 bash "$state/core/install" --from-git --install-docker --non-interactive --shop "$domain" --email "$email" --name "$shop_name" --dir "$store_dir" --core-repo "$core_repo" --core-ref "$core_sha" --frontend-repo "$front_repo" --frontend-ref "$front_sha"
else
 shared_install
fi
stage=verification
"$store_dir/store" check
curl --fail --silent --show-error --connect-timeout 8 --max-time 30 "https://$domain/admin-login" -o /dev/null
curl --fail --silent --show-error --connect-timeout 8 --max-time 30 "https://$domain/api/commerce/manifest" -o "$state/live-manifest.json"
python3 - "$state/frontend/theme/manifest.json" "$state/live-manifest.json" <<'PY'
import json,sys
expected=json.load(open(sys.argv[1]));live=json.load(open(sys.argv[2])).get('manifest',{})
if (live.get('id'),live.get('version'))!=(expected.get('id'),expected.get('version')):raise SystemExit('قالب دامنه با فرانت انتخاب‌شده یکی نیست؛ نصب موفق گزارش نمی‌شود.')
print('قالب دامنه با سورس انتخاب‌شده تطبیق دارد:',live['id'],live['version'])
PY
python3 - "$state/live-manifest.json" "$domain" <<'PYPAGES'
import json,sys,urllib.request,urllib.parse
source=json.load(open(sys.argv[1]));domain=sys.argv[2];registry=set(source.get('sections',[]))
for page in source.get('pages',[]):
 kind,key=page['kind'],page['key'];query=urllib.parse.urlencode({'kind':kind,'resource':key if kind=='page' else ''})
 with urllib.request.urlopen('https://'+domain+'/api/v1/storefront/templates/resolve?'+query,timeout=20) as r:payload=json.load(r)
 actual=payload.get('data',payload).get('document',{});expected=page['document']
 if (actual.get('theme'),actual.get('theme_version'))!=(expected.get('theme'),expected.get('theme_version')):raise SystemExit('قالب سند منتشرشده درست نیست: '+kind+'/'+key)
 if any(s.get('type') not in registry for s in actual.get('sections',[])):raise SystemExit('بخش منتشرشده خارج registry است: '+kind+'/'+key)
 # Content values may legitimately have been edited after a previous installation.
 shape=lambda d:[(s.get('id'),s.get('type')) for s in d.get('sections',[])]
 if shape(actual)!=shape(expected):raise SystemExit('چیدمان سند منتشرشده با تعریف این فرانت تطبیق ندارد: '+kind+'/'+key+'؛ هیچ محتوایی خودکار بازنویسی نشد.')
 print('سند منتشرشده تطبیق یافت:',kind,key)
PYPAGES
if [[ $backup_daily == yes ]]; then
 timer_id="commerce-backup-$(printf %s "$domain" | sha256sum | cut -c1-12)"
 printf '[Unit]\nDescription=Commerce database backup %s\n[Service]\nType=oneshot\nWorkingDirectory=%s\nExecStart=%s/store backup\nUMask=0077\n' "$domain" "$store_dir" "$store_dir" >"/etc/systemd/system/$timer_id.service"
 printf '[Unit]\nDescription=Daily Commerce database backup\n[Timer]\nOnCalendar=*-*-* 03:15:00\nRandomizedDelaySec=1800\nPersistent=true\n[Install]\nWantedBy=timers.target\n' >"/etc/systemd/system/$timer_id.timer"
 systemctl daemon-reload; systemctl enable --now "$timer_id.timer"
 "$store_dir/store" backup
fi
python3 - "$state/deployment-summary.json" "$domain" "$mode" "$core_sha" "$front_sha" "$store_dir" "$state/frontend/package.json" <<'PYREPORT'
import datetime,json,sys
path,domain,mode,core,frontend,directory,package=sys.argv[1:]
next_version=json.load(open(package))["dependencies"]["next"]
with open(path,'w') as f:json.dump({'checked_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'domain':domain,'mode':mode,'core_commit':core,'frontend_commit':frontend,'directory':directory,'next':next_version,'tls_verified':True,'visual_acceptance':False,'payment_tested':False},f,indent=2)
PYREPORT
printf '\nآماده‌سازی و بررسی فنی تمام شد.\nفروشگاه: https://%s\nپنل: https://%s/admin-login\nمدیر: owner-admin\nفایل خصوصی رمز: %s/.store/initial-admin-password.txt\nبررسی: sudo %s/store check\nپشتیبان کامل: sudo %s/store backup-full\n' "$domain" "$domain" "$store_dir" "$store_dir" "$store_dir"
info 'پشتیبان زمان‌بندی‌شده فقط دیتابیس و محلی است؛ رسانه و کلیدها به backup-full و نگهداری خارج سرور نیاز دارند. کلید پیامک/درگاه و ارسال باید از پنل تنظیم شوند. سلامت فنی، پذیرش طراحی یا آزمون پرداخت نیست.'
