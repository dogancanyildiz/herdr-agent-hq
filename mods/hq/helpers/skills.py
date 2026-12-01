#!/usr/bin/env python3
"""Skillshare status → hq.skills fixture shape. Unknown fields left empty."""
from __future__ import annotations

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, first_json, home, now_ms, run, which

def run_json(argv: list[str], timeout: float = 25):
    code, out, err = run(argv, timeout=timeout)
    data = first_json(out)
    return code, data, out, err


def parse_log_jsonl(text: str, now: int | None = None) -> tuple[int | None, list[dict]]:
    """From `skillshare log --json`: last_sync ms + today's log rows."""
    from datetime import datetime

    last_sync: int | None = None
    log_rows: list[dict] = []
    if now is not None:
        today = datetime.fromtimestamp(now / 1000).astimezone().date()
    else:
        today = datetime.now().astimezone().date()
    for line in (text or "").splitlines():
        s = line.strip()
        if not s.startswith("{"):
            continue
        try:
            obj = json.loads(s)
        except json.JSONDecodeError:
            continue
        if not isinstance(obj, dict):
            continue
        ts = obj.get("ts")
        cmd = obj.get("cmd") or ""
        status = obj.get("status") or ""
        ms = obj.get("ms")
        try:
            at_ms = int(datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp() * 1000)
        except Exception:
            at_ms = None
        day = None
        if at_ms is not None:
            day = datetime.fromtimestamp(at_ms / 1000).astimezone().date()
        if cmd == "sync" and status == "ok" and at_ms is not None:
            if last_sync is None or at_ms > last_sync:
                last_sync = at_ms
        if day == today and at_ms is not None:
            text_bits = [cmd]
            if status:
                text_bits.append(status)
            if ms is not None:
                text_bits.append(f"{ms}ms")
            log_rows.append({"at": at_ms, "text": " · ".join(text_bits), "kind": cmd})
    log_rows = log_rows[:12]
    return last_sync, log_rows
def parse_trash(text: str) -> dict:
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.strip().startswith("!") and "Update available" not in ln]
    # header "Trash" then entries
    count = 0
    started = False
    for ln in lines:
        if ln.strip().lower() == "trash":
            started = True
            continue
        if started and not ln.startswith("Usage") and not ln.startswith("✗"):
            # entry lines are indented name + size
            if re.match(r"\s+\S+", ln):
                count += 1
    return {"count": count, "days": 7}


def coverage_file(path: str, needle: str | None = None) -> str:
    if not os.path.exists(path):
        return "none"
    if needle is None:
        return "full"
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return "full" if needle in f.read() else "none"
    except OSError:
        return "none"


