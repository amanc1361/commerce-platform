#!/usr/bin/env python3
"""Start the host worker for a single Linux Docker Compose store."""
import argparse
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit, urlunsplit

parser = argparse.ArgumentParser()
parser.add_argument("store", type=Path)
parser.add_argument("binary", type=Path)
args = parser.parse_args()
binary = args.binary.resolve()
os.chdir(args.store.resolve())
def values(path):
    return dict(line.split("=",1) for line in Path(path).read_text().splitlines() if "=" in line and not line.startswith("#"))
config = values("store.env")
local = Path("compose.local.yaml").is_file()
shared = Path(".store/shared").is_file()
compose = ["docker","compose","--env-file","store.env","--env-file",".env.db","--env-file","store.lock.env","-f","compose.shared.yaml" if shared else "compose.yaml"]
for name in ("compose.storefront.yaml","compose.local.yaml"):
    if Path(name).is_file():
        compose.extend(["-f",name])
def output(cmd):
    return subprocess.check_output(cmd,text=True).strip()
u = urlsplit(values(".env.db")["DATABASE_URL"])
if shared:
    # The worker runs on the host; Docker DNS names may need a host-side URL.
    extra = values(".store/theme-worker.env") if Path(".store/theme-worker.env").is_file() else {}
    database_url = extra.get("WORKER_DATABASE_URL", "")
    if not database_url:
        raise SystemExit("Set WORKER_DATABASE_URL in .store/theme-worker.env to the same store database, reachable from the host")
else:
    db_id = output(compose+["ps","-q","postgres"])
    ip = output(["docker","inspect","--format","{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}",db_id])
    if len(ip.split())!=1:
        raise SystemExit("Expected one local Docker network for postgres")
    if u.hostname!="postgres":
        raise SystemExit("For an external database configure DATABASE_URL for the worker directly")
    authority = u.netloc.rsplit("@",1)[0]+"@"+ip+":"+str(u.port or 5432)
    database_url = urlunsplit(u._replace(netloc=authority))
env = os.environ.copy()
# Public proxy configuration only; never execute or source the environment file.
worker_config=Path('.store/theme-worker.env')
if worker_config.is_file():
    extra=values(worker_config)
    if 'THEME_PREVIEW_ORIGIN' in extra:
        env['THEME_PREVIEW_ORIGIN']=extra['THEME_PREVIEW_ORIGIN']
env["DATABASE_URL"]=database_url
env["PUBLIC_URL"]=Path(".store/local-url").read_text().strip() if local else "https://"+config["SHOP_DOMAIN"]
env["ADMIN_ORIGIN"]=env["PUBLIC_URL"] if local else "https://"+config["ADMIN_DOMAIN"]
os.execve(binary,[str(binary)],env)
