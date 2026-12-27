"""projects.py against throwaway git repositories and a fake gh: no network, no real gh, no real home."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import projects as mod  # noqa: E402

NOW = int(time.time())
DAY = 86_400
FAKE_GH = """#!/bin/sh
echo "$@" >> "$FAKE/calls"
if [ -f "$FAKE/fail" ]; then cat "$FAKE/fail" >&2; exit 1; fi
if [ "$1" = run ]; then cat "$FAKE/runs"; else cat "$FAKE/prs"; fi
"""


def iso(ago_s: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(NOW - ago_s))


def pr(number: int, merged: float, hours: float, files: list[str], title: str = "Work", head: str = "x") -> dict:
    return {"number": number, "title": title, "mergedAt": iso(merged), "updatedAt": iso(merged), "headRefName": head, "mergeCommit": {"oid": f"m{number}"},
            "commits": {"nodes": [{"commit": {"authoredDate": iso(merged + hours * 3600)}}]}, "files": {"nodes": [{"path": f} for f in files]}}


class Projects(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = os.path.realpath(tmp.name)
        for d in ("bin", "home/.cache/hq", "fake"):
            os.makedirs(os.path.join(self.tmp, d))
        gh = os.path.join(self.tmp, "bin", "gh")
        with open(gh, "w") as f:
            f.write(FAKE_GH)
        os.chmod(gh, 0o755)
        self.env = {"PATH": f"{self.tmp}/bin:{os.environ['PATH']}", "HOME": f"{self.tmp}/home", "FAKE": f"{self.tmp}/fake",
                    "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null"}
        self.write("fake/runs", json.dumps([{"status": "completed", "conclusion": c} for c in ("success", "success", "failure", "cancelled", "skipped")] + [{"status": "in_progress", "conclusion": ""}]))
        self.answer([], [])

    def write(self, name: str, text: str) -> None:
        with open(os.path.join(self.tmp, name), "w") as f:
            f.write(text)

    def answer(self, merged: list[dict], opened: list[float]) -> None:
        self.write("fake/prs", json.dumps({"data": {"repository": {"open": {"nodes": [{"createdAt": iso(s)} for s in opened]},
                                                                  "merged": {"pageInfo": {"hasNextPage": False, "endCursor": None}, "nodes": merged}}}}))

    def git(self, repo: str, *args: str, ago: float = 0) -> None:
        when = f"{NOW - int(ago)} +0000"
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-C", os.path.join(self.tmp, repo), *args], check=True, capture_output=True,
                       env={**self.env, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when})

    def commit(self, repo: str, file: str, subject: str, ago: float) -> None:
        self.write(f"{repo}/{file}", subject)
        self.git(repo, "add", ".")
        self.git(repo, "commit", "-m", subject, ago=ago)

    def repo(self, name: str, remote: str | None = "git@github.com:acme/shop.git") -> None:
        os.makedirs(os.path.join(self.tmp, name))
        self.git(name, "init", "-b", "main")
        self.commit(name, "a.txt", "start", 40 * DAY)
        if remote:
            self.git(name, "remote", "add", "origin", remote)

    def collect(self, *spaces: tuple[str, list[str]]) -> dict:
        arg = json.dumps([{"name": n, "folders": [os.path.join(self.tmp, f) for f in folders]} for n, folders in spaces])
        done = subprocess.run([sys.executable, "-I", os.path.join(HERE, "projects.py"), arg], env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(len(done.stdout.strip().splitlines()), 1, done.stderr)
        return json.loads(done.stdout)

    def test_reads_every_number(self):
        self.repo("shop")
        self.git("shop", "tag", "-a", "v1.0.0", "-m", "x", ago=20 * DAY)
        self.commit("shop", "b.txt", "Shop: fix the cart", 4 * DAY)
        self.git("shop", "branch", "landed")
        for name in ("stale", "squashed"):
            self.git("shop", "checkout", "-b", name, "main")
            self.commit("shop", f"{name}.txt", name, 20 * DAY)
        self.git("shop", "checkout", "-b", "young", "main")
        self.commit("shop", "y.txt", "young", DAY)
        self.git("shop", "checkout", "main")
        self.git("shop", "worktree", "add", os.path.join(self.tmp, "wt"), "young")
        self.write("wt/new.txt", "x")
        # 1 was fixed by the commit above, 3 by PR 4; 2 shares no file; 5 is older than 14 days.
        self.answer([pr(1, 5 * DAY, 2, ["b.txt"]), pr(2, 5 * DAY, 4, ["z.txt"]), pr(3, 3 * DAY, 30, ["c.txt"]), pr(4, 2 * DAY, 6, ["c.txt"], "Revert c"),
                     pr(5, 20 * DAY, 1, ["b.txt"], head="squashed")], [4 * DAY, DAY])
        event = {"provider": "claude", "cwd": f"{self.tmp}/wt"}
        self.write("home/.cache/hq/tokens_events.jsonl", "".join(json.dumps({**event, "t": (NOW - d * DAY) * 1000, "tokens": n}) + "\n" for d, n in ((1, 300), (10, 100), (27, 200), (50, 9999))))
        got = self.collect(("Shop", ["shop"]), ("Shop side", ["wt"]))
        self.assertEqual(got["skipped"], 0)
        [p] = got["projects"]
        self.assertNotIn("error", p)
        self.assertEqual((p["name"], p["spaces"], p["why"]), ("Shop", ["Shop", "Shop side"], {}))
        self.assertEqual(p["ci"], {"ok": 2, "done": 3})
        self.assertEqual(p["speed_h"], 5)
        self.assertEqual(p["merged"], {"total": 4, "fixed": 2})
        self.assertEqual(p["weeks"], [0, 0, 0, 0, 0, 1, 0, 4])
        self.assertEqual(p["tokens"]["week"], 300)
        self.assertAlmostEqual(p["tokens"]["average"], 300 / (20 / 7), delta=1)
        self.assertEqual(p["tokens"]["per_pr"], 100)
        self.assertEqual(p["order"], {"branches": 1, "prs": 1, "unreleased": 1, "dirty": True})
        self.assertEqual(p["released_at"], (NOW - 20 * DAY) * 1000)
        self.assertNotIn(self.tmp, json.dumps(got))
        with open(f"{self.tmp}/fake/calls") as f:
            self.assertEqual(sorted({line.split()[0] for line in f if line.startswith(("api", "run"))}), ["api", "run"])

    def test_a_deleted_worktree_still_counts_for_its_project(self):
        self.repo("shop", remote=None)
        self.git("shop", "worktree", "add", os.path.join(self.tmp, "wt"), "-b", "x")
        self.write("home/.cache/hq/tokens_events.jsonl", json.dumps({"provider": "claude", "cwd": f"{self.tmp}/wt", "t": (NOW - DAY) * 1000, "tokens": 300}) + "\n")
        code = f"import sys; sys.path.insert(0, {HERE!r}); import tokens; print(tokens.known_roots([{self.tmp + '/wt'!r}]))"
        subprocess.run([sys.executable, "-I", "-c", code], env=self.env, check=True, capture_output=True)
        self.git("shop", "worktree", "remove", os.path.join(self.tmp, "wt"))
        [p] = self.collect(("Shop", ["shop"]))["projects"]
        self.assertEqual(p["tokens"]["week"], 300)

    def test_two_repositories_in_one_space_are_marked(self):
        for name in ("a", "b", "c"):
            self.repo(name, remote=None)
        got = self.collect(("Dev", ["a", "b"]), ("C", ["c"]))["projects"]
        self.assertEqual([p["mixed"] for p in got], [True, True, False])

    def test_every_page_is_read_and_release_prs_are_not_counted(self):
        pages = [{"open": {"nodes": []}, "merged": {"pageInfo": {"hasNextPage": more, "endCursor": "c1"}, "nodes": nodes}}
                 for more, nodes in ((True, [pr(1, DAY, 1, ["a"]), pr(2, DAY, 90, ["a"], head="dev")]), (False, [pr(3, 2 * DAY, 1, ["a"])]))]
        r = mock.Mock()
        r.gh.side_effect = [{"data": {"repository": page}} for page in pages]
        merged, _ = mod.pull_requests(r, ("a", "b"), NOW * 1000)
        self.assertEqual([x["number"] for x in merged], [1, 3])
        self.assertIn("after=c1", r.gh.call_args.args)

    def test_a_fix_counts_for_three_days(self):
        p = {"at": 0, "oid": "m", "number": 1, "files": {"a"}}
        fix = lambda days: [{"oid": "f", "at": days * DAY * 1000, "files": {"a"}}]
        self.assertEqual([mod.needed_fix(p, [], fix(d)) for d in (2, 4)], [True, False])

    def test_time_limits(self):
        seen = []
        p = {"root": self.tmp, "name": "x", "spaces": [], "trees": [], "mixed": False}
        with mock.patch.object(mod, "Reader", side_effect=lambda _root, until: seen.append(until - time.monotonic()) or mock.Mock(call=lambda _a: (1, "", ""), git=lambda *_a, **_k: "")):
            for total in (5, 500):
                mod.read_project(p, [], NOW * 1000, time.monotonic() + total)
        self.assertAlmostEqual(seen[0], 5, delta=1)
        self.assertAlmostEqual(seen[1], 35, delta=1)

    def test_gh_trouble_leaves_the_git_corners(self):
        self.repo("shop")
        for text, why in (("To get started, run: gh auth login", "auth"), ("error connecting to api.github.com", "offline"), ("HTTP 502", "github")):
            self.write("fake/fail", text)
            [p] = self.collect(("s", ["shop"]))["projects"]
            self.assertEqual(p["why"], {"ci": why, "prs": why})
            self.assertEqual((p["ci"], p["speed_h"], p["merged"], p["weeks"]), (None, None, None, None))
            self.assertEqual(p["order"], {"branches": 0, "prs": None, "unreleased": None, "dirty": False})

    def test_no_github_and_an_empty_repository(self):
        self.repo("plain", remote=None)
        os.makedirs(f"{self.tmp}/empty")
        self.git("empty", "init")
        plain, empty = self.collect(("p", ["plain"]), ("e", ["empty"]), ("none", ["home"]))["projects"]
        self.assertEqual(plain["why"], {"ci": "noGithub", "prs": "noGithub"})
        self.assertNotIn("error", empty)
        self.assertIsNone(plain["tokens"]["average"])
        self.assertFalse(os.path.exists(f"{self.tmp}/fake/calls"))

    def test_one_broken_project_and_the_limit(self):
        self.repo("good", remote=None)
        os.makedirs(f"{self.tmp}/bad/.git")
        bad, good = self.collect(("bad", ["bad"]), ("good", ["good"]))["projects"]
        self.assertEqual(bad["why"]["git"], "git")
        self.assertIsNone(bad["order"])
        self.assertEqual(good["order"]["branches"], 0)
        for i in range(13):
            os.makedirs(f"{self.tmp}/r{i}/.git")
        got = self.collect(*((f"r{i}", [f"r{i}"]) for i in range(13)))
        self.assertEqual((len(got["projects"]), got["skipped"]), (12, 1))

    def test_bad_argument(self):
        done = subprocess.run([sys.executable, "-I", os.path.join(HERE, "projects.py"), "{"], env=self.env, capture_output=True, text=True, timeout=60)
        self.assertIn("error", json.loads(done.stdout))

    def test_a_spent_time_limit_is_a_reason_not_a_crash(self):
        r = mod.Reader(self.tmp, time.monotonic() - 1)
        with self.assertRaisesRegex(mod.Unread, "timeout"):
            r.git("status")

    def test_words(self):
        for s in ("fix: x", "fix(ui): x", "Canvas: fix x", "Revert \"x\"", "Fixes y", "hotfix: z"):
            self.assertTrue(mod.FIX.search(s), s)
        for s in ("Fixture data", "Add prefix", "Canvas: keep fix"):
            self.assertFalse(mod.FIX.search(s), s)
        for url in ("git@github.com:a/b.c.git", "https://github.com/a/b.c", "ssh://git@github.com/a/b.c.git/"):
            self.assertEqual(mod.github_slug(url), ("a", "b.c"))
        self.assertIsNone(mod.github_slug("https://gitlab.com/a/b"))


if __name__ == "__main__":
    unittest.main()
