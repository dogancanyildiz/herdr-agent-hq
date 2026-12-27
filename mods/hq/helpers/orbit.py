#!/usr/bin/env python3
"""Open Orbit tasks that are due, over its MCP endpoint, with a read-only key. Titles and dates only.

The key lives in the macOS keychain, never in a file, an argument or the output. Its account is the endpoint:
  security add-generic-password -s hq-orbit -a https://<orbit>/mcp -w
"""
from __future__ import annotations

import datetime
import json
import os
import re
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, now_ms, run

PAGES = 20  # shortcut: the newest 2000 tasks; Orbit has no due-date filter, so ask it for one when that is passed


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args):
        return None  # the key goes to the saved address only


def account() -> tuple[str, str] | None:
    code, out, _ = run(["security", "find-generic-password", "-s", "hq-orbit"], timeout=10)
    m = re.search(r'"acct"<blob>="(https://[^"\s]+)"', out) if code == 0 else None
    if not m:
        return None
    code, key, _ = run(["security", "find-generic-password", "-s", "hq-orbit", "-a", m.group(1), "-w"], timeout=10)
    return (m.group(1), key.strip()) if code == 0 and key.strip() else None


class Orbit:
    def __init__(self, url: str, key: str):
        self.url, self.key, self.session, self.n = url, key, None, 0
        self.open = urllib.request.build_opener(NoRedirect).open

    def post(self, method: str, params: dict, reply: bool = True):
        self.n += 1
        head = {"Authorization": f"Bearer {self.key}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "User-Agent": "agent-hq"}
        if self.session:
            head["Mcp-Session-Id"] = self.session
        if method != "initialize":
            head["MCP-Protocol-Version"] = "2025-06-18"
        body = {"jsonrpc": "2.0", "method": method, "params": params, **({"id": self.n} if reply else {})}
        with self.open(urllib.request.Request(self.url, json.dumps(body).encode(), head), timeout=15) as res:
            self.session = res.headers.get("Mcp-Session-Id") or self.session
            text = res.read().decode("utf-8")
            if not reply:
                return None
            if "event-stream" in (res.headers.get("Content-Type") or ""):
                events = [json.loads(line[5:]) for line in text.splitlines() if line.startswith("data:") and line[5:].strip()]
                msg = next(e for e in events if e.get("id") == self.n)
            else:
                msg = json.loads(text)
        if "error" in msg:
            raise ValueError("refused")
        return msg["result"]

    def tasks(self):
        self.post("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "agent-hq", "version": "1"}})
        self.post("notifications/initialized", {}, reply=False)
        cursor = None
        for _ in range(PAGES):
            got = self.post("tools/call", {"name": "list_tasks", "arguments": {"limit": 100, **({"cursor": cursor} if cursor else {})}})
            if got.get("isError"):
                raise ValueError("refused")
            page = got.get("structuredContent") or json.loads(got["content"][0]["text"])
            yield from page["items"]
            cursor = page.get("next_cursor")
            if not cursor:
                return


def due_day(at: str) -> str:
    """The local day of a due date, given as a day or as a moment."""
    if len(at) == 10:
        return at
    return datetime.datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d")


def due_tasks(tasks, today: str) -> list[dict]:
    rows = [{"id": x.get("identifier") or "", "title": x.get("title") or "", "due": due_day(x["due_at"]), "url": x.get("url") or ""}
            for x in tasks if x.get("due_at") and not x.get("completed_at") and due_day(x["due_at"]) <= today]
    return sorted(rows, key=lambda x: x["due"])


def main() -> None:
    found = account()
    if not found:
        return emit({"at": now_ms(), "off": True})
    try:
        emit({"at": now_ms(), "tasks": due_tasks(Orbit(*found).tasks(), datetime.date.today().isoformat())})
    except urllib.error.HTTPError as e:
        fail("auth" if e.code in (401, 403) else "http")
    except OSError:
        fail("offline")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(type(e).__name__)  # never the message: it could quote the request
