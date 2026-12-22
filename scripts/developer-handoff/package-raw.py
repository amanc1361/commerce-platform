#!/usr/bin/env python3
"""Package editable Commerce admin/backend, an unstyled Next shell, and reviewed deploy tools."""
import argparse
import datetime
import hashlib
import json
import os
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKIP = {'.git', 'node_modules', '.next', '.next-validation', '.deploy', '.aws', '.ssh',
        '.codex', '.agents', '.store', 'backups', 'delivery', 'backend-admin', 'coverage',
        'playwright-report', 'test-results', '__pycache__', '.cache', '.turbo', 'uploads',
        'media-data', 'postgres-data', 'redis-data', 'dist', 'build'}
SECRETS = {'credentials.txt', 'secrets.json', 'id_rsa', 'id_ed25519', '.npmrc', '.netrc', '.pypirc'}


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def copy_source(source, target, inventory):
    if source.is_symlink():
        raise ValueError('Source symlink is unsupported: ' + str(source))
    if source.name in SKIP or source.name in SECRETS:
        return
    if source.name.startswith('.env') and source.name not in {'.env.example', '.env.sample', '.env.template'}:
        return
    if source.name.endswith(('.pem', '.key', '.p12', '.pfx', '.dump', '.sql.gz', '.sqlite', '.db', '.tsbuildinfo', '.log')):
        return
    if source.is_dir():
        target.mkdir(parents=True, exist_ok=True)
        for child in sorted(source.iterdir()):
            copy_source(child, target / child.name, inventory)
    elif source.is_file():
        target.parent.mkdir(parents=True, exist_ok=True)
        before = digest(source)
        shutil.copy2(source, target)
        if digest(target) != before or digest(source) != before:
            raise ValueError('Source changed during packaging: ' + str(source))
        inventory[str(source)] = before


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content)


