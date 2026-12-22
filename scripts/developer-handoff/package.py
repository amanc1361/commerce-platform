#!/usr/bin/env python3
"""Assemble existing artifacts and handoff documents; never run application tools."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def safe_name(name):
    path = PurePosixPath(name)
    if path.is_absolute() or '..' in path.parts or '\\' in name:
        raise SystemExit('Unsafe archive entry')
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'delivery/project-handoff')
    args = parser.parse_args()
    os.umask(0o077)
    out = args.output.absolute()
    archive_path = out.with_suffix('.zip')
    if out.exists() or archive_path.exists():
        raise SystemExit('Output already exists; choose a fresh --output directory.')
    current_kit = ROOT / 'delivery/project-handoff/frontend-kit.zip'
    kit = current_kit if current_kit.is_file() else ROOT / 'delivery/commerce-designer-kit-v26.zip'
    devbox = ROOT / 'delivery/local-latest.zip'
    for path in (kit, devbox):
        if not path.is_file():
            raise SystemExit('Missing prepared artifact: ' + path.name)
    out.mkdir(parents=True, mode=0o700)
    for name in ('input', 'guides', 'backend-admin'):
        (out / name).mkdir(mode=0o700)
    for name in ('START.fa.md', 'PROMPT.fa.md', 'requirements.md'):
        shutil.copyfile(SOURCE / name, out / name)
    shutil.copyfile(SOURCE / 'ROOT-AGENTS.md', out / 'AGENTS.md')
    shutil.copyfile(SOURCE / 'INPUT-README.fa.md', out / 'input/README.fa.md')
    pointer = '''# ادامهٔ همین پروژه

برای این تحویل، متن کامل PROMPT.fa.md در پوشهٔ والدِ frontend تنها پرامپت اصلی است.
آن فایل و requirements.md والد را بخوان؛ فرم مرحله یا PROJECT-BRIEF لازم نیست.
از همین فرانت و SDK ادامه بده، قالب input را بخوان و با API و پنل موجود وصل کن.
ویرایشگر فروشگاه و API/بک‌اند لازم را طبق پرامپت بازسازی کن و ظاهر قالب را حفظ کن. تست/build یا دیپلوی بدون درخواست بعدی مالک انجام نده.
'''
    with zipfile.ZipFile(kit) as original, zipfile.ZipFile(out / 'frontend-kit.zip', 'w', compression=zipfile.ZIP_DEFLATED) as updated:
        package = json.loads(original.read('package.json'))
        lock = json.loads(original.read('package-lock.json'))
        source_overlay = json.loads(original.read('KIT-SOURCE-INFO.json')) if 'KIT-SOURCE-INFO.json' in original.namelist() else None
        for entry in original.infolist():
            safe_name(entry.filename)
            if entry.is_dir():
                continue
            data = original.read(entry)
            if entry.filename == 'AI-DESIGNER-PROMPT.fa.md':
                data = pointer.encode()
            elif entry.filename in ('START-HERE.fa.md', 'README.md'):
                data = pointer.encode() + b'\n' + data
            elif entry.filename == 'START-HERE.html':
                text = data.decode()
                notice = '<section><h2>تحویل قالب HTML روی همین کیت</h2><p>مرجع این تحویل فایل PROMPT.fa.md در پوشهٔ والد فرانت است؛ requirements.md والد را هم بخوان. فرم مرحله‌ای لازم نیست. API لوکال روی 18880 و ادمین روی 18881 است. دستورهای قدیمی این صفحه مجوز تست، build یا انتشار نیستند.</p></section>'
                import re
                opening = re.search(r'<main\b[^>]*>', text, re.I)
                if opening:
                    text = text[:opening.end()] + notice + text[opening.end():]
                else:
                    text = text.replace('</body>', notice + '</body>', 1)
                data = text.encode()
            elif entry.filename == 'AGENTS.md':
                text = data.decode().replace('Test both a draft save and a second preview.', 'When the owner authorizes local acceptance, verify a draft save and a second preview.')
                data = ('Read ../PROMPT.fa.md and ../requirements.md for the handoff workflow. No phase brief is required. Preserve the template exactly. Rebuild the store editor and necessary admin/backend integration per the parent prompt; obsolete contrary guide instructions do not apply.\n\n' + text).encode()
            updated.writestr(entry, data)
        updated.writestr('NEW-PROJECT-PROMPT.fa.md', pointer)
        updated.writestr('CONTENT-MANAGEMENT.fa.md', (ROOT / 'scripts/designer-kit/CONTENT-MANAGEMENT.fa.md').read_bytes())
    with zipfile.ZipFile(devbox) as original:
        for entry in original.infolist():
            path = safe_name(entry.filename)
            if path.parts[0] != 'local-latest' or entry.is_dir():
                continue
            if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                raise SystemExit('Symlink found in devbox archive')
            relative = Path(*path.parts[1:])
            target = out / 'backend-admin' / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with original.open(entry) as source, target.open('xb') as destination:
                shutil.copyfileobj(source, destination, length=1024 * 1024)
    environment = {}
    for line in (out / 'backend-admin/.env').read_text().splitlines():
        key, separator, value = line.partition('=')
        if separator and key.strip() in ('BACKEND_IMAGE', 'ADMIN_IMAGE'):
            environment[key.strip()] = value.strip().strip('"\'')
    manifest = json.loads((out / 'backend-admin/manifest.json').read_text())
    with tarfile.open(out / 'backend-admin/images.tar.gz', 'r|gz') as images:
        saved = None
        for member in images:
            if member.name in ('manifest.json', './manifest.json'):
                saved = json.load(images.extractfile(member))
                break
    if saved is None:
        raise SystemExit('Docker archive does not contain its image manifest')
    tags = {tag for image in saved for tag in image.get('RepoTags', [])}
    required = set(manifest['images']) | set(environment.values())
    if not environment or not required.issubset(tags):
        raise SystemExit('Devbox metadata references images absent from the archive')
    shutil.copyfile(ROOT / 'scripts/designer-kit/CONTENT-MANAGEMENT.fa.md', out / 'guides/CONTENT-MANAGEMENT.fa.md')
    shutil.copyfile(ROOT / 'scripts/designer-kit/AI-TEMPLATE-INTEGRATION.fa.md', out / 'guides/AI-TEMPLATE-INTEGRATION.fa.md')
    for name in ('install-from-github.md', 'shared-server.md', 'full-backup.fa.md', 'theme-package.md'):
        shutil.copyfile(ROOT / 'docs' / name, out / 'guides' / name)
    info = {
        'format': 'commerce-developer-handoff-v1',
        'assembled_at': datetime.now(timezone.utc).isoformat(),
        'sources': {kit.name: digest(kit), devbox.name: digest(devbox)},
        'frontend': {
            'base_artifact': kit.name,
            'next_range': package['dependencies']['next'],
            'next_locked': lock['packages']['node_modules/next']['version'],
            'sdk': package['dependencies']['@commerce/next-storefront'],
            'source_overlay': source_overlay,
            'changes': 'Documentation entrypoints only; application, lockfile and vendor bytes preserved.'
        },
        'backend_admin': {
            'base_artifact': devbox.name,
            'source_revision': manifest.get('source_revision'),
            'working_tree_has_changes': manifest.get('working_tree_has_changes'),
            'platform': manifest.get('platform'),
            'images': manifest.get('images'),
            'image_ids': manifest.get('image_ids'),
            'image_references_found_in_docker_archive': True,
            'changes': 'Archived bundle copied intact, including its original checksums; live local-latest folder not used.'
        },
        'template_supplied': False,
        'template_location': 'input/',
        'contains_local_dev_credentials': True,
        'not_run': ['dependency installation', 'Docker load/start', 'application tests', 'typecheck', 'build', 'image build', 'push', 'deployment'],
        'runtime_compatibility_verified': False,
        'notes': [
            'This is packaging of existing artifacts, not a new runtime release.',
            'Static image tag presence does not verify CMS or checkout behavior.',
            'Published core revision alone does not reproduce an image built from a dirty working tree.',
            'Read PROMPT.fa.md as the single workflow prompt; no phase brief is required.'
        ]
    }
    (out / 'PACKAGE-INFO.json').write_text(json.dumps(info, indent=2, ensure_ascii=False) + '\n')
    files = sorted(path for path in out.rglob('*') if path.is_file())
    (out / 'SHA256SUMS').write_text(''.join(digest(path) + '  ' + path.relative_to(out).as_posix() + '\n' for path in files))
    with zipfile.ZipFile(archive_path, 'w', compression=zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
        for path in sorted(out.rglob('*')):
            if path.is_file():
                compression = zipfile.ZIP_STORED if path.name in ('images.tar.gz', 'frontend-kit.zip') else zipfile.ZIP_DEFLATED
                archive.write(path, 'project-handoff/' + path.relative_to(out).as_posix(), compress_type=compression)
    archive_path.chmod(0o600)
    print('Handoff directory: ' + str(out))
    print('Handoff archive: ' + str(archive_path))
    print('Only existing artifacts and documentation were packaged. No application tools ran.')


if __name__ == '__main__':
    main()
