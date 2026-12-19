#!/usr/bin/env python3
"""Copy the local SDK into an existing generated theme. Never install or build."""
import hashlib
import json
import re
from pathlib import Path
import shutil
import sys
from datetime import datetime, timezone


def fail(message):
    raise SystemExit(message)


if len(sys.argv) != 2:
    fail("Usage: python3 scripts/update-theme-sdk.py /absolute/path/to/independent-theme")
repository = Path(__file__).resolve().parent.parent
target = Path(sys.argv[1]).absolute()
if target.is_symlink() or target.resolve() != target or not target.is_dir():
    fail("Use the real, existing project directory; symlink paths are not supported.")
if target == repository or repository in target.parents or target in repository.parents:
    fail("Choose the separate theme repository, outside the platform checkout.")


def local(relative):
    file = target / relative
    for parent in (file, *file.parents):
        if parent == target:
            break
        if parent.is_symlink():
            fail("Symlink path is not supported: " + relative)
    return file


package_file = local("package.json")
route_file = local("app/api/commerce/manifest/route.ts")
if not package_file.is_file() or not route_file.is_file():
    fail("Expected a generated theme with package.json and app/api/commerce/manifest/route.ts.")
package = json.loads(package_file.read_text())
dependencies = package.get("dependencies", {})
for name in ("next-storefront", "storefront-contract"):
    if "@commerce/" + name not in dependencies:
        fail("Missing SDK dependency: " + name)

route = route_file.read_text()
import_line = 'import {storefrontRuntimeFeatures} from "@commerce/next-storefront/server";'
feature = "features:storefrontRuntimeFeatures,"
if feature not in route:
    if "features:" in route or route.count("return Response.json({") != 1:
        fail("Custom manifest route: adapt features to storefrontRuntimeFeatures manually before updating. No files changed.")
    route = route.replace("return Response.json({", "return Response.json({" + feature, 1)
sdk_imports = re.findall(r'''import\s*\{([^}]*)\}\s*from\s*["']@commerce/next-storefront/server["']''', route)
if not any("storefrontRuntimeFeatures" in [name.strip() for name in names.split(",")] for names in sdk_imports):
    if any("storefrontRuntimeFeatures" in names for names in sdk_imports):
        fail("Aliased SDK feature import needs manual review. No files changed.")
    route = import_line + "\n" + route

vendors = []
for name in ("next-storefront", "storefront-contract"):
    source = repository / "packages" / name
    # These SDK packages ship root-level source files; never copy dependencies,
    # application secrets, the designer's source, or build outputs.
    files = sorted(file for file in source.iterdir() if file.is_file() and
                   (file.name == "package.json" or file.suffix in (".ts", ".tsx", ".mjs", ".json", ".css")))
    if any(file.is_symlink() for file in files):
        fail("SDK source contains a symlink.")
    digest = hashlib.sha256()
    for file in files:
        digest.update(file.name.encode() + b"\0" + file.read_bytes() + b"\0")
    relative = "vendor/commerce-" + name + "-source-" + digest.hexdigest()[:16]
    destination = local(relative)
    if destination.exists():
        if not destination.is_dir() or sorted(file.name for file in destination.iterdir()) != sorted(file.name for file in files):
            fail("Existing SDK directory differs: " + relative)
        if any((destination / file.name).is_symlink() or not (destination / file.name).is_file() or (destination / file.name).read_bytes() != file.read_bytes() for file in files):
            fail("Existing SDK content differs: " + relative)
    dependencies["@commerce/" + name] = "file:" + relative
    vendors.append((destination, files))

package["dependencies"] = dependencies
changes = [(package_file, (json.dumps(package, ensure_ascii=False, indent=2) + "\n").encode()),
           (route_file, route.encode())]
changes = [(file, content) for file, content in changes if file.read_bytes() != content]
if not changes and all(destination.exists() for destination, _ in vendors):
    print("The source SDK update is already present. No install, tests or build ran.")
    raise SystemExit(0)
stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
backup = local(".commerce/sdk-upgrade/" + stamp)
local("vendor").mkdir(exist_ok=True)
backup.mkdir(parents=True, exist_ok=False)
old_files = [(file, file.read_bytes()) for file, _ in changes]
for file, content in old_files:
    saved = backup / file.relative_to(target)
    saved.parent.mkdir(parents=True, exist_ok=True)
    saved.write_bytes(content)
created = []
written = []
try:
    for destination, files in vendors:
        if destination.exists():
            continue
        destination.mkdir()
        created.append(destination)
        for file in files:
            shutil.copyfile(file, destination / file.name)
    for file, content in changes:
        temporary = file.with_name(file.name + ".sdk-update-" + stamp)
        with temporary.open("xb") as stream:
            stream.write(content)
        temporary.replace(file)
        written.append(file)
except BaseException:
    for file, content in old_files:
        if file in written:
            file.write_bytes(content)
    for directory in reversed(created):
        shutil.rmtree(directory)
    raise
receipt = {"format": "commerce-sdk-source-upgrade-v1", "backup": str(backup),
           "changed": [str(file.relative_to(target)) for file, _ in changes],
           "created": [str(file.relative_to(target)) for file in created],
           "dependencies": {key: value for key, value in dependencies.items() if key.startswith("@commerce/")},
           "not_run": ["install", "typecheck", "tests", "build", "deployment"]}
(backup / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
print("SDK source updated. Backup and receipt: " + str(backup))
print("package-lock.json was preserved. Later, refresh installed dependencies and the lockfile with npm install --ignore-scripts in the theme directory.")
print("Review the diff and increment the theme version before preparing a new release. No install, tests or build ran.")
