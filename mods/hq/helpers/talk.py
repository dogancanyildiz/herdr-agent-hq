#!/usr/bin/env python3
"""What the map cannot see through Herdr: who wrote to whom, which helpers each Claude session runs, when it last did something.

argv[1]: JSON {"terminal address": "Claude session id"}. Only local Claude Code logs are read, only the last hour, and nothing
is written: message text is already on this disk in those logs and goes no further than the caller's memory.
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, home, now_ms, to_epoch_ms

HOUR = 3_600_000
TAIL = 3_000_000  # shortcut: an hour that wrote more than this loses its oldest messages; raise it if lines go missing
QUIET = 30 * 60_000  # a helper that left no "finished" mark and wrote nothing for this long is taken as gone
TEXT = 160
SESSION = re.compile(r"[0-9a-fA-F-]{36}")
MESSAGE = re.compile(r'\s*(?:<pasted_content[^>]*>\s*)?<hc from="?([\w:.-]+)"?>(.*?)(?:</hc>|$)', re.S)


def tail(path: str) -> bytes:
    with open(path, "rb") as f:
        size = f.seek(0, 2)
        f.seek(max(0, size - TAIL))
        data = f.read()
    return data if size <= TAIL else data.partition(b"\n")[2]


def arrived(row: dict) -> str | None:
    """The typed or queued text of a log row; None for tool output, which can quote messages."""
    if row.get("isSidechain") or row.get("isCompactSummary") or "toolUseResult" in row:
        return None
    if row.get("type") == "user":
        content = (row.get("message") or {}).get("content")
    elif row.get("type") == "attachment" and (row.get("attachment") or {}).get("type") == "queued_command":
        content = row["attachment"].get("prompt")
    else:
        return None
    if isinstance(content, list):
        content = next((c.get("text") for c in content if isinstance(c, dict) and c.get("type") == "text"), None)
    return content if isinstance(content, str) else None


def messages(data: bytes, to: str, now: int) -> list[dict]:
    out: list[dict] = []
    for raw in data.split(b"\n"):
        if b"<hc from=" not in raw:
            continue
        try:
            row = json.loads(raw)
        except ValueError:
            continue
        hit = MESSAGE.match(arrived(row) or "") if isinstance(row, dict) else None
        at = to_epoch_ms(row.get("timestamp")) if hit else None
        if not hit or not at or not 0 <= now - at <= HOUR:
            continue
        text = " ".join(hit[2].split())
        # A message that waited in the queue is logged twice.
        if any(m["from"] == hit[1] and m["full"] == text for m in out):
            continue
        out.append({"from": hit[1], "to": to, "at": at, "full": text})
    return [{"from": m["from"], "to": to, "at": m["at"], "text": m["full"][:TEXT], "asks": "?" in re.sub(r"https?://\S+", "", m["full"])} for m in out]


def helpers(folder: str, now: int) -> list[dict]:
    out = []
    for meta in glob.glob(os.path.join(glob.escape(folder), "subagents", "*.meta.json")):
        try:
            log = os.stat(meta[: -len(".meta.json")] + ".jsonl")
            last = int(log.st_mtime * 1000)
            if now - last > HOUR:
                continue
            with open(meta, encoding="utf-8") as f:
                info = json.load(f)
        except (OSError, ValueError):
            continue
        if isinstance(info, dict):
            out.append({"name": str(info.get("description") or info.get("agentType") or "")[:60], "done": bool(info.get("finished")) or now - last > QUIET, "at": last})
    return sorted(out, key=lambda h: (h["done"], -h["at"]))


def read(sessions: dict, root: str, now: int) -> dict:
    out: dict = {"at": now, "messages": [], "agents": {}}
    for address, session in sessions.items():
        if not isinstance(session, str) or not SESSION.fullmatch(session):
            continue
        for path in glob.glob(os.path.join(glob.escape(root), "*", session + ".jsonl"))[:1]:
            try:
                last = int(os.stat(path).st_mtime * 1000)
                data = tail(path) if now - last <= HOUR else b""
            except OSError:
                continue
            own = helpers(path[: -len(".jsonl")], now)
            out["agents"][address] = {"last": max([last, *(h["at"] for h in own)]), "helpers": own}
            out["messages"] += messages(data, address, now)
    out["messages"].sort(key=lambda m: m["at"])
    return out


def main() -> None:
    try:
        sessions = json.loads(sys.argv[1])
        if not isinstance(sessions, dict):
            raise ValueError("argv[1] must be an object")
        emit(read(sessions, os.path.join(home(), ".claude", "projects"), now_ms()))
    except Exception as e:  # one JSON object, always
        fail(str(e)[:200])


if __name__ == "__main__":
    main()
