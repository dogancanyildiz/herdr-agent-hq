#!/usr/bin/env python3
"""Newest vX.Y.Z tag on the install's clone, compared with install.json."""
from __future__ import annotations

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, now_ms, run

# git describe --tags --always: "v0.2.0" or "v0.2.0-3-gabc". Anything else is not a release.
_DESCRIBE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)(?:-\d+-g[0-9a-f]+)?$")
_RELEASE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")


def version_tuple(name: str) -> tuple[int, int, int] | None:
    match = _RELEASE.match(name or "")
    if not match:
        return None
    return int(match.group(1)), int(match.group(2)), int(match.group(3))


def base_version(text: str) -> str:
    """v0.2.0-3-gabc -> v0.2.0. A bare hash or a pre-release tag -> ""."""
    match = _DESCRIBE.match((text or "").strip())
    if not match:
        return ""
    return f"v{match.group(1)}.{match.group(2)}.{match.group(3)}"


def is_newer(current: str, latest: str) -> bool:
    have, remote = version_tuple(current), version_tuple(latest)
    return bool(have and remote and remote > have)


def highest_tag(text: str) -> str:
    """Highest tag that is exactly refs/tags/vX.Y.Z. Nested names (refs/tags/release/v9.0.0) are ignored."""
    best: tuple[int, int, int] | None = None
    name = ""
    prefix = "refs/tags/"
    for line in (text or "").splitlines():
        parts = line.split()
        if not parts:
            continue
        ref = parts[-1].strip()
        if not ref.startswith(prefix):
            continue
        tag = ref[len(prefix):]
        ver = version_tuple(tag)
        if ver is not None and (best is None or ver > best):
            best, name = ver, tag
    return name


def git_error(err: str, out: str) -> str:
    lines = (err or out or "git ls-remote").strip().splitlines()
    return (lines[0] if lines else "git ls-remote")[:200]


def install_path() -> str:
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "install.json")


def ls_remote(source: str) -> tuple[int, str, str]:
    # A missing origin or a passphrase prompt must fail the check, not wait.
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    os.environ["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes"
    return run(["git", "-C", source, "ls-remote", "--tags", "--refs", "origin"], timeout=20)


def from_file(path: str) -> dict:
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as fh:
            install = json.load(fh)
    except (OSError, json.JSONDecodeError, UnicodeError):
        return {"current": "", "newer": False, "error": "install.json"}
    if not isinstance(install, dict):
        return {"current": "", "newer": False, "error": "install.json"}
    current = base_version(str(install.get("version") or ""))
    source = install.get("source")
    if not isinstance(source, str) or not source:
        return {"current": current, "newer": False, "error": "install.json"}
    code, out, err = ls_remote(source)
    if code != 0:
        return {"current": current, "newer": False, "error": git_error(err, out)}
    latest = highest_tag(out)
    return {"current": current, "latest": latest, "newer": is_newer(current, latest), "source": source}


def main() -> None:
    result = from_file(install_path())
    if result:
        result = {"at": now_ms(), **result}
    emit(result)


if __name__ == "__main__":
    main()
