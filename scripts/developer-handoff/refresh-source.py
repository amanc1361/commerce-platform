#!/usr/bin/env python3
"""Refresh the prepared handoff with local frontend/SDK source; never build or install."""
import base64
from datetime import datetime, timezone
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'delivery/project-handoff'
SOURCE = Path(__file__).resolve().parent
DESIGN = ROOT / 'scripts/designer-kit'
STAMP = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')


def sha(path):
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(chunk)
    return result.hexdigest()


def regular(path):
    if path.is_symlink() or not path.is_file():
        raise SystemExit('Expected a regular source/artifact file: ' + path.name)
    return path


def name_ok(name):
    path = PurePosixPath(name)
    if path.is_absolute() or '..' in path.parts or '\\' in name:
        raise SystemExit('Unsafe archive entry')
    if any(part in ('node_modules', '.git', '.next', '.commerce') for part in path.parts):
        raise SystemExit('Generated/private directory found in frontend archive')
    if any(part.startswith('.env') and part != '.env.example' for part in path.parts):
        raise SystemExit('Private environment found in frontend archive')


def sdk_archive(directory):
    files = sorted(path for path in directory.iterdir() if path.is_file() and
                   path.suffix in ('.ts', '.tsx', '.mjs', '.json', '.css') and
                   '.test.' not in path.name)
    result = io.BytesIO()
    with gzip.GzipFile(fileobj=result, mode='wb', mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode='w') as archive:
            for path in files:
                regular(path)
                raw = path.read_bytes()
                info = tarfile.TarInfo('package/' + path.name)
                info.size, info.mode, info.mtime = len(raw), stat.S_IMODE(path.stat().st_mode), 0
                archive.addfile(info, io.BytesIO(raw))
    return result.getvalue(), {path.name: sha(path) for path in files}


