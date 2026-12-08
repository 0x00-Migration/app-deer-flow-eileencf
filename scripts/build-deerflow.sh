#!/usr/bin/env bash
# Builds what the backend (src/server.ts) runs, for x86_64 Linux (Dopame OS):
#
#   deerflow/linux-x64/python/    CPython 3.12 (python-build-standalone: self-contained, relocatable)
#                                 with DeerFlow's Python dependencies, exactly as backend/uv.lock pins
#                                 them, and DeerFlow's own packages (deerflow-harness,
#                                 deerflow-extension-api) installed into its site-packages, and
#                                 matplotlib for the code the agent runs; readabilipy's Node side
#                                 (scripts/readabilipy-js) in its javascript/node_modules
#   deerflow/linux-x64/backend/   the gateway's code (backend/app), run as `uvicorn app.gateway.app:app`
#   deerflow/linux-x64/skills/    the skills that come with DeerFlow (skills/public)
#   deerflow/linux-x64/web/       the web client: Next.js built with output: 'standalone'
#
# From the DeerFlow release in upstream/ (a git submodule at v2.2.0), its committed tree only, with
# no change to DeerFlow's code.
#
# Needs bash, git, curl, tar and xz; Node 22, pnpm and uv are fetched into .dev/ (no root, nothing
# installed system-wide). About 4 GB of disk in .dev/ and 10-15 minutes.
#
# Environment:
#   DEERFLOW_WORK   scratch directory (default .dev/work); kept, so a second run reuses the caches
#   NPM_REGISTRY    npm registry for pnpm (default: pnpm's own)
#   UV_INDEX_URL    Python package index for uv (default: PyPI)
#   SKIP_WEB=1      only the Python side;  SKIP_PYTHON=1  only the web client
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux-x64 ;;
  *) echo "builds for x86_64 Linux only (this is $(uname -s)-$(uname -m)); on a Mac or elsewhere, run it in an x86_64 Linux machine or container" >&2; exit 1 ;;
esac

# CPython 3.12 from python-build-standalone (the build uv itself installs), stripped.
PY_RELEASE=20261201
PY_VERSION=3.12.16
PY_SHA256=9c494efad4224aa6f6ed2e0083ff26abd2a743c6698451fd99758974b453a617
UV_VERSION=0.13.13
UV_SHA256=f5721ccf97321af0b405ca7d615a830a332848e3dfb293bcd93e95c829ab37a9
# DeerFlow's own frontend image builds on Node 22 with pnpm 10.26.2 (frontend/Dockerfile).
NODE_VERSION=22.23.5
NODE_SHA256=cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8
PNPM_VERSION=10.26.2
# Added to the bundled Python for the code the agent runs (see build_python).
SANDBOX_PACKAGES="matplotlib==3.11.2"

work=${DEERFLOW_WORK:-$root/.dev/work}
downloads=$root/.dev/dl
out=$root/deerflow/$platform
tools=$work/tools
mkdir -p "$work" "$downloads" "$tools/bin"
export PATH=$tools/bin:$PATH

log() { printf '\n== %s\n' "$*"; }

fetch() { # url file sha256
  local url=$1 file=$2 sum=$3
  if [ ! -f "$file" ] || ! echo "$sum  $file" | sha256sum -c - >/dev/null 2>&1; then
    curl -fL --retry 3 -o "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  echo "$sum  $file" | sha256sum -c -
}

# The committed tree of upstream/, so local edits there never leak into a package.
src=$work/src
log "source: upstream $(git -C "$root/upstream" describe --tags --always) ($(git -C "$root/upstream" rev-parse --short HEAD))"
rm -rf "$src" && mkdir -p "$src"
git -C "$root/upstream" archive --format=tar HEAD | tar -x -C "$src"

