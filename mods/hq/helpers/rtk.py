#!/usr/bin/env python3
"""rtk savings summary, top commands, daily series, agent coverage."""
from __future__ import annotations

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, first_json, home, now_ms, run, which


def _is_junk_word(w: str) -> bool:
    if not w or w.startswith("-"):
        return True
    if "/" in w or w.startswith("~"):
        return True
    if re.fullmatch(r"[0-9a-fA-F]{7,}", w):
        return True
    # filename-like (has a dot, not a scoped package @x/y already caught by /)
    if "." in w and w not in ("rtk",):
        return True
    return False


def group_cmd(cmd: str) -> str:
    """Collapse to `rtk <program> <subcommand>` — first two non-junk words after rtk."""
    parts = cmd.split()
    if not parts:
        return cmd
    out = []
    i = 0
    if parts[0] == "rtk":
        out.append("rtk")
        i = 1
    while i < len(parts) and len(out) < 3:
        w = parts[i]
        i += 1
        if _is_junk_word(w):
            continue
        out.append(w)
    return " ".join(out) if out else cmd


def group_commands(cmds: list[dict], limit: int = 8) -> list[dict]:
    """Merge rows by group_cmd; pct = saved/(saved+raw residual) weighted via pct."""
    buckets: dict[str, dict] = {}
    order: list[str] = []
    for c in cmds:
        key = group_cmd(c.get("cmd") or "")
        saved = float(c.get("saved") or 0)
        pct = float(c.get("pct") or 0)
        count = int(c.get("count") or 0)
        # raw ≈ saved / (pct/100); residual raw-saved for weight
        raw = saved / (pct / 100.0) if pct > 0 else saved
        if key not in buckets:
            buckets[key] = {"cmd": key, "count": 0, "saved": 0.0, "raw": 0.0}
            order.append(key)
        b = buckets[key]
        b["count"] += count
        b["saved"] += saved
        b["raw"] += raw
    out = []
    for key in order:
        b = buckets[key]
        pct = round(100.0 * b["saved"] / b["raw"], 1) if b["raw"] > 0 else 0.0
        out.append({"cmd": b["cmd"], "count": b["count"], "saved": b["saved"], "pct": pct})
    out.sort(key=lambda r: -r["saved"])
    return out[:limit]


def parse_commands_text(text: str) -> list[dict]:
    """Parse the 'By Command' table from `rtk gain` text output."""
    cmds = []
    in_table = False
    for line in text.splitlines():
        if "By Command" in line or line.strip().startswith("──") and in_table:
            in_table = "By Command" in line or in_table
            continue
        if not in_table:
            # also accept once we see numbered rows like " 1.  rtk ..."
            if re.match(r"\s*\d+\.\s+rtk\s", line):
                in_table = True
            else:
                continue
        if line.strip().startswith("──") or line.strip().startswith("Recent"):
            if cmds:
                break
            continue
        m = re.match(
            r"\s*\d+\.\s+(\S.*?)\s+(\d+)\s+([\d.]+[KMB]?)\s+([\d.]+)%",
            line,
        )
        if not m:
            # looser: cmd may have spaces truncated with ...
            m = re.match(r"\s*\d+\.\s+(.+?)\s{2,}(\d+)\s+([\d.,]+[KMB]?)\s+([\d.]+)%", line)
        if not m:
            continue
        cmd, count, saved_s, pct_s = m.group(1).strip(), int(m.group(2)), m.group(3), m.group(4)
        cmds.append({"cmd": cmd, "count": count, "saved": _num(saved_s), "pct": float(pct_s)})
        if len(cmds) >= 40:
            break
    return group_commands(cmds)


def _num(s: str) -> float:
    s = s.replace(",", "").strip()
    mult = 1.0
    if s.endswith("M"):
        mult, s = 1e6, s[:-1]
    elif s.endswith("K"):
        mult, s = 1e3, s[:-1]
    elif s.endswith("B"):
        mult, s = 1e9, s[:-1]
    try:
        return float(s) * mult
    except ValueError:
        return 0.0

def coverage_level(present: bool, partial_hint: bool = False) -> str:
    if not present:
        return "none"
    return "partial" if partial_hint else "full"


def file_has(path: str, needle: str | None = None) -> bool:
    if not os.path.exists(path):
        return False
    if needle is None:
        return True
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return needle in f.read()
    except OSError:
        return False


