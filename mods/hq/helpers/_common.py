"""Shared helpers for HQ data collectors. Stdlib only."""
from __future__ import annotations

import glob
import json
import os
import re
import signal
import subprocess
import sys
import time
from typing import Any


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")


def fail(msg: str) -> None:
    emit({"error": msg})
    sys.exit(0)


def now_ms() -> int:
    return int(time.time() * 1000)


def which(name: str) -> str | None:
    paths = os.environ.get("PATH", "").split(os.pathsep)
    for d in paths:
        p = os.path.join(d, name)
        if os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    return None


def run(argv: list[str], timeout: float = 25, input_text: str | None = None, env: dict | None = None) -> tuple[int, str, str]:
    try:
        p = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE if input_text is not None else None,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=env if env is not None else os.environ.copy(),
            start_new_session=True,
        )
    except FileNotFoundError:
        return 127, "", "not found"
    try:
        out, err = p.communicate(input=input_text, timeout=timeout)
        return p.returncode, out or "", err or ""
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except Exception:
            try:
                p.kill()
            except Exception:
                pass
        try:
            out, err = p.communicate(timeout=1)
        except Exception:
            out, err = "", ""
        return 124, out or "", err or "timeout"


def json_lines(text: str) -> list[Any]:
    out = []
    for line in (text or "").splitlines():
        s = line.strip()
        if not s.startswith("{"):
            continue
        try:
            out.append(json.loads(s))
        except json.JSONDecodeError:
            continue
    return out


def first_json(text: str) -> Any | None:
    for line in (text or "").splitlines():
        s = line.strip()
        if not s.startswith("{"):
            continue
        try:
            return json.loads(s)
        except json.JSONDecodeError:
            continue
    # whole stdout may be one JSON blob
    s = (text or "").strip()
    if s.startswith("{") or s.startswith("["):
        try:
            return json.loads(s)
        except json.JSONDecodeError:
            pass
    return None


def to_epoch_ms(value: Any) -> int | None:
    if value is None or value == "" or value == 0:
        return None
    if isinstance(value, (int, float)):
        v = float(value)
        if v <= 0:
            return None
        if v > 1e12:
            return int(v)
        if v > 1e9:
            return int(v * 1000)
        return int(v * 1000)
    try:
        from datetime import datetime

        s = str(value).replace("Z", "+00:00")
        ms = int(datetime.fromisoformat(s).timestamp() * 1000)
        if ms <= 0:
            return None
        return ms
    except Exception:
        return None


def elapsed_forecast(used: float, resets_at: int | None, duration_ms: int | None, now: int) -> tuple[int | None, int | None]:
    """elapsed = % of window passed; forecast = used/elapsed*100 capped at 999.

    Forecast is omitted while elapsed < 10 — early-window ratios are noise.
    """
    if resets_at is None or not duration_ms or duration_ms <= 0:
        return None, None
    remaining = max(0, resets_at - now)
    elapsed = int(round(max(0, min(100, 100 * (1 - remaining / duration_ms)))))
    forecast = None
    if elapsed >= 10 and used is not None:
        forecast = int(min(999, round(float(used) / elapsed * 100)))
    return elapsed, forecast


def home() -> str:
    return os.path.expanduser("~")


def plugin_targets(name: str) -> tuple[set[str], str | None]:
    # Undocumented Skillshare internal file; `plugin list -g` is only the fallback.
    targets: set[str] = set()
    version: str | None = None
    answered = False
    pattern = os.path.join(home(), ".local", "state", "skillshare", "plugins", "*", "state.json")
    for path in glob.glob(pattern):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(data, dict):
            continue
        bindings = data.get("bindings")
        if not isinstance(bindings, dict):
            continue
        answered = True
        plugin = bindings.get(name)
        if not isinstance(plugin, dict):
            continue
        for key, entry in plugin.items():
            if not isinstance(entry, dict) or "applied" not in entry:
                continue
            targets.add(str(key).lower())
            applied = entry.get("applied")
            binding = applied.get("binding") if isinstance(applied, dict) else None
            ver = binding.get("version") if isinstance(binding, dict) else None
            if version is None and isinstance(ver, str) and ver:
                version = ver
    if not answered:
        _code, out, _err = run(["skillshare", "plugin", "list", "-g"], timeout=25)
        for ln in (out or "").splitlines():
            hit = re.match(r"[✓✗].*" + re.escape(name), ln, re.I) or (name.lower() in ln.lower() and "·" in ln)
            if not hit:
                continue
            m = re.search(re.escape(name) + r"\s+(\S+)", ln, re.I)
            if m:
                targets.add(m.group(1).lower())
    return targets, version


def ensure_dir(path: str) -> None:
    os.makedirs(path, exist_ok=True)