build_python() {
  log "uv $UV_VERSION"
  fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" \
    "$downloads/uv-$UV_VERSION.tar.gz" "$UV_SHA256"
  tar -xzf "$downloads/uv-$UV_VERSION.tar.gz" -C "$tools/bin" --strip-components=1
  export UV_CACHE_DIR=$work/uv-cache UV_NO_CONFIG=1 UV_PYTHON_DOWNLOADS=never

  log "CPython $PY_VERSION"
  local py=cpython-$PY_VERSION+$PY_RELEASE-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz
  fetch "https://github.com/astral-sh/python-build-standalone/releases/download/$PY_RELEASE/${py//+/%2B}" \
    "$downloads/$py" "$PY_SHA256"
  local stage=$work/python
  rm -rf "$stage" && mkdir -p "$stage"
  tar -xzf "$downloads/$py" -C "$stage" --strip-components=1
  local python=$stage/bin/python3.12
  # The agent's sandbox runs `python` as often as `python3`.
  ln -sf python3.12 "$stage/bin/python"

  log "Python dependencies from backend/uv.lock"
  # Every package uv.lock pins for the gateway (no dev tools, no optional extras), then DeerFlow's
  # two workspace packages, from source, not editable. The gateway's own code (backend/app) is not
  # a package: it is put on PYTHONPATH, as `make gateway` does.
  (cd "$src/backend" && uv export --frozen --no-dev --no-emit-project --no-emit-workspace \
    --no-hashes --no-header --format requirements-txt -o "$work/requirements.txt")
  uv pip install --python "$python" --break-system-packages --no-deps --compile-bytecode \
    -r "$work/requirements.txt"
  uv pip install --python "$python" --break-system-packages --no-deps --compile-bytecode \
    "$src/backend/packages/extension-api" "$src/backend/packages/harness"
  # What uv.lock pins is what DeerFlow ships, mismatches included: v2.2.0 locks websockets 16,
  # which lark-oapi (the Feishu channel, not part of this app) declares it does not support.
  uv pip check --python "$python" || echo "(these are in DeerFlow's own uv.lock; installed as locked)"

  log "packages for the agent's own code"
  # The local sandbox runs the code the agent writes with this Python. DeerFlow's dependencies
  # already bring numpy, pandas, duckdb, openpyxl, pdfplumber and Pillow, but not matplotlib, which
  # the agent would otherwise pip-install in each conversation for a chart (minutes, and only with a
  # network). Constrained to uv.lock's versions, so nothing DeerFlow pins changes.
  uv pip install --python "$python" --break-system-packages --compile-bytecode \
    -c "$work/requirements.txt" $SANDBOX_PACKAGES

  log "leaving out what nothing here runs"
  # volcengine-python-sdk (about 420 MB: 128 packages, one per Volcengine cloud API) comes in only as
  # a dependency of agent-sandbox, the client of DeerFlow's Docker-based AIO sandbox; neither that
  # client nor DeerFlow imports any of it (and this package runs the local sandbox). The build stops
  # if something starts importing it. The installed packages' own test suites (pandas/tests,
  # numpy/*/tests, …: about 110 MB) are not run here either.
  local sp
  sp=$(echo "$stage"/lib/python3.*/site-packages)
  if grep -rlE '^\s*(from|import) volcengine' --include='*.py' --exclude-dir='volcengine*' "$sp" "$src/backend/app"; then
    echo "the files above import volcengine: it can no longer be left out" >&2
    exit 1
  fi
  local before
  before=$(du -sm "$stage" | cut -f1)
  rm -rf "$sp"/volcengine* "$sp"/volcengine_python_sdk-*.dist-info
  find "$sp" -mindepth 2 -type d \( -name tests -o -name test \) -prune -exec rm -rf {} +
  echo "left out $((before - $(du -sm "$stage" | cut -f1))) MB"

  log "gateway code and skills"
  rm -rf "$out/python" "$out/backend" "$out/skills"
  mkdir -p "$out/backend" "$out/skills"
  mv "$stage" "$out/python"
  cp -a "$src/backend/app" "$src/backend/pyproject.toml" "$src/backend/langgraph.json" "$out/backend/"
  "$out/python/bin/python3.12" -m compileall -q "$out/backend/app"
  cp -a "$src/skills/public" "$out/skills/"
  # The config.yaml written into the data directory on the first start.
  "$out/python/bin/python3.12" "$root/scripts/make-config.py" "$src/config.example.yaml" "$out/config.yaml"
  # Python finds its standard library relative to its own path, so the tree works from anywhere;
  # only console-script shebangs hold the build path, and nothing here runs those.
  du -sh "$out/python" "$out/backend" "$out/skills"
}

