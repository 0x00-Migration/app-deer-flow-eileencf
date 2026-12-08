#!/bin/sh
# Sets the model DeerFlow uses on Dopame OS: the three lines of the "default" model in its
# config.yaml (README "配置模型"), and checks that the address answers.
#
#   curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-deer-flow-eileencf/main/scripts/set-model.sh | sh -s -- <base_url> <model> [api_key]
#   sh scripts/set-model.sh http://192.168.1.20:8000/v1 qwen3-32b
#   sh scripts/set-model.sh https://api.example.com/v1 some-model sk-...
#
# base_url is an OpenAI-compatible chat API up to and including /v1 (vLLM, llama.cpp's
# llama-server, Ollama's /v1, LM Studio, or a hosted one); the model has to support tool calls.
# config.yaml is written by DeerFlow on its first start, so open DeerFlow once before this. After
# it, close DeerFlow's windows and open it again. Everything else in config.yaml stays as it is;
# the file before the change is kept next to it as config.yaml.bak.
set -eu

[ $# -ge 2 ] || { sed -n '2,15p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; echo "usage: set-model.sh <base_url> <model> [api_key]" >&2; exit 2; }
base_url=$1 model=$2 api_key=${3:-no-key}

data=${XDG_DATA_HOME:-$HOME/.local/share}/acde
# Where the app's data is: apps/ on Dopame OS images that keep it on disk, the app's storage
# directory on those where apps/ is a tmpfs (the 2026-12-03 image; see src/server.ts).
config=
for f in "$data/apps/deer-flow/config.yaml" "$data/storage/app-deer-flow/backend-data/config.yaml"; do
  [ -f "$f" ] && { config=$f; break; }
done
[ -n "$config" ] || { echo "no DeerFlow config.yaml under $data yet: open DeerFlow once from the app launcher, then run this again" >&2; exit 1; }

# YAML double-quoted strings (a model name such as qwen3:8b would otherwise not be one value).
quote() { printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"; }

tmp=$config.new
# Through the environment, not awk -v (which would take the backslashes as escapes).
DF_BASE=$(quote "$base_url") DF_NAME=$(quote "$model") DF_KEY=$(quote "$api_key") awk '
  BEGIN { base = ENVIRON["DF_BASE"]; name = ENVIRON["DF_NAME"]; key = ENVIRON["DF_KEY"] }
  /^  - name: default *$/ { inside = 1 }
  inside && /^  - name: / && !/^  - name: default *$/ { inside = 0 }
  inside && /^[^ #]/ { inside = 0 }
  inside && !b && /^    base_url: / { print "    base_url: " base; b = 1; next }
  inside && !m && /^    model: /    { print "    model: " name; m = 1; next }
  inside && !k && /^    api_key: /  { print "    api_key: " key; k = 1; next }
  { print }
  END { if (!(b && m && k)) exit 3 }
' "$config" >"$tmp" || { rm -f "$tmp"; echo "$config has no \"default\" model with base_url, model and api_key lines: edit it by hand (README 配置模型)" >&2; exit 1; }
cp "$config" "$config.bak"
mv "$tmp" "$config"
echo "DeerFlow's model, in $config:"
grep -nE '^    (base_url|model|api_key): ' "$config" | head -3 | sed 's/api_key: .*/api_key: (set)/'

# Does the address answer? Only a hint: the check runs here, DeerFlow runs in its app sandbox.
if command -v curl >/dev/null 2>&1; then
  if models=$(curl -fsS --max-time 10 -H "Authorization: Bearer $api_key" "${base_url%/}/models" 2>&1); then
    case $models in
      *"\"$model\""*) echo "ok: ${base_url%/}/models answers and lists $model" ;;
      *) echo "note: ${base_url%/}/models answers but does not list \"$model\"; check the name" ;;
    esac
  else
    echo "note: ${base_url%/}/models did not answer from here ($models); check the address"
  fi
fi
echo "Close DeerFlow's windows and open it again for the change to take effect."
echo "关闭 DeerFlow 的窗口再重新打开，新模型才会生效。"
