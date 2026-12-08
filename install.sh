#!/bin/sh
# Installs DeerFlow on Dopame OS (x86_64 Linux):
#
#   curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-deer-flow-eileencf/main/install.sh | sh
#
# Downloads the package this repository's CI built and tested (the latest release, or the one
# named by DEERFLOW_VERSION, e.g. DEERFLOW_VERSION=build-3; DEERFLOW_BASE_URL fetches from
# elsewhere, for tests), checks its SHA-256, and puts it where Dopame looks for apps:
# ${XDG_DATA_HOME:-~/.local/share}/acde/packages/deer-flow. A running Dopame session picks it up by
# itself when that folder existed already when the session started; otherwise (the first app
# installed this way) log out and back in. Then open DeerFlow from the app launcher.
#
# A package you built yourself (see "从源码打包" in README.md) is installed the same way, without a
# download: sh install.sh .acde   (the directory acdev build made, or a deer-flow-linux-x64.tar.gz).
#
# Running it again updates DeerFlow. The data (accounts, conversations, files, config.yaml with the
# model) lives elsewhere and is kept (README "数据在哪"). Close DeerFlow's window before updating.
set -eu

repo=0x00-Migration/app-deer-flow-eileencf
asset=deer-flow-linux-x64.tar.gz
version=${DEERFLOW_VERSION:-latest}
local_package=${1:-}

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) ;;
  *) echo "DeerFlow for Dopame OS is built for x86_64 Linux; this is $(uname -s) $(uname -m)." >&2; exit 1 ;;
esac

if [ -n "${DEERFLOW_BASE_URL:-}" ]; then
  base=$DEERFLOW_BASE_URL
elif [ "$version" = latest ]; then
  base=https://github.com/$repo/releases/latest/download
else
  base=https://github.com/$repo/releases/download/$version
fi

# A download of this size breaks off now and then on a poor connection: it is taken up where it
# stopped, not started again.
download() { # url file
  if command -v curl >/dev/null 2>&1; then
    tries=0
    while :; do
      code=0
      curl -fL --retry 3 --connect-timeout 30 -C - --progress-bar -o "$2" "$1" || code=$?
      [ "$code" = 0 ] && break
      tries=$((tries + 1))
      # 22: the server answered with an error (no such release, ...); asking again does not help.
      if [ "$code" = 22 ] || [ "$tries" -ge 20 ]; then
        echo "could not download $1 (curl: $code); check the connection and run again" >&2
        exit 1
      fi
      echo "the connection broke off; continuing the download (try $((tries + 1)))" >&2
      sleep 2
    done
  elif command -v wget >/dev/null 2>&1; then wget -q --show-progress -c --tries=20 -O "$2" "$1"
  else echo "needs curl or wget" >&2; exit 1
  fi
}

packages=${XDG_DATA_HOME:-$HOME/.local/share}/acde/packages
dest=$packages/deer-flow
# A session watches the folder only when it was there at login.
new_folder=no
[ -d "$packages" ] || new_folder=yes
mkdir -p "$packages"
# A scratch directory next to the destination, so the final move is a rename on the same disk.
tmp=$(mktemp -d "$packages/.deer-flow-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT INT TERM

mkdir "$tmp/package"
if [ -d "$local_package" ]; then
  echo "Copying the package in $local_package"
  cp -a "$local_package/." "$tmp/package/"
elif [ -f "$local_package" ]; then
  echo "Unpacking $local_package"
  tar -xzf "$local_package" -C "$tmp/package"
elif [ -n "$local_package" ]; then
  echo "$local_package: no such package directory or .tar.gz" >&2; exit 1
else
  echo "Downloading DeerFlow ($version, about 500 MB)"
  download "$base/$asset" "$tmp/$asset"
  download "$base/$asset.sha256" "$tmp/$asset.sha256"
  (cd "$tmp" && sha256sum -c "$asset.sha256" >/dev/null) || { echo "checksum mismatch: the download is damaged; run again" >&2; exit 1; }
  echo "Unpacking"
  tar -xzf "$tmp/$asset" -C "$tmp/package"
fi
[ -f "$tmp/package/package.json" ] && grep -q '"deer-flow"' "$tmp/package/package.json" ||
  { echo "no DeerFlow package there (its package.json is missing or of another app)" >&2; exit 1; }

# Swap the whole directory in, so there is never half a package in place.
[ -e "$dest" ] && mv "$dest" "$tmp/previous"
mv "$tmp/package" "$dest"

echo "Installed DeerFlow into $dest"
if [ "$new_folder" = yes ]; then
  echo "This is the first app in $packages: log out of Dopame and back in, so the app launcher finds it."
  echo "这是该目录下第一个应用：请注销 Dopame 再重新登录，应用启动器才能找到 DeerFlow。"
fi
echo "Open DeerFlow from the app launcher, and set the model it uses (README: 配置模型)."
echo "从应用启动器打开 DeerFlow，再按 README「配置模型」填好模型。"