def main() -> None:
    now = now_ms()
    if not which("skillshare"):
        fail("skillshare not installed")

    code, status, raw, err = run_json(["skillshare", "status", "--json"], timeout=30)
    if not status:
        fail(err.strip() or "skillshare status failed")

    _, listed, _, _ = run_json(["skillshare", "list", "--json"], timeout=20)
    skills_list = listed if isinstance(listed, list) else []

    # plugins: text is more reliable than schema-shifting JSON
    code_p, plug_out, plug_err = run(["skillshare", "plugin", "list", "-g"], timeout=25)
    pony_targets = set()
    seen_plugins = set()
    for ln in plug_out.splitlines():
        if re.match(r"[✓✗].*ponytail", ln) or ("ponytail" in ln.lower() and "·" in ln):
            seen_plugins.add("ponytail")
            m = re.search(r"ponytail\s+(\S+)", ln, re.I)
            if m:
                pony_targets.add(m.group(1).lower())

    code_t, trash_out, _ = run(["skillshare", "trash", "list"], timeout=15)
    trash = parse_trash(trash_out) if trash_out else {"count": 0, "days": 7}

    cli_ver = None
    latest = None
    code_v, ver_out, ver_err = run(["skillshare", "--version"], timeout=8)
    m = re.search(r"(\d+\.\d+\.\d+)", ver_out + ver_err)
    if m:
        cli_ver = m.group(1)
    blob = "\n".join([raw or "", err or "", plug_out or "", plug_err or "", ver_out or "", ver_err or ""])
    m2 = re.search(r"Update available:\s*([\d.]+)\s*->\s*([\d.]+)", blob)
    if m2:
        cli_ver = cli_ver or m2.group(1)
        latest = m2.group(2)

    _, log_out, _ = run(
        ["skillshare", "log", "--json", "--tail", "40", "-g", "--no-tui"],
        timeout=15,
    )
    last_sync, log_rows = parse_log_jsonl(log_out, now)
    targets_in = status.get("targets") or []
    targets = []
    for t in targets_in:
        name = t.get("name")
        if not name:
            continue
        synced = t.get("status") in ("merged", "synced", "ok", "linked") or bool(t.get("synced_count"))
        targets.append({
            "name": name,
            "synced": bool(synced),
            "skills": int(t.get("synced_count") or status.get("skill_count") or 0),
        })

    # context via analyze --json -g
    context = []
    code_a, analyze, _, _ = run_json(["skillshare", "analyze", "--json", "-g"], timeout=35)
    if isinstance(analyze, dict):
        rows = analyze.get("targets") or []
        claude = next((r for r in rows if r.get("name") == "claude"), None)
        others_always = others_demand = 0
        n_other = 0
        for r in rows:
            if r.get("name") == "claude":
                continue
            others_always += int((r.get("always_loaded") or {}).get("estimated_tokens") or 0)
            others_demand += int((r.get("on_demand_max") or {}).get("estimated_tokens") or 0)
            n_other += 1
        if claude:
            context.append({
                "provider": "claude", "loading": "always",
                "tokens": int((claude.get("always_loaded") or {}).get("estimated_tokens") or 0),
            })
            context.append({
                "provider": "claude", "loading": "on_demand",
                "tokens": int((claude.get("on_demand_max") or {}).get("estimated_tokens") or 0),
            })
        if n_other:
            context.append({"provider": "other", "loading": "always", "tokens": others_always // n_other})
            context.append({"provider": "other", "loading": "on_demand", "tokens": others_demand // n_other})

    h = home()
    def matrix_row(agent: str, target_key: str, hooks_path: str | None, hooks_needle: str) -> dict:
        tgt = next((t for t in targets if t["name"] == target_key), None)
        skills = "full" if tgt and tgt["synced"] else ("partial" if tgt else "none")
        rtk = coverage_file(hooks_path, hooks_needle) if hooks_path else "none"
        hooks = rtk if hooks_path and os.path.exists(hooks_path) else "none"
        if hooks_path and os.path.exists(hooks_path) and hooks == "none":
            hooks = "partial"
        pony = "full" if target_key in pony_targets or target_key.replace("-cli", "") in pony_targets else "none"
        if agent == "Cursor" and coverage_file(os.path.join(h, ".cursor", "hooks.json"), "ponytail") == "full":
            pony = "partial" if pony == "none" else pony
        if agent == "Antigravity" and "antigravity-cli" in pony_targets and pony == "none":
            pony = "partial"
        return {"agent": agent, "skills": skills, "ponytail": pony, "rtk": rtk, "hooks": hooks}

    matrix = [
        matrix_row("Claude Code", "claude", os.path.join(h, ".claude", "settings.json"), "rtk"),
        matrix_row("Codex", "codex", os.path.join(h, ".codex", "hooks.json"), "rtk"),
        matrix_row("Copilot CLI", "copilot", os.path.join(h, ".copilot", "hooks", "rtk-rewrite.json"), None),
        matrix_row("Cursor", "cursor", os.path.join(h, ".cursor", "hooks.json"), "rtk"),
        matrix_row("Antigravity", "antigravity", os.path.join(h, ".gemini", "config", "plugins", "rtk"), None),
        matrix_row("opencode", "opencode", None, None),
    ]
    # fix copilot/antigravity rtk when path exists
    for row in matrix:
        if row["agent"] == "Copilot CLI" and os.path.exists(os.path.join(h, ".copilot", "hooks", "rtk-rewrite.json")):
            row["rtk"] = "full"
            row["hooks"] = "full"
        if row["agent"] == "Antigravity" and os.path.exists(os.path.join(h, ".gemini", "config", "plugins", "rtk")):
            row["rtk"] = "full"

    library = []
    for s in skills_list:
        if not isinstance(s, dict) or not s.get("name"):
            continue
        src = "github" if "github" in str(s.get("source") or s.get("type") or "") else "local"
        library.append({
            "name": s["name"],
            "kind": s.get("kind") or "skill",
            "source": src,
            "reach_count": len(targets) if targets else None, "reach_type": "targets",
        })
    if seen_plugins:
        library.append({
            "name": "ponytail",
            "kind": "plugin",
            "source": "github",
            "reach_count": len(pony_targets) if pony_targets else None, "reach_type": "targets",
        })

    out = {
        "at": now,
        "version": {"cli": cli_ver or "", "latest": latest or cli_ver or ""},
        "source": {
            "skills": int(status.get("skill_count") or len(skills_list) or 0),
            "plugins": len(seen_plugins),
        },
        "last_sync": last_sync,
        "targets": targets,
        "matrix": matrix,
        "context": context,
        "library": library,
        "log": log_rows,
        "trash": trash,
    }
    emit(out)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
