#!/usr/bin/env python3
"""What stands between each repository and its users: CI, PRs ready to merge, runners, the last 24 hours. gh is only read.

argv[1]: JSON [{"name": space, "folders": [path]}], as for projects.py; the ids are the same.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, now_ms, to_epoch_ms
from projects import LANDING, MAX_PROJECTS, WORKERS, Reader, Unread, find_projects, github_slug

DAY = 86_400_000
TOTAL_S = 40
CHECKS = "target{... on Commit{statusCheckRollup{state contexts(first:60){nodes{... on CheckRun{name conclusion} ... on StatusContext{context state}}}}}}"
REPO = """{dev:ref(qualifiedName:"refs/heads/dev"){%s} main:defaultBranchRef{%s}
open:pullRequests(states:OPEN,first:50){nodes{isDraft mergeable statusCheckRollup{state}}}
merged:pullRequests(states:MERGED,first:50,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{mergedAt headRefName}}
releases(first:20,orderBy:{field:CREATED_AT,direction:DESC}){nodes{publishedAt isDraft}}}""" % (CHECKS, CHECKS)
SAFE = re.compile(r"[\w.-]+")
BAD = ("FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "CANCELLED", "ACTION_REQUIRED")


def ci_state(repo: dict) -> dict | None:
    """Where work lands first (dev, else the default branch): its state and the first red check's name. A red default
    branch behind a dev that is not red is told too."""
    states = [s for s in (branch_state(repo, "dev"), branch_state(repo, "main")) if s]
    return next((s for s in states if s["state"] == "fail"), states[0] if states else None)


def branch_state(repo: dict, key: str) -> dict | None:
    roll = ((repo.get(key) or {}).get("target") or {}).get("statusCheckRollup")
    if not roll:
        return None
    state = {"SUCCESS": "ok", "FAILURE": "fail", "ERROR": "fail"}.get(roll["state"], "run")
    red = next((c.get("name") or c.get("context") for c in roll["contexts"]["nodes"] if (c.get("conclusion") or c.get("state")) in BAD), None)
    return {"state": state, "check": red if state == "fail" else None}


def reading(repo: dict, now: int) -> dict:
    def recent(at):
        return (to_epoch_ms(at) or 0) >= now - DAY
    ready = [p for p in repo["open"]["nodes"] if not p["isDraft"] and p["mergeable"] == "MERGEABLE" and (p["statusCheckRollup"] or {}).get("state") == "SUCCESS"]
    return {
        "ci": ci_state(repo), "ready": len(ready),
        "merged": sum(recent(p["mergedAt"]) and p["headRefName"] not in LANDING for p in repo["merged"]["nodes"]),
        "releases": sum(not r["isDraft"] and recent(r["publishedAt"]) for r in repo["releases"]["nodes"]),
    }


def runners(r: Reader, slug: tuple[str, str]) -> dict | None:
    """The repository's own runners and its queue; None when it has none or they may not be read."""
    base = f"repos/{slug[0]}/{slug[1]}/actions"
    try:
        found = r.gh("api", f"{base}/runners?per_page=50")["runners"]
        if not found:
            return None
        waiting = r.gh("api", f"{base}/runs?status=queued&per_page=50")["workflow_runs"]
    except (Unread, KeyError, TypeError):
        return None
    since = [t for t in (to_epoch_ms(w.get("created_at")) for w in waiting) if t]
    return {"list": [{"name": x["name"], "state": "off" if x["status"] != "online" else "busy" if x["busy"] else "idle"} for x in found],
            "queued": len(waiting), "queued_since": min(since) if since else None}


def main() -> None:
    until = time.monotonic() + TOTAL_S
    os.environ.update(GIT_OPTIONAL_LOCKS="0", GH_PROMPT_DISABLED="1")
    try:
        projects = find_projects(json.loads(sys.argv[1]))[:MAX_PROJECTS]
    except (IndexError, ValueError, AttributeError, TypeError):
        return fail("bad spaces argument")
    repos = []
    for p in projects:
        r = Reader(p["root"], until)
        code, url, _ = r.call(["git", "-C", p["root"], "remote", "get-url", "origin"])
        slug = github_slug(url) if code == 0 else None
        if slug and all(SAFE.fullmatch(x) for x in slug):
            repos.append((p, slug, r))
    if not repos:
        return emit({"at": now_ms(), "repos": [], "runners": []})
    query = "query{" + " ".join(f'r{i}:repository(owner:"{s[0]}",name:"{s[1]}"){REPO}' for i, (_, s, _r) in enumerate(repos)) + "}"
    # One repository gh may not see fails the whole call's exit code, yet the others' data is on stdout.
    code, out, err = repos[0][2].call(["gh", "api", "graphql", "-f", f"query={query}"])
    try:
        got = json.loads(out).get("data") or {}
    except ValueError:
        got = {}
    if not got:
        return fail("offline" if re.search(r"error connecting|no such host|dial tcp", err.lower()) else "timeout" if code == 124 else "gh")
    now = now_ms()
    with ThreadPoolExecutor(WORKERS) as pool:
        own = list(pool.map(lambda x: runners(x[2], x[1]), repos))
    rows, machines = [], []
    for i, (p, slug, _) in enumerate(repos):
        head = {"id": hashlib.sha1(p["root"].encode()).hexdigest()[:12], "name": p["name"], "url": f"https://github.com/{slug[0]}/{slug[1]}"}
        rows.append({**head, **reading(got[f"r{i}"], now)} if got.get(f"r{i}") else {**head, "error": "unread"})
        if own[i]:
            machines.append({"repo": p["name"], **own[i]})
    emit({"at": now_ms(), "repos": rows, "runners": machines})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(type(e).__name__)
