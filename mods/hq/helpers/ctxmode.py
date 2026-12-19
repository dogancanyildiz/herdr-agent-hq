#!/usr/bin/env python3
"""context-mode savings: bytes kept out of agent context, daily series, top tools."""
from __future__ import annotations

import glob
import os
import pathlib
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, home, now_ms

# Same call filter as context-mode's own ctx_stats.
CALLS = "tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats'"
# context-mode shows its index and search tools as one row.
INDEX_TOOLS = ("ctx_index", "ctx_search")


def saved(produced: int, returned: int) -> int:
    return max(0, produced - returned)


def read_db(path: str) -> list[tuple]:
    """Rows of (day, tool, session, calls, produced, returned); opened read-only."""
    conn = sqlite3.connect(pathlib.Path(path).as_uri() + "?mode=ro", uri=True, timeout=5)
    try:
        rows = conn.execute(
            "SELECT date(created_at / 1000, 'unixepoch', 'localtime'), tool,"
            " session_id || char(31) || agent || char(31) || COALESCE(subagent, ''), COUNT(*),"
            " COALESCE(SUM(sandbox_bytes), 0), COALESCE(SUM(returned_bytes), 0)"
            f" FROM events WHERE {CALLS} GROUP BY 1, 2, 3"
        ).fetchall()
    finally:
        conn.close()
    # Session ids are per project db; keep two dbs' sessions apart.
    return [(d, t, f"{path}\x1f{s}", n, p, r) for d, t, s, n, p, r in rows]


def summarize(rows: list[tuple], days: int = 30, limit: int = 8) -> dict:
    """Like ctx_stats: the total clamps each (session, agent, subagent) group at 0, tools clamp per
    tool; the daily curve clamps per group and local day. A search-only session cannot cancel another's savings."""
    calls = produced = returned = 0
    by_session: dict[str, list[int]] = {}
    by_day_session: dict[tuple[str, str], list[int]] = {}
    by_tool: dict[str, list[int]] = {}
    for day, tool, session, n, p, r in rows:
        n, p, r = int(n), int(p), int(r)
        calls, produced, returned = calls + n, produced + p, returned + r
        for acc in (by_session.setdefault(session, [0, 0]), by_day_session.setdefault((day, session), [0, 0])):
            acc[0], acc[1] = acc[0] + p, acc[1] + r
        name = "ctx_index + search" if tool in INDEX_TOOLS else tool
        t = by_tool.setdefault(name, [0, 0, 0])
        t[0], t[1], t[2] = t[0] + n, t[1] + p, t[2] + r
    total = sum(saved(p, r) for p, r in by_session.values())
    by_day: dict[str, int] = {}
    for (day, _), (p, r) in by_day_session.items():
        by_day[day] = by_day.get(day, 0) + saved(p, r)
    daily = [{"date": k, "saved": by_day[k]} for k in sorted(by_day)][-days:]
    tools = [
        {"tool": k, "count": n, "saved": saved(p, r), "pct": round(100.0 * saved(p, r) / p, 1) if p else 0.0}
        for k, (n, p, r) in by_tool.items()
    ]
    tools = sorted((x for x in tools if x["saved"] > 0), key=lambda x: -x["saved"])[:limit]
    return {
        "summary": {
            "calls": calls,
            "produced": produced,
            "returned": returned,
            "saved": total,
            "pct": round(100.0 * total / produced, 1) if produced else 0.0,
        },
        "daily": daily,
        "tools": tools,
    }


def main() -> None:
    root = os.path.join(home(), ".context-mode", "projects")
    if not os.path.isdir(root):
        fail("context-mode not installed")
    rows: list[tuple] = []
    dbs = glob.glob(os.path.join(root, "*", "context.db"))
    skipped = 0
    for path in dbs:
        try:
            rows.extend(read_db(path))
        except sqlite3.Error:
            skipped += 1  # locked, corrupt or an older schema: count it, keep the rest
    if dbs and skipped == len(dbs):
        fail("context-mode data unreadable")  # e.g. a schema change: an error, not a false zero
    out = summarize(rows)
    out["summary"]["projects"] = len(dbs) - skipped
    out["summary"]["skipped"] = skipped
    emit({"at": now_ms(), **out})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
