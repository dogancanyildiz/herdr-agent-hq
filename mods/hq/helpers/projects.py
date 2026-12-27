#!/usr/bin/env python3
"""Raw numbers behind the PROJECTS board, one entry per local git repository. git and gh are only read (no fetch).

argv[1]: JSON [{"name": space, "folders": [path]}]. The scores are computed in projectscore.js.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _common import emit, fail, now_ms, run, to_epoch_ms
from tokens import find_git_root, load_events

DAY = 86_400_000
WEEK = 7 * DAY
SPAN = 14 * DAY
MAX_PROJECTS = 12
WORKERS = 6
PROJECT_S = 35  # one project's limit; two rounds of workers stay under TOTAL_S
TOTAL_S = 80
LANDING = ("main", "master", "dev", "develop")
# "fix: x", "Canvas: fix x", "Revert ..."; a guess from the wording, which the board says.
FIX = re.compile(r"(?:^|[:\]]\s*)(?:hot)?(?:fix(?:e[sd])?|revert(?:s|ed)?)\b", re.I)
QUERY = """query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
open:pullRequests(states:OPEN,first:100){nodes{createdAt}}
merged:pullRequests(states:MERGED,first:100,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor}
nodes{number title mergedAt updatedAt headRefName mergeCommit{oid} commits(first:1){nodes{commit{authoredDate}}} files(first:100){nodes{path}}}}}}"""


class Unread(Exception):
    """A git or gh read failed; the text is the reason code the board words."""


def canonical_root(folder: str | None) -> str | None:
    """The main repository of a folder: every worktree of it gives the same path."""
    root = find_git_root(folder)
    dot = os.path.join(root, ".git") if root else ""
    if not root or os.path.isdir(dot):
        return root
    try:
        with open(dot, encoding="utf-8") as f:
            gitdir = os.path.join(root, f.read().split("gitdir:", 1)[1].strip())
        with open(os.path.join(gitdir, "commondir"), encoding="utf-8") as f:
            common = os.path.realpath(os.path.join(gitdir, f.read().strip()))
    except (OSError, IndexError):
        return root  # a submodule has no commondir: it is its own project
    return os.path.dirname(common) if os.path.basename(common) == ".git" else common


def find_projects(spaces: list[dict]) -> list[dict]:
    found: dict[str, dict] = {}
    for space in spaces:
        name, first = str(space.get("name") or ""), True
        for folder in space.get("folders") or []:
            root = canonical_root(str(folder))
            if not root:
                continue
            # A space's first repository carries the space's name, any other one its own.
            p = found.setdefault(root, {"root": root, "name": name if first and name else os.path.basename(root), "spaces": [], "trees": []})
            first = False
            if name not in p["spaces"]:
                p["spaces"].append(name)
            tree = find_git_root(str(folder))
            if tree not in p["trees"]:
                p["trees"].append(tree)
    return list(found.values())


class Reader:
    """Runs git and gh for one project inside its time limit."""

    def __init__(self, root: str, until: float):
        self.root, self.until = root, until

    def call(self, argv: list[str]) -> tuple[int, str, str]:
        left = self.until - time.monotonic()
        return run(argv, timeout=left) if left > 0 else (124, "", "timeout")

    def git(self, *args: str, at: str | None = None) -> str:
        code, out, _err = self.call(["git", "-c", "core.quotePath=false", "-C", at or self.root, *args])
        if code:
            raise Unread("timeout" if code == 124 else "git")
        return out

    def gh(self, *args: str) -> object:
        code, out, err = self.call(["gh", *args])
        if code:
            low = err.lower()
            raise Unread("missing" if code == 127 else "timeout" if code == 124
                         else "auth" if re.search(r"auth login|not logged|authentication|http 401|bad credentials", low)
                         else "offline" if re.search(r"error connecting|resolve host|no such host|dial tcp|network|i/o timeout", low)
                         else "github")
        try:
            return json.loads(out)
        except json.JSONDecodeError:
            raise Unread("github") from None


def github_slug(url: str) -> tuple[str, str] | None:
    m = re.search(r"(?:^|[@/])github\.com[:/]+([^/\s]+)/([^/\s]+?)(?:\.git)?/?$", url.strip(), re.I)
    return (m.group(1), m.group(2)) if m else None


def ci_runs(r: Reader, slug: tuple[str, str], now: int) -> dict:
    since = time.strftime("%Y-%m-%d", time.gmtime((now - SPAN) / 1000))
    # shortcut: the newest 500 runs; a project with more in 14 days is judged by those.
    runs = r.gh("run", "list", "-R", "/".join(slug), "--limit", "500", "--created", f">={since}", "--json", "status,conclusion")
    ended = [x.get("conclusion") for x in runs if x.get("status") == "completed"]
    done = [c for c in ended if c in ("success", "failure", "timed_out", "startup_failure")]
    return {"ok": done.count("success"), "done": len(done)}


def pull_requests(r: Reader, slug: tuple[str, str], now: int) -> tuple[list[dict], list[int]]:
    """PRs merged in the last 8 weeks, and when each open one was opened."""
    merged, opened, after = [], [], None
    # shortcut: 5 pages, 500 merged PRs in 8 weeks; past that the oldest weeks read low.
    for _ in range(5):
        args = ["api", "graphql", "-f", f"query={QUERY}", "-f", f"owner={slug[0]}", "-f", f"name={slug[1]}"]
        repo = (r.gh(*args, *(["-f", f"after={after}"] if after else [])).get("data") or {}).get("repository")
        if not repo:
            raise Unread("github")
        opened = [to_epoch_ms(n["createdAt"]) for n in repo["open"]["nodes"]]
        nodes = repo["merged"]["nodes"]
        for n in nodes:
            at = to_epoch_ms(n["mergedAt"])
            if at is None or at < now - 8 * WEEK:
                continue
            first = n["commits"]["nodes"]
            merged.append({
                "number": n["number"], "at": at, "head": n["headRefName"], "oid": (n["mergeCommit"] or {}).get("oid"), "title": n["title"] or "",
                "first": to_epoch_ms(first[0]["commit"]["authoredDate"]) if first else None,
                "files": {f["path"] for f in (n["files"] or {}).get("nodes") or []},
            })
        page = repo["merged"]["pageInfo"]
        if not page["hasNextPage"] or not nodes or to_epoch_ms(nodes[-1]["updatedAt"]) < now - 8 * WEEK:
            break
        after = page["endCursor"]
    return merged, opened


def landing_refs(r: Reader) -> list[str]:
    """Where finished work lands, the default branch first (its remote copy, then the local one)."""
    refs = r.git("for-each-ref", "--format=%(refname)%09%(symref)", "refs/heads", "refs/remotes/origin").splitlines()
    pairs = [line.split("\t") for line in refs]
    names = {p[0] for p in pairs}
    head = next((p[1].removeprefix("refs/remotes/origin/") for p in pairs if p[0] == "refs/remotes/origin/HEAD" and p[1]), None)
    return [ref for b in dict.fromkeys([head, *LANDING]) if b for ref in (f"refs/remotes/origin/{b}", f"refs/heads/{b}") if ref in names]


def fix_commits(r: Reader, refs: list[str], now: int) -> list[dict]:
    if not refs:
        return []
    out = r.git("log", f"--since={(now - SPAN) // 1000}", "--no-merges", "--name-only", "--format=%x01%H%x02%ct%x02%s", *refs, "--")
    fixes = []
    for block in out.split("\x01")[1:]:
        head, _, files = block.partition("\n")
        oid, at, subject = head.split("\x02", 2)
        if FIX.search(subject):
            fixes.append({"oid": oid, "at": int(at) * 1000, "files": set(files.split("\n")) - {""}})
    return fixes


def needed_fix(pr: dict, prs: list[dict], commits: list[dict]) -> bool:
    later = [c for c in commits if c["oid"] != pr["oid"]] + [p for p in prs if p["number"] != pr["number"] and FIX.search(p["title"])]
    # A minute of slack: a rebase merge stamps the PR's own commits at the moment it lands.
    return any(pr["at"] + 60_000 < f["at"] <= pr["at"] + 3 * DAY and f["files"] & pr["files"] for f in later)


def old_branches(r: Reader, refs: list[str], merged_heads: set[str], now: int) -> int:
    landed = {name for ref in refs for name in r.git("for-each-ref", f"--merged={ref}", "--format=%(refname)", "refs/heads").splitlines()}
    n = 0
    for line in r.git("for-each-ref", "--format=%(refname)%09%(committerdate:unix)%09%(upstream:track)", "refs/heads").splitlines():
        ref, at, track = line.split("\t")
        # A squash merge leaves the branch unmerged for git; its merged PR or its deleted remote branch tells.
        if ref in landed or ref in refs or track == "[gone]" or ref.removeprefix("refs/heads/") in merged_heads:
            continue
        n += int(at or 0) * 1000 < now - SPAN
    return n


def last_release(r: Reader, refs: list[str]) -> tuple[int | None, int | None]:
    """(when the newest version tag was made, commits on the default branch since), or (None, None)."""
    for line in r.git("for-each-ref", "--sort=-creatordate", "--format=%(refname)%09%(creatordate:unix)", "refs/tags").splitlines():
        ref, at = line.split("\t")
        if not re.match(r"refs/tags/(.*[/@-])?v?\d+\.\d+", ref):
            continue
        branch = refs[0].rsplit("/", 1)[-1] if refs else None
        ahead = [x for x in refs if x in (f"refs/remotes/origin/{branch}", f"refs/heads/{branch}")] or ["HEAD"]
        return int(at) * 1000, int(r.git("rev-list", "--count", "--no-merges", *ahead, "--not", ref).strip())
    return None, None


def token_use(events: list[dict], root: str, now: int) -> dict:
    own = [(e["t"], int(e.get("tokens") or 0)) for e in events if e["root"] == root]
    earlier = [(t, n) for t, n in own if t < now - WEEK]
    # A project younger than five weeks is compared with the weeks it has, at least one.
    weeks = min(4.0, max(1.0, (now - WEEK - min(t for t, _ in earlier)) / WEEK)) if earlier else 0
    return {
        "week": sum(n for t, n in own if t >= now - WEEK),
        "average": round(sum(n for _, n in earlier) / weeks) if earlier else None,
        "span": sum(n for t, n in own if t >= now - SPAN),
    }


def read_project(p: dict, events: list[dict], now: int, total_until: float) -> dict:
    out: dict = {
        "id": hashlib.sha1(p["root"].encode()).hexdigest()[:12], "name": p["name"], "spaces": p["spaces"], "why": {},
        "ci": None, "speed_h": None, "merged": None, "weeks": None, "tokens": None, "order": None, "released_at": None,
    }
    try:
        r = Reader(p["root"], min(total_until, time.monotonic() + PROJECT_S))
        out["tokens"] = token_use(events, p["root"], now)
        prs, opened, refs = None, None, []
        try:
            refs = landing_refs(r)
        except Unread as e:
            out["why"]["git"] = str(e)
        code, url, _err = r.call(["git", "-C", p["root"], "remote", "get-url", "origin"])
        slug = github_slug(url) if code == 0 else None
        if not slug:
            out["why"].update(ci="noGithub", prs="noGithub")
        else:
            try:
                out["ci"] = ci_runs(r, slug, now)
            except Unread as e:
                out["why"]["ci"] = str(e)
            try:
                prs, opened = pull_requests(r, slug, now)
            except Unread as e:
                out["why"]["prs"] = str(e)
        if prs is not None:
            recent = [x for x in prs if x["at"] >= now - SPAN]
            took = [(x["at"] - x["first"]) / 3_600_000 for x in recent if x["first"]]
            out["speed_h"] = round(max(0, statistics.median(took)), 2) if took else None
            out["weeks"] = [sum(now - (i + 1) * WEEK <= x["at"] < now - i * WEEK for x in prs) for i in range(7, -1, -1)]
            out["tokens"]["per_pr"] = round(out["tokens"]["span"] / len(recent)) if recent else None
            try:
                fixes = fix_commits(r, refs, now)
                out["merged"] = {"total": len(recent), "fixed": sum(needed_fix(x, prs, fixes) for x in recent)}
            except Unread as e:
                out["why"]["git"] = str(e)
        if "git" not in out["why"]:
            try:
                out["released_at"], unreleased = last_release(r, refs)
                out["order"] = {
                    "branches": old_branches(r, refs, {x["head"] for x in prs or []}, now),
                    "prs": None if opened is None else sum(t is not None and t < now - 3 * DAY for t in opened),
                    "unreleased": unreleased,
                    "dirty": any(r.git("status", "--porcelain", at=tree).strip() for tree in p["trees"]),
                }
            except Unread as e:
                out["why"]["git"] = str(e)
    except Exception as e:  # one broken project must not take the others down
        out["error"] = type(e).__name__
    return out


def main() -> None:
    until = time.monotonic() + TOTAL_S
    # Read only: no index refresh, no prompt, no object download.
    os.environ.update(GIT_OPTIONAL_LOCKS="0", GIT_TERMINAL_PROMPT="0", GIT_NO_LAZY_FETCH="1", GH_PROMPT_DISABLED="1")
    try:
        projects = find_projects(json.loads(sys.argv[1]))
    except (IndexError, ValueError, AttributeError, TypeError):
        return fail("bad spaces argument")
    now = now_ms()
    shown = projects[:MAX_PROJECTS]
    roots: dict[str, str | None] = {}
    events = []
    for e in load_events(now - 5 * WEEK) if shown else []:
        cwd = e.get("cwd") or ""
        if cwd not in roots:
            roots[cwd] = canonical_root(cwd)
        events.append({"t": e["t"], "tokens": e.get("tokens"), "root": roots[cwd]})
    with ThreadPoolExecutor(WORKERS) as pool:
        out = list(pool.map(lambda p: read_project(p, events, now, until), shown))
    emit({"at": now, "projects": out, "skipped": len(projects) - len(shown)})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
