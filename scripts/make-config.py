"""Makes the config.yaml DeerFlow starts with on Dopame OS, from DeerFlow's own config.example.yaml.

    python make-config.py <config.example.yaml> <out.yaml>

Three changes, nothing else (every other setting stays DeerFlow's default):
  1. models: one OpenAI-compatible model, whose three lines (base_url, model, api_key) are what a
     person fills in (README "配置模型"). DeerFlow has no model until then.
  2. run_events.backend: db (DeerFlow's default is memory). The run events are a conversation's
     messages and what the agent did (its tool calls), as the gateway serves them
     (/api/threads/<id>/messages); in memory they are gone each time the app closes, while the
     conversation itself (its checkpoints, in SQLite) stays. db keeps them in the same SQLite
     database (database.backend: sqlite, DeerFlow's default), so a closed and reopened DeerFlow
     shows the same as before.
  3. sandbox.allow_host_bash: true. The app's default sandbox (LocalSandboxProvider) runs the agent's
     commands with the system's bash, and DeerFlow keeps that off unless asked; the core features
     include running code the agent writes. On Dopame OS those commands run inside the app's own
     sandbox (its files, its network rules), not on the desktop at large.
The result is checked: it must parse, and the values set must be what is written here.
"""

import sys

import yaml

MODEL = """models:
  # ---- Dopame OS: the model DeerFlow uses -------------------------------------------------
  # Fill in base_url, model and api_key (an OpenAI-compatible chat API with tool calls, such as
  # vLLM, llama.cpp's llama-server, Ollama's /v1, or a hosted one), then quit DeerFlow and open it
  # again. More models can be added below in the same form (see DeerFlow's examples that follow).
  - name: default
    display_name: Default model
    use: langchain_openai:ChatOpenAI
    base_url: http://127.0.0.1:8000/v1  # the API's address, up to and including /v1
    model: your-model-name              # the model's name at that address
    api_key: no-key                     # its key (any text when the API needs none)
    request_timeout: 600.0
    max_retries: 2
    supports_vision: false
  # ------------------------------------------------------------------------------------------
"""


def main(src: str, out: str) -> None:
    text = open(src, encoding="utf-8").read()
    lines = text.split("\n")
    models = [i for i, line in enumerate(lines) if line == "models:"]
    bash = [i for i, line in enumerate(lines) if line == "  allow_host_bash: false"]
    events = [i for i, line in enumerate(lines) if line == "run_events:"]
    if len(models) != 1 or len(bash) != 1 or len(events) != 1 or lines[events[0] + 1] != "  backend: memory":
        sys.exit(f"config.example.yaml changed: {len(models)} 'models:' lines, {len(bash)} 'allow_host_bash: false' lines, {len(events)} 'run_events:' lines")
    lines[events[0] + 1] = "  backend: db  # Dopame OS: kept in the SQLite database (README), not in memory"
    lines[bash[0]] = "  allow_host_bash: true  # Dopame OS: see README (runs inside the app's sandbox)"
    lines[models[0]] = MODEL.rstrip("\n")
    result = "\n".join(lines)
    config = yaml.safe_load(result)
    assert config["models"][0]["use"] == "langchain_openai:ChatOpenAI", config["models"]
    assert config["sandbox"]["use"] == "deerflow.sandbox.local:LocalSandboxProvider", config["sandbox"]
    assert config["sandbox"]["allow_host_bash"] is True
    assert config["run_events"]["backend"] == "db" and config["database"]["backend"] == "sqlite"
    open(out, "w", encoding="utf-8").write(result)


if __name__ == "__main__":
    main(*sys.argv[1:])
