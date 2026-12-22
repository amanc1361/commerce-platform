#!/usr/bin/env bash
set -Eeuo pipefail
fail(){ printf "%s\n" "$*" >&2; exit 1; }
# Serialize edits to shared proxy configuration across all shops.
[[ ${EUID} == 0 ]] || fail 'Run proxy setup through sudo.'
[[ ${domain:-} =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])?$ ]] || fail 'Invalid domain.'
[[ ${proxy:-} == nginx || ${proxy:-} == caddy ]] || fail 'Invalid proxy.'
[[ ${gateway_port:-} =~ ^[0-9]+$ && $gateway_port -ge 1024 && $gateway_port -le 65535 ]] || fail 'Invalid gateway port.'
[[ ${email:-} =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || fail 'Invalid TLS email.'
[[ ${state:-} == /* && -d $state && ! -L $state ]] || fail 'Invalid state directory.'
exec 8>/run/lock/commerce-host-proxy.lock
flock -w 120 8 || fail 'Another shop is updating the host proxy.'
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
  # Keep a working HTTPS site while renewing an existing certificate.
  if [[ ! -s /etc/letsencrypt/live/$domain/fullchain.pem || ! -s $target ]]; then
   apply_nginx "$candidate" "$target"
  fi
  if ! command -v certbot >/dev/null; then bash "$(dirname -- "${BASH_SOURCE[0]}")/ubuntu-packages.sh" certbot; fi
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
  rm -f -- "$state/caddy-site.current"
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
  nginx -t && systemctl reload nginx || true
  fail 'اعمال پراکسی ناموفق بود؛ فایل قبلی برگردانده شد؛ هیچ سرویس قبلی متوقف نشد.'
 fi
 sha256sum "$target" | cut -d' ' -f1 >"$state/proxy.sha"
}

proxy_setup