def main():
    os.umask(0o077)
    kit = regular(OUT / 'frontend-kit.zip')
    original_digest = sha(kit)
    entries = {}
    with zipfile.ZipFile(kit) as source:
        for entry in source.infolist():
            name_ok(entry.filename)
            if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                raise SystemExit('Symlink found in frontend archive')
            if not entry.is_dir():
                entries[entry.filename] = source.read(entry)
    package = json.loads(entries['package.json'])
    lock = json.loads(entries['package-lock.json'])
    sdk_info = {}
    for folder in ('packages/storefront-contract', 'packages/next-storefront', 'themes/reference'):
        metadata = json.loads(regular(ROOT / folder / 'package.json').read_text())
        name = metadata['name']
        raw, fingerprints = sdk_archive(ROOT / folder)
        digest = hashlib.sha256(raw).hexdigest()
        artifact = 'vendor/' + name.replace('@', '').replace('/', '-') + '-' + digest[:16] + '.tgz'
        old = package['dependencies'][name].removeprefix('file:')
        entries.pop(old, None)
        entries[artifact] = raw
        package['dependencies'][name] = 'file:' + artifact
        lock['packages']['']['dependencies'][name] = 'file:' + artifact
        saved = lock['packages']['node_modules/' + name]
        saved['resolved'] = 'file:' + artifact
        saved['integrity'] = 'sha512-' + base64.b64encode(hashlib.sha512(raw).digest()).decode()
        # External runtime versions are deliberately unchanged.
        saved['version'] = metadata['version']
        sdk_info[name] = {'version': metadata['version'], 'artifact': artifact,
                          'sha256': digest, 'source_files': fingerprints}
    # Overlay the executable frontend source, preserving identity, design seed,
    # vendored assets and the design-mode data resolver already in this kit.
    runtime = ROOT / 'storefront-runtime'
    for directory in ('app', 'components'):
        for path in sorted((runtime / directory).rglob('*')):
            if path.is_file() and path.suffix in ('.ts', '.tsx', '.css'):
                regular(path)
                entries[path.relative_to(runtime).as_posix()] = path.read_bytes()
    for name in ('format.ts', 'shared-regions.ts'):
        entries['lib/' + name] = regular(runtime / 'lib' / name).read_bytes()
    layout = entries['app/layout.tsx'].decode().replace('import "@commerce/theme-classic/theme.css";', 'import "@/theme/theme.css";')
    entries['app/layout.tsx'] = layout.encode()
    renderer = entries['components/page-renderer.tsx'].decode()
    renderer = renderer.replace('import { CommerceSections }', 'import { StudioInspector } from "./studio-inspector";\nimport { CommerceSections }')
    renderer = renderer.replace(' const document=template.document', ' const studio=process.env.NODE_ENV==="development"&&process.env.COMMERCE_STUDIO_ORIGIN;\n const document=template.document')
    renderer = renderer.replace('preview={preview}/>', 'preview={preview||!!studio}/>{studio&&<StudioInspector origin={studio} resource={template.id}/>}')
    entries['components/page-renderer.tsx'] = renderer.encode()
    entries['components/studio-inspector.tsx'] = regular(ROOT / 'scripts/standalone-studio-inspector.tsx').read_bytes()
    entries['theme/product-sections.tsx'] = regular(ROOT / 'scripts/standalone-product-sections.tsx').read_bytes()
    entries.setdefault('theme/content-trees.json', b'{}\n')
    entries.setdefault('theme/shared-regions.json', b'[]\n')
    entries.setdefault('theme/page-routes.json', b'{}\n')
    entries['lib/page-routes.ts'] = regular(ROOT / 'scripts/standalone-page-routes.ts').read_bytes()
    entries['theme/content-trees.ts'] = b'''import trees from "./content-trees.json";
import type {CompiledContentTree} from "@commerce/next-storefront/content-tree";
export const contentOnlySections=Object.values(trees as unknown as Record<string,CompiledContentTree>).flatMap(tree=>tree.sections.slice(1).map(section=>section.type));
'''
    entries['lib/shared-regions.ts'] = b'''import regions from "@/theme/shared-regions.json";
import {defineSharedRegions} from "@commerce/next-storefront/shared-regions";
export const sharedRegions=defineSharedRegions(regions);
'''
    registry = entries['theme/index.tsx'].decode()
    if 'import {contentOnlySections}' not in registry:
        registry = 'import {contentOnlySections} from "./content-trees";\n' + registry
    if '...reference,contentOnlySections,' not in registry:
        registry = registry.replace('...reference,id:', '...reference,contentOnlySections,id:')
    entries['theme/index.tsx'] = registry.encode()
    for path in sorted(DESIGN.iterdir()):
        if path.is_file() and (('scripts/' + path.name) in entries or path.name in
                              ('project-inventory.mjs', 'structure.mjs', 'register-content.mjs')):
            entries['scripts/' + path.name] = regular(path).read_bytes()
    entries['scripts/check-connection.mjs'] = regular(ROOT / 'scripts/check-connection.mjs').read_bytes()
    for name in ('CONTENT-MANAGEMENT.fa.md', 'AI-TEMPLATE-INTEGRATION.fa.md',
                 'HTML-TO-COMMERCE.fa.md', 'CONTINUE-PROJECT-PROMPT.fa.md'):
        entries[name] = regular(DESIGN / name).read_bytes()
    pointer = '''# ادامه همین تحویل
../PROMPT.fa.md مرجع واحد روند کار است؛ ../requirements.md را هم بخوان.
ورودی HTML/CSS/JS یا پروژه کامل Next.js است. ظاهر قالب را دقیق حفظ کن؛
فقط صفحهٔ اصلی و هدر/منو/فوتر و اسلایدرهای آن را متصل کن. ویرایشگر فروشگاه
و API/بک‌اند لازم را طبق پرامپت والد بازسازی کن؛ منع قدیمی تغییر ادمین معتبر نیست.
AI-TEMPLATE-INTEGRATION.fa.md مرجع فنی ابزارهای inventory/structure/register است.
این کیت سورس است؛ تست/build/خرید آزمایشی/push/deploy بدون دستور مالک مجاز نیست.
'''.encode()
    for name in ('AI-DESIGNER-PROMPT.fa.md', 'NEW-PROJECT-PROMPT.fa.md'):
        entries[name] = pointer
    entries['AGENTS.md'] = b'Read ../PROMPT.fa.md and ../requirements.md first. No phase brief is required.\n\n' + regular(DESIGN / 'AGENTS.md').read_bytes()
    readme = entries['README.md']
    while readme.startswith(pointer + b'\n'):
        readme = readme[len(pointer) + 1:]
    entries['README.md'] = pointer + b'\n' + readme
    package['scripts'].update({
        'commerce:inventory': 'node scripts/project-inventory.mjs',
        'commerce:structure': 'node scripts/structure.mjs',
        'commerce:register': 'node scripts/register-content.mjs',
    })
    for name, value in (('package.json', package), ('package-lock.json', lock)):
        entries[name] = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()
    info = {'format': 'commerce-source-overlay-v1', 'created_at': STAMP,
            'previous_frontend_kit_sha256': original_digest, 'sdk': sdk_info,
            'next_locked': lock['packages']['node_modules/next']['version'],
            'runtime_verified': False,
            'operations': ['archive existing source', 'update local SDK lock integrity', 'package handoff'],
            'not_run': ['install', 'tests', 'typecheck', 'build', 'browser', 'API mutations', 'image build', 'push', 'deploy']}
    entries['KIT-SOURCE-INFO.json'] = (json.dumps(info, indent=2) + '\n').encode()
    temporary = OUT / 'frontend-kit.pending.zip'
    with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name, raw in sorted(entries.items()):
            name_ok(name)
            archive.writestr(name, raw)
    os.link(kit, OUT.parent / ('frontend-kit-pre-completion-' + STAMP + '.zip'))
    os.replace(temporary, kit)
    for name in ('PROMPT.fa.md', 'START.fa.md'):
        (OUT / name).write_bytes(regular(SOURCE / name).read_bytes())
    (OUT / 'AGENTS.md').write_bytes(regular(SOURCE / 'ROOT-AGENTS.md').read_bytes())
    (OUT / 'input/README.fa.md').write_bytes(regular(SOURCE / 'INPUT-README.fa.md').read_bytes())
    for name in ('AI-TEMPLATE-INTEGRATION.fa.md', 'CONTENT-MANAGEMENT.fa.md'):
        (OUT / 'guides' / name).write_bytes(regular(DESIGN / name).read_bytes())
    (OUT / 'guides/INTEGRATION-UPDATE-STATUS.fa.md').write_bytes(regular(ROOT / 'docs/ai-template-integration-progress.fa.md').read_bytes())
    metadata = json.loads(regular(OUT / 'PACKAGE-INFO.json').read_text())
    metadata['frontend']['source_overlay'] = info
    metadata['frontend']['sdk'] = package['dependencies']['@commerce/next-storefront']
    metadata['frontend']['next_range'] = package['dependencies']['next']
    metadata['frontend']['next_locked'] = lock['packages']['node_modules/next']['version']
    metadata['frontend']['kit_sha256'] = sha(kit)
    metadata['frontend']['changes'] = 'Local frontend/SDK source refreshed; external dependency versions and devbox image bytes preserved. No application build or verification.'
    metadata['source_overlay_at'] = STAMP
    metadata['runtime_compatibility_verified'] = False
    (OUT / 'PACKAGE-INFO.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
    archive_path = OUT.with_suffix('.zip')
    pending = OUT.with_name(OUT.name + '.pending.zip')
    with zipfile.ZipFile(pending, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(OUT.rglob('*')):
            if path.is_symlink():
                raise SystemExit('Symlink in handoff directory')
            if path.is_file():
                compression = zipfile.ZIP_STORED if path.suffix in ('.gz', '.zip') else zipfile.ZIP_DEFLATED
                archive.write(path, 'project-handoff/' + path.relative_to(OUT).as_posix(), compress_type=compression)
    if archive_path.exists():
        regular(archive_path)
        os.link(archive_path, OUT.parent / ('project-handoff-pre-completion-' + STAMP + '.zip'))
    os.replace(pending, archive_path)
    print(json.dumps({'frontend_kit': str(kit), 'handoff': str(archive_path),
                      'frontend_kit_sha256': sha(kit), 'handoff_sha256': sha(archive_path),
                      'app_commands_run': False}, indent=2))


if __name__ == '__main__':
    main()
