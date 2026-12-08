#!/usr/bin/env bash
# Tests a built package (acdev build) the way Dopame OS runs it, without the desktop and without a
# model: e2e/mock-model.ts stands in for the model (an OpenAI-compatible API on 127.0.0.1 that calls
# the bash tool when asked to, see there), and config.yaml points DeerFlow at it. Then:
#
#   0. readabilipy finds its Node side in the package and extracts a page with Readability.js
#      (when a Node 18 or later is on PATH), without trying npm install
#   1. starts the package's backend as the runtime does (a fresh environment, the app's data
#      directory as the working directory, a socket directory, acdev's listen preload, Bun);
#      the chart skill switched off in the extensions_config.json the first start writes;
#      e2e/core-api.ts setup: the pages and the window fixes, the first account, a chat, a CSV
#      uploaded and read by Python the agent runs in its sandbox, a file it wrote downloaded;
#      e2e/actions.ts: the actions agents call (src/window/actions.js), through the handlers the
#      page registers: ask, analyze_files (a file from 文档), follow_up, list_conversations,
#      read_conversation, save_file (into 文档), their argument checks, signed out
#   2. restarts the backend as Dopame OS does on a page load (SIGTERM to its process group): the
#      engine (gateway, web client, router; see src/server.ts) keeps running, so the new backend
#      answers within 5 s; e2e/core-api.ts check
#   3. closes the app as Dopame OS does (its sandbox goes: everything is killed with SIGKILL),
#      starts it again on the same data directory and runs e2e/core-api.ts check
#
#   scripts/test-package.sh [package dir]          default: .acde
#
# x86_64 Linux only (the package carries Linux builds). Needs bun and curl. Each run uses a new
# data directory under .dev/ (on disk; kept, printed at the end with the logs).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
pkg=$(cd "${1:-$root/.acde}" && pwd)
mkdir -p "$root/.dev"
work=$(mktemp -d "$root/.dev/package-test.XXXXXX")
data=$work/data sock=$work/sock log=$work/backend.log
mkdir -p "$data" "$sock" "$work/home"
pid= took= model=

# The stand-in model, and config.yaml pointing at it (written before the first start, as a person
# would edit it; the rest is the template the package writes on a first start).
bun "$root/e2e/mock-model.ts" "$work/model.port" >"$work/model.log" 2>&1 &
model=$!
for _ in $(seq 1 50); do [ -s "$work/model.port" ] && break; sleep 0.1; done
[ -s "$work/model.port" ] || { echo "the stand-in model did not start"; cat "$work/model.log"; exit 1; }
sed -e "s#base_url: http://127.0.0.1:8000/v1#base_url: http://127.0.0.1:$(cat "$work/model.port")/v1#" \
    -e 's#model: your-model-name #model: mock-model #' \
    "$pkg/backend/deerflow/linux-x64/config.yaml" >"$data/config.yaml"
grep -q "127.0.0.1:$(cat "$work/model.port")/v1" "$data/config.yaml" || { echo "config.yaml template changed: no base_url line to set"; exit 1; }

start() {
  local begin=$SECONDS
  # setsid: a process group of its own, as the runtime gives the backend. HOME is a scratch one:
  # the backend looks there for the app's storage directory when the data directory is a tmpfs.
  # DEERFLOW_FILE_LIST=own: the pages get the folder list that stands in for a missing file dialog
  # (src/window/file-list.js), so that it is checked to be there.
  ( cd "$data" && exec setsid env -i HOME="$work/home" PATH="$PATH" LANG=C.UTF-8 \
      ACDE_APP_ID=deer-flow ACDE_APP_DATA="$data" ACDE_APP_SOCKETS="$sock" PORT=3000 DEERFLOW_FILE_LIST=own \
      bun --preload "$pkg/backend/src/acde-listen.js" "$pkg/backend/src/server.js" ) >>"$log" 2>&1 &
  pid=$!
  # The gateway's health check through the window's socket, answered once the engine is up (the
  # front shows a "starting" page until then, which is not a 200 from /health).
  until curl -sf -o /dev/null --unix-socket "$sock/3000.sock" http://localhost:3000/health 2>/dev/null; do
    if ! kill -0 "$pid" 2>/dev/null; then echo "backend exited while starting; last lines of $log:"; tail -40 "$log"; exit 1; fi
    if (( SECONDS - begin > 300 )); then echo "backend not answering after 300 s"; tail -40 "$log"; tail -40 "$data/deer-flow.log" 2>/dev/null; exit 1; fi
    sleep 1
  done
  took=$(( SECONDS - begin ))
  echo "== backend answers after $took s"
}

