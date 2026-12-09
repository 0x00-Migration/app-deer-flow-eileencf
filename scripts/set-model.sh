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
# It works before DeerFlow was ever opened too: config.yaml is then made from the template in the
# installed package (what DeerFlow would write on its first start) and the model set in it. When
# DeerFlow is running, close its windows and open it again afterwards. Everything else in
# config.yaml stays as it is; the file before the change is kept next to it as config.yaml.bak.
set -eu

[ $# -ge 2 ] || { sed -n '2,15p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; echo "usage: set-model.sh <base_url> <model> [api_key]" >&2; exit 2; }
base_url=$1 model=$2 api_key=${3:-no-key}

data=${XDG_DATA_HOME:-$HOME/.local/share}/acde
# Where the app's data is: apps/ on Dopame OS images that keep it on disk, the app's storage
# directory on those where apps/ is a tmpfs (the 2026-12-03 image). DeerFlow takes the first of
# them that holds a config.yaml (src/server.ts, dataDirectory), so every one that exists is set.
places="$data/apps/deer-flow $data/storage/app-deer-flow/backend-data"
configs=
for d in $places; do
  [ -f "$d/config.yaml" ] && configs="$configs $d/config.yaml"
done
if [ -z "$configs" ]; then
  # Not opened yet: write what the first start would, in both places (the one DeerFlow does not
  # use stays unused). The app's other first-start files are still written when it opens.
  template=$data/packages/deer-flow/backend/deerflow/linux-x64/config.yaml
  [ -f "$template" ] || { echo "DeerFlow is not installed under $data/packages (no $template): install it first (README 怎么装)" >&2; exit 1; }
  for d in $places; do
    mkdir -p "$d" && chmod 700 "$d" && cp "$template" "$d/config.yaml.new" && mv "$d/config.yaml.new" "$d/config.yaml"
    configs="$configs $d/config.yaml"
  done
  echo "DeerFlow has not been opened yet: wrote config.yaml from the package's template"
fi

# YAML double-quoted strings (a model name such as qwen3:8b would otherwise not be one value).
quote() { printf '"%s"' "$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"; }

for config in $configs; do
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
done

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
echo "If DeerFlow is open, close its windows and open it again for the change to take effect."
echo "DeerFlow 开着的话，关掉它的窗口再重新打开，新模型才会生效。"