def frontend(out):
    target = out / 'frontend'
    # Reuse pinned dependency metadata, never the existing storefront design.
    with zipfile.ZipFile(ROOT / 'delivery/project-handoff/frontend-kit.zip') as archive:
        original = json.loads(archive.read('package.json'))
        lock = json.loads(archive.read('package-lock.json'))
        write(target / 'tsconfig.json', archive.read('tsconfig.json').decode())
    dependencies = {key: lock['packages']['node_modules/' + key]['version']
                    for key in ('next', 'react', 'react-dom')}
    dependencies['server-only'] = '0.0.1'
    dev = {key: original['devDependencies'][key]
           for key in ('typescript', '@types/node', '@types/react', '@types/react-dom')}
    package = {'name': 'commerce-raw-frontend', 'version': '0.1.0', 'private': True,
               'scripts': {'dev': 'next dev', 'build': 'next build --webpack',
                           'start': 'next start', 'typecheck': 'tsc --noEmit'},
               'dependencies': dependencies, 'devDependencies': dev, 'engines': {'node': '>=24'}}
    lock['name'] = package['name']
    lock['packages'][''] = {key: package[key] for key in ('name', 'version', 'dependencies', 'devDependencies', 'engines')}
    lock['packages'] = {key: value for key, value in lock['packages'].items()
                        if not key.startswith('node_modules/@commerce/') and not key.startswith('vendor/')}
    write(target / 'package.json', json.dumps(package, indent=2) + '\n')
    write(target / 'package-lock.json', json.dumps(lock, indent=2) + '\n')
    # Normalize only lock metadata, offline, with scripts disabled. No install or app build.
    subprocess.run(['npm', 'install', '--package-lock-only', '--ignore-scripts', '--offline',
                    '--no-audit', '--no-fund', '--cache', '/tmp/commerce-raw-npm-cache'], cwd=target, check=True)
    write(target / 'app/layout.tsx', '''import type {ReactNode} from "react";
export default function RootLayout({children}:{children:ReactNode}) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
''')
    write(target / 'app/page.tsx', '''// Intentionally empty. The owner's template is the only future design source.
export default function Home() { return null; }
''')
    write(target / 'app/api/health/route.ts', 'export function GET(){return Response.json({status:"ok",frontend:"blank"});}\n')
    manifest = {'id': 'blank', 'version': '1.0.0', 'label': 'فرانت خام',
                'contract_version': 1, 'inherits': 'commerce:v1', 'sections': []}
    write(target / 'theme/manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    write(target / 'app/api/commerce/manifest/route.ts', '''import manifest from "@/theme/manifest.json";
// No editor-preview or commerce-page capabilities are claimed by this empty shell.
export function GET(){return Response.json({starter:true,features:[],manifest,pages:[],
  capabilities:{home:"/"},sections:[],themes:[manifest.id],versions:{[manifest.id]:manifest.version}},
  {headers:{"Cache-Control":"no-store"}});}
''')
    proxy = (ROOT / 'storefront-runtime/proxy.ts').read_text()
    proxy = proxy.replace("const api=(process.env.INTERNAL_API_URL||'http://backend:8080/api/v1').replace(/\\/$/,'');",
                          "if(!process.env.INTERNAL_API_URL) return new NextResponse('INTERNAL_API_URL is required',{status:503});\n  const api=process.env.INTERNAL_API_URL.replace(/\\/$/,'');")
    write(target / 'proxy.ts', proxy)
    write(target / 'lib/commerce.ts', '''// Server module. Connect future template adapters here without changing their markup.
import "server-only";
export async function commerce<T>(path:string):Promise<T>{
  const base=process.env.INTERNAL_API_URL;
  if(!base) throw new Error("INTERNAL_API_URL is required");
  if(!path.startsWith("/")||path.startsWith("//")||path.includes("\\\\")) throw new Error("Invalid API path");
  const response=await fetch(base.replace(/\\/$/,"")+path,{cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error(`Commerce API returned ${response.status}`);
  return (await response.json()).data as T;
}
''')
    write(target / 'next.config.ts', '''import type {NextConfig} from "next";
const config:NextConfig={output:"standalone",poweredByHeader:false,
  outputFileTracingRoot:process.cwd()};
export default config;
''')
    write(target / 'next-env.d.ts', '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n')
    write(target / '.nvmrc', '24\n')
    write(target / '.env.example', 'INTERNAL_API_URL=http://localhost:18880/api/v1\nPUBLIC_URL=http://localhost:3000\nADMIN_ORIGIN=http://localhost:18881\n')
    write(target / '.gitignore', 'node_modules/\n.next/\n.env*\n!.env.example\n*.tsbuildinfo\n')
    write(target / '.dockerignore', 'node_modules\n.next\n.git\n.env*\n*.tsbuildinfo\n')
    write(target / 'public/.gitkeep', '')
    dockerfile = (ROOT / 'scripts/standalone-storefront.Dockerfile').read_text()
    dockerfile = dockerfile.replace('FROM node:24-alpine AS build', 'ARG DOCKER_REGISTRY=docker.io\nFROM ${DOCKER_REGISTRY}/library/node:24-alpine AS build')
    dockerfile = dockerfile.replace('COPY --from=build /app/', 'COPY --from=build --chown=node:node /app/')
    dockerfile = dockerfile.replace('COPY vendor vendor\n', '').replace('FROM node:24-alpine AS runner', 'FROM ${DOCKER_REGISTRY}/library/node:24-alpine AS runner')
    write(target / 'Dockerfile', dockerfile)
    write(target / 'AGENTS.md', 'Read ../PROMPT.fa.md and ../START.fa.md. This frontend is intentionally blank. Never generate a design before the owner supplies a template. Preserve that template exactly.\n')
    write(target / 'README.fa.md', '''# فرانت خام

صفحهٔ اصلی عمداً خالی است: هیچ CSS، قالب، هدر، فوتر، بنر، فونت یا تصویر فروشگاهی ندارد.
برای توسعه از Node 24 و npm ci و npm run dev استفاده کنید. فقط اتصال API و health/manifest پایه وجود دارد.
کد SDK و قراردادها در ../core/packages است و پس از دریافت قالب می‌توان اتصال‌های لازم را اضافه کرد.
قابلیت خرید، حساب، اسلایدر و پیش‌نمایش ویرایشگر در این فرانت هنوز پیاده نشده است؛ قالب ورودی مبنای پیاده‌سازی بعدی است.
فایل .env.example راهنمای تنظیم لوکال است؛ آن را به .env.local کپی و مقادیر محیط خود را وارد کنید.
''')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--core-source', type=Path, default=Path('/home/amanc/app/banizhestore/core'))
    parser.add_argument('--output', type=Path, default=ROOT / 'delivery/commerce-raw-starter-2026-12-22')
    args = parser.parse_args()
    os.umask(0o077)
    source = args.core_source.resolve()
    out = args.output.resolve()
    zip_path = out.with_suffix('.zip')
    if out.exists() or zip_path.exists():
        raise SystemExit('Choose a fresh output directory; existing output is preserved.')
    for name in ['backend/Dockerfile', 'admin/Dockerfile', 'admin/package-lock.json', 'deploy/template/store']:
        if not (source / name).is_file():
            raise SystemExit('Missing full core source: ' + str(source / name))
    inventory = {}
    out.mkdir(parents=True, mode=0o700)
    for name in ['backend', 'admin', 'packages', 'contracts', 'deploy']:
        copy_source(source / name, out / 'core' / name, inventory)
    for name in ['install', 'new-store', 'sync-store', '.dockerignore', '.gitignore']:
        copy_source(source / name, out / 'core' / name, inventory)
    for name in ['git-source-build.py', 'finish-install.py']:
        copy_source(source / 'scripts' / name, out / 'core/scripts' / name, inventory)
    # Runtime image checks need the candidate command introduced with this controller.
    if 'check-candidate' not in (out / 'core/deploy/template/store').read_text():
        raise SystemExit('Core runtime is incompatible: check-candidate is missing.')
    copy_source(ROOT / 'scripts/deployment-kit', out / 'deployment', inventory)
    frontend(out)
    write(out / 'input/README.fa.md', 'قالب HTML یا پروژهٔ کامل فرانت را بعداً اینجا قرار بدهید. این بسته عمداً هیچ قالبی ندارد.\n')
    prompt = (ROOT / 'scripts/developer-handoff/PROMPT.fa.md').read_text()
    prompt = prompt.replace('## ۱. نتیجه‌ای که می‌خواهم', '''## وضعیت این بستهٔ خام

frontend/ عمداً بدون طراحی است. تا زمانی که قالب واقعی در input/ قرار نگرفته، هیچ ظاهر یا صفحهٔ نمونه‌ای تولید نکن. سورس کامل و قابل ویرایش ادمین و بک‌اند موجود در core/admin و core/backend است. خود ویرایشگر جدیدِ مطابق قالب، پس از دریافت قالب باید طبق این پرامپت تکمیل شود؛ وجود سورس به معنی انجام این کار نیست.

deployment/ نسخهٔ بررسی و اصلاح‌شدهٔ فایل‌های معرفی‌شدهٔ مالک است. مسیر اصلی انتشار deployment/deploy.sh، ساخت لوکال image و انتقال به سرور است؛ قالب اجباری یا دادهٔ بانیژه وارد نکن. تا درخواست صریح مالک build/انتقال/دیپلوی را اجرا نکن. بازسازی controller یا جایگزین‌کردن این مسیر بدون نیاز واقعی انجام نشود. پس از اتصال قالب، manifest، bootstrap، پیش‌نمایش و بررسی انتشار را با همان قالب و قرارداد واقعی هماهنگ کن.

## ۱. نتیجه‌ای که می‌خواهم''')
    write(out / 'PROMPT.fa.md', prompt)
    write(out / 'AGENTS.md', (ROOT / 'scripts/developer-handoff/ROOT-AGENTS.md').read_text())
    write(out / 'requirements.md', 'این پروژه در شروع هیچ طراحی فرانت ندارد. قالب را بعداً در input/ قرار می‌دهم. طراحی همان ورودی باید حفظ شود؛ ویرایش فروشگاه و اتصال backend/admin مطابق PROMPT.fa.md تکمیل شوند. هیچ دادهٔ واقعی یا نمونهٔ بانیژه منتقل نشود.\n')
    write(out / '.gitignore', '.deploy/\n.env*\n**/.env*\n!**/.env.example\n**/node_modules/\n**/.next/\n**/__pycache__/\n**/.store/\n**/backups/\n*.tsbuildinfo\n')
    write(out / 'START.fa.md', '''# شروع بستهٔ خام Commerce

- frontend/: پروژهٔ Next.js خام با صفحهٔ کاملاً خالی؛ هیچ CSS، تصویر، فونت یا طراحی فروشگاهی ندارد.
- core/admin/ و core/backend/: سورس کامل موجود، migrationها، وابستگی‌های قفل‌شده و Dockerfileها؛ نه صرفاً image یا API.
- core/packages/ و core/contracts/: SDK و قراردادهای قابل ویرایش. قالب‌های reference/classic و storefront-runtime قبلی در بسته نیستند.
- input/: محل قالبی که بعداً می‌دهید.
- PROMPT.fa.md: پرامپت کامل برای اتصال همان قالب و تکمیل ویرایشگر متناسب با آن.
- deployment/: فایل‌های دیپلوی معرفی‌شدهٔ مالک با اصلاحات و گزارش بررسی.

سورس موجود ادمین/بک‌اند بسته‌بندی شده است؛ ویرایشگر جدیدِ درخواست‌شده هنوز از روی قالب آینده ساخته نشده است. گردش‌های برنامه و دیپلوی این خروجی اجرا نشده‌اند؛ بسته را تأییدشدهٔ production تلقی نکنید.

برای فرانت خام: در frontend با Node 24 فرمان npm ci، سپس npm run dev را اجرا کنید. صفحهٔ localhost:3000 عمداً سفید است؛ /api/health وضعیت پایه را می‌دهد. برای توسعه ادمین و بک‌اند از Dockerfileهای همان پوشه‌ها استفاده کنید؛ هیچ دیتابیس یا رمز قبلی همراه بسته نیست.

برای انتشار بعد از بررسی و اجازهٔ خودتان:

```bash
bash deployment/deploy.sh
bash deployment/deploy.sh --target YOUR_DOMAIN --status
```

این مسیر imageها را روی دستگاه شما می‌سازد و انتقال می‌دهد؛ روی سرور source build انجام نمی‌دهد. Ubuntu 24.04+ AMD64 و پراکسی میزبان Nginx یا Caddy پشتیبانی می‌شود. نصب/به‌روزرسانی با تأیید DEPLOY انجام می‌شود. دامنه، SSH و ایمیل SSL را در اجرای اول می‌پرسد. فایل خصوصی مقصد در .deploy/ ذخیره می‌شود؛ آن را منتشر نکنید. اسکریپت روی نصب ناشناخته یا پورت اشغال‌شده توسط پراکسی ناشناخته متوقف می‌شود.

در حالت خام، فقط فرانت خالی و پنل/API در دسترس خواهند بود؛ گردش خرید و پیش‌نمایش قالب وجود ندارد. پس از اتصال قالب باید پذیرش واقعی همان قالب انجام شود. image rollback داده و schema را به عقب برنمی‌گرداند.

روش جایگزین انتقال سورس با deployment/upload-local.sh برای فرانت تکمیل‌شدهٔ سازگار موجود است؛ روی سرور build می‌کند و مسیر نصب آن با روش image متفاوت است. این دو نصب را برای یک دامنه با هم مخلوط نکنید. روش سورس برای پروژهٔ خام فعلی پذیرش نشده و بعد از اتصال قالب باید بررسی شود.

PACKAGE-INFO.json منشأ سورس و محدودیت‌ها و SHA256SUMS اثرانگشت تک‌تک فایل‌ها را ثبت می‌کنند. هیچ build، تست برنامه، نصب سرور، انتشار image یا دیپلوی در تهیهٔ این بسته اجرا نشده است.
''')
    info = {'format': 1, 'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'core_source': str(source), 'core_source_kind': 'current filesystem snapshot, not a released commit',
            'frontend': 'blank shell; no template, CSS, images, fonts or storefront UI',
            'existing_admin_backend_source_included': True, 'new_template_editor_implemented': False,
            'runtime_verified': False, 'deployment_executed': False,
            'dependency_metadata': 'pinned from existing kit lock; normalized offline without lifecycle scripts',
            'source_sha256': inventory}
    write(out / 'PACKAGE-INFO.json', json.dumps(info, ensure_ascii=False, indent=2) + '\n')
    files = sorted(path for path in out.rglob('*') if path.is_file())
    write(out / 'SHA256SUMS', ''.join(digest(path) + '  ' + path.relative_to(out).as_posix() + '\n' for path in files))
    with zipfile.ZipFile(zip_path, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(out.rglob('*')):
            if path.is_file():
                archive.write(path, 'commerce-raw-starter/' + path.relative_to(out).as_posix())
    zip_path.chmod(0o600)
    with zipfile.ZipFile(zip_path) as archive:
        if archive.testzip():
            raise RuntimeError('ZIP CRC verification failed.')
        for line in (out / 'SHA256SUMS').read_text().splitlines():
            expected, name = line.split('  ', 1)
            if hashlib.sha256(archive.read('commerce-raw-starter/' + name)).hexdigest() != expected:
                raise RuntimeError('ZIP checksum verification failed: ' + name)
    print(json.dumps({'archive': str(zip_path), 'bytes': zip_path.stat().st_size,
                      'sha256': digest(zip_path), 'files': len(files), 'crc_and_checksums': 'passed'}))


if __name__ == '__main__':
    main()