# Node for the build (the web client, readabilipy's Node side); none of it goes into the package.
setup_node() {
  [ -x "$work/node/bin/node" ] && [ "$("$work/node/bin/node" --version)" = "v$NODE_VERSION" ] && { export PATH=$work/node/bin:$PATH; return; }
  log "Node $NODE_VERSION"
  local node=node-v$NODE_VERSION-linux-x64.tar.xz
  fetch "https://nodejs.org/dist/v$NODE_VERSION/$node" "$downloads/$node" "$NODE_SHA256"
  rm -rf "$work/node" && mkdir -p "$work/node"
  tar -xJf "$downloads/$node" -C "$work/node" --strip-components=1
  export PATH=$work/node/bin:$PATH
}

build_web() {
  setup_node
  log "pnpm $PNPM_VERSION"
  if ! command -v pnpm >/dev/null || [ "$(pnpm --version)" != "$PNPM_VERSION" ]; then
    npm install -g --prefix "$tools" ${NPM_REGISTRY:+--registry="$NPM_REGISTRY"} "pnpm@$PNPM_VERSION"
  fi
  export PNPM_HOME=$work/pnpm-home npm_config_store_dir=$work/pnpm-store NEXT_TELEMETRY_DISABLED=1

  log "web client (Next.js, standalone)"
  local fe=$src/frontend
  (cd "$fe" && pnpm install --frozen-lockfile ${NPM_REGISTRY:+--config.registry="$NPM_REGISTRY"})
  # As DeerFlow's own image builds it (SKIP_ENV_VALIDATION), with Next.js's standalone output: a
  # server.js and only the node_modules it needs.
  (cd "$fe" && NEXT_CONFIG_BUILD_OUTPUT=standalone SKIP_ENV_VALIDATION=1 NODE_ENV=production pnpm build)
  local standalone=$fe/.next/standalone
  [ -f "$standalone/server.js" ] || { echo "no standalone build in $standalone" >&2; exit 1; }
  # The standalone output leaves the static assets and public/ to whoever serves them.
  cp -a "$fe/.next/static" "$standalone/.next/static"
  cp -a "$fe/public" "$standalone/public"
  rm -rf "$out/web"
  mkdir -p "$out"
  cp -a "$standalone" "$out/web"
  # Next.js's build cache does not belong in a package (and the package is read-only).
  rm -rf "$out/web/.next/cache"
  du -sh "$out/web"
}

# readabilipy, which DeerFlow's web_fetch uses to pull a page's text, runs Mozilla's Readability.js
# with the system's Node when it finds its JavaScript dependencies in its own javascript/ folder, and
# otherwise tries `npm install` there on first use. The package is read only, so that always failed
# ("npm error code ENOENT" in deer-flow.log) and DeerFlow fell back to readabilipy's Python
# extraction, while DeerFlow's own Docker image (Node, a writable folder) gets Readability.js. Here
# they are installed at build time, pinned by scripts/readabilipy-js/package-lock.json. Node itself
# is not in the package: without a system Node (18 or later) readabilipy stays with Python.
build_readability_js() {
  local js
  js=$(echo "$out"/python/lib/python3.*/site-packages/readabilipy/javascript)
  [ -f "$js/ExtractArticle.js" ] || { echo "no readabilipy in $out/python" >&2; exit 1; }
  setup_node
  log "readabilipy's Node side (scripts/readabilipy-js)"
  local stage=$work/readabilipy-js
  rm -rf "$stage" && mkdir -p "$stage"
  cp "$root/scripts/readabilipy-js/package.json" "$root/scripts/readabilipy-js/package-lock.json" "$stage/"
  (cd "$stage" && npm ci --omit=dev --no-audit --no-fund ${NPM_REGISTRY:+--registry="$NPM_REGISTRY"})
  rm -rf "$js/node_modules"
  cp -a "$stage/node_modules" "$js/node_modules"
  # The same check readabilipy makes, then one page through it.
  printf '<html><head><title>t</title></head><body><article><h1>Hello</h1><p>%s</p></article></body></html>' \
    "$(printf 'Readability.js runs. %.0s' $(seq 1 40))" > "$stage/page.html"
  (cd "$js" && node ExtractArticle.js -i "$stage/page.html" -o "$stage/page.json")
  grep -q 'Readability.js runs' "$stage/page.json"
  du -sh "$js/node_modules"
}

[ -n "${SKIP_PYTHON:-}" ] || build_python
[ -n "${SKIP_WEB:-}" ] || build_web
[ -n "${SKIP_PYTHON:-}" ] || build_readability_js
git -C "$root/upstream" rev-parse HEAD > "$out/UPSTREAM_COMMIT"
log "done: $out"
du -sh "$out"
