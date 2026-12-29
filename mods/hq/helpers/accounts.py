"""Second accounts of a CLI: shell aliases that start it with another home or config folder.
`agy2='HOME=~/.agy2 agy'` is the account "agy:agy2". Variable values may be secrets: they never leave the helpers.
shortcut: aliases with plain values only; functions, wrapper scripts and $(...) are not seen, add them when one is in use."""
from __future__ import annotations

import os
import re
import shlex

from _common import home, run

# The variables that point each CLI at another sign-in; any other one (a proxy, a debug flag) is the same account.
OWN = {
    "claude": re.compile(r"HOME|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN"),
    "codex": re.compile(r"HOME|CODEX_HOME"),
    "agy": re.compile(r"HOME|(AGY|ANTIGRAVITY|GEMINI)_\w*(HOME|CONFIG_DIR|PROFILE)"),
    "copilot": re.compile(r"HOME|XDG_CONFIG_HOME|COPILOT_HOME|GH_CONFIG_DIR|COPILOT_GITHUB_TOKEN|GH_TOKEN|GITHUB_TOKEN"),
}
SKIP = {"env", "export", "command", "exec", "noglob", "nocorrect", "&&", ""}


def shell() -> str:
    return os.environ.get("SHELL") or "/bin/zsh"


def parse_aliases(text: str) -> list[dict]:
    """[{ id, base, alias, env }], one per CLI and place: a second alias of the same account is left out."""
    defaults = {os.path.realpath(p) for p in [home(), *(os.path.join(home(), d) for d in (".claude", ".codex", ".copilot", ".gemini"))]}
    found, places = [], set()
    for line in text.splitlines():
        try:
            words = shlex.split(line)
            if words[:1] == ["alias"]:  # bash prints the word, zsh does not
                words = words[1:]
            name, eq, body = words[0].partition("=") if len(words) == 1 else ("", "", "")
            parts = shlex.split(body)
        except ValueError:
            continue
        if not eq or not re.fullmatch(r"\w[\w.-]*", name):
            continue
        env, base = {}, None
        for word in parts:
            word = word.rstrip(";")
            m = re.fullmatch(r"([A-Za-z_]\w*)=(.*)", word, re.S)
            if m:
                env[m.group(1)] = os.path.expanduser(os.path.expandvars(m.group(2)))
            elif word not in SKIP:
                base = os.path.basename(word)
                break
        if base not in OWN or any("$" in v or "`" in v for v in env.values()):
            continue
        own = tuple(sorted((k, v) for k, v in env.items() if OWN[base].fullmatch(k) and v and v != os.environ.get(k) and os.path.realpath(v) not in defaults))
        if not own or (base, own) in places:
            continue
        places.add((base, own))
        found.append({"id": f"{base}:{name}", "base": base, "alias": name, "env": env})
    return found


def accounts() -> list[dict]:
    # Interactive: aliases live in .zshrc or .bashrc. The newline ends whatever those files printed.
    _code, out, _err = run([shell(), "-ic", "echo; alias"], timeout=10, input_text="")
    return parse_aliases(out)


def public(found: list[dict]) -> list[dict]:
    """What the views get: how to start each one, without its variables."""
    return [{"id": a["id"], "base": a["base"], "alias": a["alias"], "run": [shell(), "-ic", a["alias"]]} for a in found]


def log_root(base: str, env: dict) -> str | None:
    """Where this account's CLI keeps its session logs."""
    top = env.get("HOME") or home()
    if base == "claude":
        return os.path.join(env.get("CLAUDE_CONFIG_DIR") or os.path.join(top, ".claude"), "projects")
    if base == "codex":
        return os.path.join(env.get("CODEX_HOME") or os.path.join(top, ".codex"), "sessions")
    return os.path.join(top, ".gemini", "antigravity-cli") if base == "agy" else None
