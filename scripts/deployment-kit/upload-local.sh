#!/usr/bin/env bash
# Run on YOUR computer; packages current source files, then uploads over SSH.
set -Eeuo pipefail
umask 077
base=$(cd -- "$(dirname -- "$0")" && pwd)
fail(){ printf '\nخطا: %s\n' "$*" >&2; exit 1; }
ask(){ local key=$1 label=$2 value default=${3:-}; read -r -p "$label${default:+ [$default]}: " value; printf -v "$key" '%s' "${value:-$default}"; }
for tool in python3 git ssh scp; do command -v "$tool" >/dev/null || fail "$tool لازم است"; done
[[ -f $base/deploy-server.sh && -f $base/package-local.py && -f $base/ubuntu-packages.sh ]] || fail 'سه فایل بسته را کنار هم قرار دهید.'
ask core 'مسیر سورس کامل هسته Commerce (install، backend، admin)'
ask frontend 'مسیر سورس فرانت (Dockerfile و package.json در ریشه)'
ask host 'نام میزبان یا IP سرور SSH'
ask user 'کاربر SSH' root
ask port 'پورت SSH' 22
[[ $host =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && $user =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ && $port =~ ^[0-9]{1,5}$ && $port -ge 1 && $port -le 65535 ]] || fail 'مشخصات SSH معتبر نیست.'
work=$(mktemp -d "${TMPDIR:-/tmp}/commerce-upload.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
printf '\nفایل‌های فعلی، شامل تغییرات ذخیره‌شده و commitنشده، بسته‌بندی می‌شوند. داده runtime و env خصوصی کنار گذاشته می‌شوند.\n'
python3 "$base/package-local.py" "$core" "$frontend" "$work/sources.tar"
ask yes 'برای انتقال همین سورس به سرور، UPLOAD بنویسید'
[[ $yes == UPLOAD ]] || fail 'انتقال لغو شد؛ چیزی به سرور ارسال نشد.'
# StrictHostKeyChecking=ask keeps first-use key verification interactive.
remote=$(ssh -p "$port" -o StrictHostKeyChecking=ask "$user@$host" 'umask 077; mktemp -d /tmp/commerce-upload.XXXXXXXX')
[[ $remote =~ ^/tmp/commerce-upload\.[A-Za-z0-9]+$ ]] || fail 'مسیر دریافتی سرور معتبر نیست.'
scp -P "$port" "$work/sources.tar" "$base/deploy-server.sh" "$base/ubuntu-packages.sh" "$user@$host:$remote/"
printf '\nانتقال کامل شد. اکنون در ترمینال SSH خود این فرمان را اجرا کنید:\n\nsudo bash %s/deploy-server.sh --local-bundle %s/sources.tar\n\n' "$remote" "$remote"
printf 'این فایل روی سرور نصب را خودکار شروع نکرد؛ فرمان بالا نوع سرور و دامنه/SSL را از شما می‌پرسد.\n'
