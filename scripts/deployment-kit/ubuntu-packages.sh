#!/usr/bin/env bash
# Use signed Ubuntu repositories for this invocation only. Never edit host sources.
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
[[ $# -gt 0 ]] || exit 2
(( EUID == 0 )) || { echo 'Run through sudo' >&2; exit 1; }
for package in "$@"; do
 [[ $package =~ ^[a-z0-9][a-z0-9+.-]*$ ]] || { echo 'Invalid package name' >&2; exit 2; }
done
. /etc/os-release
[[ $ID == ubuntu && $(uname -m) == x86_64 ]] || { echo 'Ubuntu AMD64 required' >&2; exit 1; }
codename=${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}
[[ $codename =~ ^[a-z]+$ ]] || exit 1
keyring=/usr/share/keyrings/ubuntu-archive-keyring.gpg
[[ -r $keyring ]] || { echo 'Ubuntu archive keyring is missing' >&2; exit 1; }
work=$(mktemp -d /tmp/banizhe-apt.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
chmod 0755 "$work"
mkdir -p "$work/parts" "$work/lists/partial"
cat >"$work/ubuntu.sources" <<EOF
Types: deb
URIs: https://archive.ubuntu.com/ubuntu
Suites: $codename $codename-updates
Components: main restricted universe multiverse
Signed-By: $keyring

Types: deb
URIs: https://security.ubuntu.com/ubuntu
Suites: $codename-security
Components: main restricted universe multiverse
Signed-By: $keyring
EOF
options=(-o DPkg::Lock::Timeout=120 -o "Dir::Etc::sourcelist=$work/ubuntu.sources" -o "Dir::Etc::sourceparts=$work/parts" -o "Dir::State::lists=$work/lists" -o APT::Get::List-Cleanup=0)
apt-get "${options[@]}" -o APT::Update::Error-Mode=any update
apt-get "${options[@]}" install --no-remove --no-install-recommends -y "$@"
