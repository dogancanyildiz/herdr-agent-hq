#!/usr/bin/env python3
"""context-mode savings: bytes kept out of agent context, daily series, top tools."""
from __future__ import annotations

import glob
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, home, now_ms

# Same call filter and saved = max(0, produced - returned) as context-mode's own ctx_stats.
CALLS = "tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats'"
# context-mode shows its index and search tools as one row.
INDEX_TOOLS = ("ctx_index", "ctx_search")


def saved(produced: int, returned: int) -> int:
    return max(0, produced - returned)


def read_db(path: str) -> list[tuple]:
    """Rows of (day, tool, calls, produced, returned); read-only, never writes the db."""
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    try:
        return conn.execute(
            "SELECT date(created_at / 1000, 'unixepoch', 'localtime'), tool, COUNT(*),"
            " COALESCE(SUM(sandbox_bytes), 0), COALESCE(SUM(returned_bytes), 0)"
            f" FROM events WHERE {CALLS} GROUP BY 1, 2"
        ).fetchall()
    finally:
        conn.close()


def summarize(rows: list[tuple], days: int = 30, limit: int = 8) -> dict:
    calls = produced = returned = 0
    by_day: dict[str, list[int]] = {}
    by_tool: dict[str, list[int]] = {}
    for day, tool, n, p, r in rows:
        n, p, r = int(n), int(p), int(r)
        calls, produced, returned = calls + n, produced + p, returned + r
        d = by_day.setdefault(day, [0, 0])
        d[0], d[1] = d[0] + p, d[1] + r
        name = "ctx_index + search" if tool in INDEX_TOOLS else tool
        t = by_tool.setdefault(name, [0, 0, 0])
        t[0], t[1], t[2] = t[0] + n, t[1] + p, t[2] + r
    total = saved(produced, returned)
    daily = [{"date": k, "saved": saved(*by_day[k])} for k in sorted(by_day)][-days:]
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
    out = summarize(rows)
    out["summary"]["projects"] = len(dbs) - skipped
    out["summary"]["skipped"] = skipped
    emit({"at": now_ms(), **out})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
