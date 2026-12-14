"""Package the v7 to v8 Studio update from local, verified kit archives."""
import base64
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
delivery = root.parent / "delivery"


def digest(data):
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()


with ZipFile(delivery / "commerce-designer-kit-v7.zip") as old, ZipFile(delivery / "commerce-designer-kit-v8.zip") as new:
    changes = {f for f in new.namelist() if f.startswith(("scripts/", "vendor/")) and old.read(f) != new.read(f)}
    assert changes == {"scripts/studio.js", "scripts/studio.mjs", "scripts/studio.html",
                       "vendor/commerce-next-storefront-0.2.0.tgz", "vendor/commerce-storefront-contract-0.2.0.tgz"}
    payload = {f: dict(before=digest(old.read(f)), after=digest(new.read(f)),
                       data=base64.b64encode(new.read(f)).decode()) for f in sorted(changes)}
    with ZipFile(delivery / "commerce-studio-v7-to-v8.zip", "x", ZIP_DEFLATED) as patch:
        patch.write(root / "upgrade-designer-v7.mjs", "upgrade-designer-v7.mjs")
        patch.writestr("studio-v8-payload.json", json.dumps(payload))