def ponytail_agents_from_plugin() -> set[str]:
    """Agents where skillshare reports ponytail installed (text list)."""
    code, out, _ = run(["skillshare", "plugin", "list", "-g"], timeout=60)
    agents = set()
    if code != 0 and not out:
        return agents
    # lines like: ✓ ponytail  claude · ...
    for line in out.splitlines():
        if "ponytail" not in line.lower():
            continue
        m = re.search(r"ponytail\s+(\S+)", line, re.I)
        if m:
            agents.add(m.group(1).lower())
    return agents


def build_coverage() -> list[dict]:
    h = home()
    rtk = {
        "Claude Code": file_has(os.path.join(h, ".claude", "settings.json"), "rtk"),
        "Codex": file_has(os.path.join(h, ".codex", "hooks.json"), "rtk"),
        "Cursor": file_has(os.path.join(h, ".cursor", "hooks.json"), "rtk"),
        "Copilot CLI": file_has(os.path.join(h, ".copilot", "hooks", "rtk-rewrite.json")),
        "Antigravity": os.path.exists(os.path.join(h, ".gemini", "config", "plugins", "rtk")),
        "opencode": False,
    }
    # opencode plugin dir may contain rtk
    oc = os.path.join(h, ".config", "opencode", "plugins")
    if os.path.isdir(oc):
        for name in os.listdir(oc):
            if "rtk" in name.lower():
                rtk["opencode"] = True
                break
        # also scan opencode.json
        for conf in ("opencode.json", "config.json"):
            if file_has(os.path.join(h, ".config", "opencode", conf), "rtk"):
                rtk["opencode"] = True

    pony_set = ponytail_agents_from_plugin()
    # cursor hooks may also mention ponytail
    cursor_pony = file_has(os.path.join(h, ".cursor", "hooks.json"), "ponytail")

    def pony(agent_key: str, label: str) -> str:
        keys = {agent_key, label.lower().replace(" ", "")}
        if label == "Claude Code":
            keys |= {"claude"}
        if label == "Copilot CLI":
            keys |= {"copilot"}
        if label == "Antigravity":
            keys |= {"antigravity", "antigravity-cli"}
        if any(k in pony_set for k in keys):
            return "full"
        if label == "Cursor" and cursor_pony:
            return "partial"
        if label == "Antigravity" and ("antigravity-cli" in pony_set):
            return "partial"
        return "none"

    order = ["Claude Code", "Codex", "Copilot CLI", "Cursor", "Antigravity", "opencode"]
    keys = {
        "Claude Code": "claude",
        "Codex": "codex",
        "Copilot CLI": "copilot",
        "Cursor": "cursor",
        "Antigravity": "antigravity",
        "opencode": "opencode",
    }
    return [
        {
            "agent": name,
            "rtk": coverage_level(rtk[name]),
            "ponytail": pony(keys[name], name),
        }
        for name in order
    ]


def main() -> None:
    now = now_ms()
    if not which("rtk"):
        fail("rtk not installed")
    code, out, err = run(["rtk", "gain", "-f", "json", "-d"], timeout=30)
    data = first_json(out)
    if not data or "summary" not in data:
        fail(err.strip() or "rtk gain failed")
    summary = data["summary"]
    # drop total_time_ms if present; fixture shape
    summary_out = {
        "total_commands": summary.get("total_commands", 0),
        "total_input": summary.get("total_input", 0),
        "total_output": summary.get("total_output", 0),
        "total_saved": summary.get("total_saved", 0),
        "avg_savings_pct": summary.get("avg_savings_pct", 0),
        "avg_time_ms": summary.get("avg_time_ms", 0),
        "oversized_excluded": summary.get("oversized_excluded", 0),
    }
    daily_in = data.get("daily") or []
    daily = [{"date": d.get("date"), "saved": int(d.get("saved_tokens") or d.get("saved") or 0)} for d in daily_in]
    # last 30
    daily = daily[-30:]

    code_t, text, _ = run(["rtk", "gain"], timeout=30)
    commands = parse_commands_text(text) if code_t == 0 or text else []

    emit({
        "at": now,
        "summary": summary_out,
        "commands": commands,
        "daily": daily,
        "coverage": build_coverage(),
    })


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
