#!/usr/bin/env python3
"""Update guidance in an existing Commerce frontend; no install or runtime work."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re

START = "<!-- commerce-continuation-guides:start -->"
END = "<!-- commerce-continuation-guides:end -->"
NOTICE = """ادامهٔ قالب HTML/JavaScript از همان پروژه

برای این مسیر، ابتدا PROJECT-BRIEF.fa.md و سپس [پرامپت ادامه](CONTINUE-PROJECT-PROMPT.fa.md) و [راهنمای لوکال تا سرور](HTML-TO-COMMERCE.fa.md) را بخوان. پروژه، SDK یا پنل دوم نساز. مرحله و اجازه‌ها از brief و دستور فعلی مالک می‌آیند؛ کار انجام‌شده در theme/integration-status.fa.md دوباره اجرا نمی‌شود. مجوز تست لوکال به معنی مجوز انتشار یا سرور نیست. راهنمای تازه، نسخهٔ SDK یا image را به‌روز نمی‌کند.
"""
HTML_NOTICE = '<section class="notice"><h2>قالب HTML/JavaScript خودت را روی همین کیت ادامه بده</h2><p>پروژهٔ دوم نساز؛ <a href="HTML-TO-COMMERCE.fa.md">مسیر واحد لوکال تا سرور</a> و <a href="CONTINUE-PROJECT-PROMPT.fa.md">پرامپت ادامه</a> را بخوان و PROJECT-BRIEF.fa.md را یک‌بار تکمیل کن. آپدیت راهنما به معنی ارتقای SDK یا image نیست.</p></section>'
FILES = ("HTML-TO-COMMERCE.fa.md", "CONTINUE-PROJECT-PROMPT.fa.md", "PROJECT-BRIEF.example.fa.md", "apply-guides.py")
ENTRIES = ("NEW-PROJECT-PROMPT.fa.md", "AI-DESIGNER-PROMPT.fa.md", "START-HERE.fa.md", "AGENTS.md", "START-HERE.html")


def fail(message):
    raise SystemExit(message)


def managed(original, html=False, append=False):
    if original.count(START) != original.count(END) or original.count(START) > 1:
        fail("The existing guide markers need manual review. No files changed.")
    if START in original:
        original = re.sub(re.escape(START) + r".*?" + re.escape(END) + r"\s*", "", original, count=1, flags=re.S)
    block = START + "\n" + (HTML_NOTICE if html else NOTICE) + "\n" + END + "\n"
    if html:
        opening = re.search(r"<main\b[^>]*>", original, re.I)
        if opening:
            return original[:opening.end()] + "\n" + block + original[opening.end():].lstrip("\n")
        if "</body>" in original:
            return original.replace("</body>", block + "</body>", 1)
        return original + "\n" + block
    if append:
        return original.rstrip() + "\n\n" + block
    return block + "\n" + original.lstrip("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frontend", type=Path)
    parser.add_argument("--dry-run", action="store_true", help="List guidance changes without writing")
    args = parser.parse_args()
    os.umask(0o077)
    source = Path(__file__).resolve().parent
    target = args.frontend.absolute()
    if not target.is_dir() or target.resolve() != target:
        fail("Choose the real existing frontend directory.")

    def destination(name):
        file = target / name
        for parent in (file, *file.parents):
            if parent == target:
                break
            if parent.is_symlink():
                fail("Symlink paths are not supported: " + name)
        if file.exists() and not file.is_file():
            fail("Expected a file: " + name)
        return file

    package = destination("package.json")
    if not package.is_file() or not (target / "theme").is_dir() or (target / "theme").is_symlink():
        fail("This must be the existing Commerce frontend, not the backend/devbox or source HTML folder.")
    data = json.loads(package.read_text())
    if "@commerce/next-storefront" not in {**data.get("dependencies", {}), **data.get("devDependencies", {})}:
        fail("The existing frontend does not declare the Commerce SDK. No files changed.")
    changes = {}
    for name in FILES:
        file = source / name
        if not file.is_file() or file.is_symlink():
            fail("Guidance package is missing: " + name)
        changes[name] = file.read_bytes()
    for name in ENTRIES:
        file = destination(name)
        if file.exists():
            changes[name] = managed(file.read_text(), html=name.endswith(".html"), append=name == "AGENTS.md").encode()
        elif (source / name).is_file():
            changes[name] = managed((source / name).read_text(), html=name.endswith(".html"), append=name == "AGENTS.md").encode()
    if not destination("PROJECT-BRIEF.fa.md").exists():
        changes["PROJECT-BRIEF.fa.md"] = changes["PROJECT-BRIEF.example.fa.md"]
    changes = {name: content for name, content in changes.items() if not destination(name).exists() or destination(name).read_bytes() != content}
    if not changes:
        print("Guides are already current. No runtime, SDK or configuration changed.")
        return
    if args.dry_run:
        print("Guidance files to update:\n" + "\n".join(changes))
        return
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
    backup = target / ".commerce" / "guide-backups" / stamp
    for directory in (target / ".commerce", target / ".commerce/guide-backups"):
        if directory.is_symlink() or directory.exists() and not directory.is_dir():
            fail("Backup directory is not a real directory. No files changed.")
    backup.mkdir(parents=True, mode=0o700)
    before = {name: destination(name).read_bytes() if destination(name).exists() else None for name in changes}
    for name, content in before.items():
        if content is not None:
            (backup / name).write_bytes(content)
    receipt = {"format": "commerce-guides-v1", "state": "preparing", "files": list(changes), "not_run": ["install", "runtime", "tests", "build", "deployment"]}
    written, temporaries = [], []
    try:
        for name, content in changes.items():
            file = destination(name)
            temporary = file.with_name(file.name + ".guide-" + stamp)
            temporaries.append(temporary)
            with temporary.open("xb") as stream:
                stream.write(content)
            temporary.replace(file)
            written.append(name)
        receipt["state"] = "updated"
        receipt["sha256"] = {name: hashlib.sha256(content).hexdigest() for name, content in changes.items()}
    except BaseException:
        for name in reversed(written):
            if before[name] is None:
                destination(name).unlink(missing_ok=True)
            else:
                destination(name).write_bytes(before[name])
        receipt["state"] = "rolled-back"
        raise
    finally:
        for file in temporaries:
            file.unlink(missing_ok=True)
        (backup / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print("Guides updated. Backup and receipt: " + str(backup))
    print("Fill PROJECT-BRIEF.fa.md, then use CONTINUE-PROJECT-PROMPT.fa.md. No install, SDK update, test or build ran.")


if __name__ == "__main__":
    main()