# The backend only: SIGTERM to its process group, SIGKILL 3 s later (the runtime's restart).
stop_backend() {
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 0
  kill -TERM -- "-$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6; do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  kill -KILL -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
}

# The engine's process number, from the backend's log line "engine started (pid N)".
engine_pid() { sed -n 's/.*engine started (pid \([0-9]*\)).*/\1/p' "$log" | tail -1; }
engines_started() { grep -c 'engine started' "$log" || true; }

# The whole app: the backend and the engine's process group (gateway and web client with it), all
# at once with SIGKILL.
close_app() {
  local engine
  engine=$(engine_pid)
  [ -n "$pid" ] && kill -KILL -- "-$pid" 2>/dev/null || true
  [ -n "$engine" ] && kill -KILL -- "-$engine" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
  for _ in $(seq 1 20); do pgrep -f "$pkg/backend/deerflow/linux-x64/python/bin/python3.12 -m uvicorn" >/dev/null || return 0; sleep 0.5; done
  echo "the gateway still runs after the app was closed"; exit 1
}
finish() {
  close_app || true
  [ -n "$model" ] && kill "$model" 2>/dev/null || true
}
trap finish EXIT

run() { DEERFLOW_SOCKET="$sock/3000.sock" bun "$root/e2e/core-api.ts" "$@"; }

echo "== package $pkg, data $data"

# readabilipy (web_fetch's text extraction) takes Readability.js from the package with the system's
# Node, as it does in DeerFlow's own image; without its node_modules it would try `npm install` in
# the read-only package and fall back to Python (scripts/build-deerflow.sh, build_readability_js).
js=$(echo "$pkg"/backend/deerflow/linux-x64/python/lib/python3.*/site-packages/readabilipy/javascript)
[ -d "$js/node_modules/jsdom" ] && [ -d "$js/node_modules/@mozilla/readability" ] || { echo "readabilipy's node_modules are not in the package"; exit 1; }
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ]; then
  ( cd "$work" && env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work" "$pkg/backend/deerflow/linux-x64/python/bin/python3.12" -c '
import readabilipy.simple_json as s, readabilipy.utils as u
u.run_npm_install = lambda: (_ for _ in ()).throw(SystemExit("readabilipy tried npm install"))
html = "<html><head><title>T</title></head><body><nav>menu</nav><article><h1>Hello</h1><p>" + "Readability.js runs here. " * 40 + "</p></article></body></html>"
assert s.have_node(), "readabilipy does not take its Node side"
article = s.simple_json_from_html_string(html, use_readability=True)
assert "Readability.js runs here" in (article.get("plain_text") and str(article["plain_text"]) or ""), article
' ) || { echo "readabilipy with Readability.js failed"; exit 1; }
  echo "  ok    readabilipy extracts with Readability.js (node $(node --version)), no npm install"
else
  echo "  --    no Node 18 or later here: readabilipy's Readability.js not run (its files are in the package)"
fi

start
# The first start writes the extensions' config with the chart skill switched off (src/server.ts).
grep -A1 '"chart-visualization"' "$data/extensions_config.json" | grep -q '"enabled": false' || { echo "extensions_config.json: the chart skill is not switched off"; cat "$data/extensions_config.json" 2>&1; exit 1; }
echo "  ok    the chart skill starts switched off (extensions_config.json)"
run setup "$work/state.json"
DEERFLOW_SOCKET="$sock/3000.sock" bun "$root/e2e/actions.ts" "$work/state.json"
started=$(engines_started)
stop_backend
echo "== backend restarted (as on a page load)"
start
(( took <= 5 )) || { echo "the backend took $took s after a restart"; exit 1; }
[ "$(engines_started)" = "$started" ] || { echo "the engine was started again"; exit 1; }
run check "$work/state.json"
close_app
echo "== app closed (everything killed); starting again on the same data"
start
run check "$work/state.json"
close_app
grep -qiE 'traceback|\berror\b' "$data/deer-flow.log" && { echo "== errors in deer-flow.log:"; grep -iE -m 20 'traceback|\berror\b' "$data/deer-flow.log"; }
echo "== passed; data and logs in $work"
