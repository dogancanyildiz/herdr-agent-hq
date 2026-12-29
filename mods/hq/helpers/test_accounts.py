import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import accounts
import quota
import tokens

HOME = os.path.expanduser("~")


class Aliases(unittest.TestCase):
    def ids(self, text):
        return [a["id"] for a in accounts.parse_aliases(text)]

    def test_zsh_and_bash_forms(self):
        got = accounts.parse_aliases("agy2='HOME=~/.agy2 agy'\nalias work='CLAUDE_CONFIG_DIR=$HOME/.claude-work claude --model opus'\n")
        self.assertEqual([a["id"] for a in got], ["agy:agy2", "claude:work"])
        self.assertEqual(got[0]["env"], {"HOME": HOME + "/.agy2"})
        self.assertEqual(got[1]["env"], {"CLAUDE_CONFIG_DIR": HOME + "/.claude-work"})
        self.assertEqual(self.ids("a='env HOME=/x /opt/bin/agy'\nb='export CODEX_HOME=/y; codex'"), ["agy:a", "codex:b"])

    def test_not_another_account(self):
        self.assertEqual(self.ids("cc='claude --model opus'\nll='ls -l'\nd='DEBUG=1 agy'\nh='HOME=~ agy'\nc='CLAUDE_CONFIG_DIR=~/.claude claude'"), [])
        self.assertEqual(self.ids("x='HOME=$(pwd) agy'\nbroken='\n'a;b'='HOME=/x agy'"), [])
        self.assertEqual(self.ids("a='HOME=/x agy'\nb='HOME=/x agy -c'"), ["agy:a"])

    def test_values_are_not_published(self):
        found = accounts.parse_aliases("gh2='GH_TOKEN=s3cret copilot'")
        self.assertEqual(found[0]["id"], "copilot:gh2")
        self.assertNotIn("s3cret", json.dumps(accounts.public(found)))

    def test_a_variable_that_is_not_a_sign_in(self):
        self.assertEqual(self.ids("a='GH_TOKEN=x claude'\nb='CLAUDE_CODE_TMPDIR=/x claude'\nc='JAVA_HOME=/x codex'"), [])

    def test_a_startup_file_that_prints_without_a_newline(self):
        with tempfile.TemporaryDirectory() as d:
            sh = os.path.join(d, "sh")
            with open(sh, "w") as f:
                f.write('#!/bin/sh\nprintf noise\nalias() { echo "agy2=\'HOME=/x agy\'"; }\n[ "$1" = -ic ] && eval "$2"\n')
            os.chmod(sh, 0o755)
            with mock.patch.dict(os.environ, {"SHELL": sh}):
                self.assertEqual([a["id"] for a in accounts.accounts()], ["agy:agy2"])


class AccountQuota(unittest.TestCase):
    A = {"id": "agy:agy2", "base": "agy", "alias": "agy2", "env": {"HOME": "/x"}}

    def test_runs_in_its_own_environment(self):
        with mock.patch.object(quota, "run", return_value=(0, '{"id":"agy","name":"Antigravity","ok":true,"limits":[]}\n', "")) as run:
            got = quota.fetch_account(self.A)
        self.assertEqual((got["id"], got["name"], got["ok"]), ("agy:agy2", "Antigravity · agy2", True))
        self.assertEqual(run.call_args.kwargs["env"]["HOME"], "/x")

    def test_the_reading_holds_every_account(self):
        off = {n: mock.Mock(return_value={"id": n}) for n in ("fetch_claude", "fetch_codex", "fetch_agy", "fetch_copilot")}
        got = []
        with mock.patch.multiple(quota, emit=got.append, fetch_account=lambda a: {"id": a["id"]}, **off), mock.patch.object(accounts, "accounts", return_value=[self.A]):
            quota.main()
        self.assertEqual([p["id"] for p in got[0]["providers"]], [*off, "cursor", "agy:agy2"])
        self.assertEqual(got[0]["accounts"][0]["run"][1:], ["-ic", "agy2"])

    def test_a_failed_account_is_one_unread_row(self):
        for out in ("", '{"error":"boom"}\n'):
            with mock.patch.object(quota, "run", return_value=(1, out, "")):
                got = quota.fetch_account(self.A)
            self.assertEqual((got["id"], got["ok"]), ("agy:agy2", False))

    def test_copilot_without_its_own_gh_is_not_given_the_default_numbers(self):
        a = {"id": "copilot:c2", "base": "copilot", "alias": "c2", "env": {"COPILOT_HOME": "/x"}}
        with mock.patch.object(quota, "run") as run:
            self.assertFalse(quota.fetch_account(a)["ok"])
        run.assert_not_called()

    def test_codex_logs_come_from_the_accounts_folder(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"CODEX_HOME": d}), mock.patch.object(quota.os, "walk", return_value=[]) as walk:
            os.mkdir(os.path.join(d, "sessions"))
            self.assertIsNone(quota._codex_from_sessions(0))
        walk.assert_called_once_with(os.path.join(d, "sessions"))


class AccountTokens(unittest.TestCase):
    def test_own_folder_own_provider_and_no_double_count(self):
        with tempfile.TemporaryDirectory() as d:
            home, two, linked = (os.path.join(d, n) for n in ("home", "two", "linked"))
            for top, mid in ((os.path.join(home, ".claude"), "m1"), (two, "m2")):
                os.makedirs(os.path.join(top, "projects", "p"))
                with open(os.path.join(top, "projects", "p", "s.jsonl"), "w") as f:
                    f.write(json.dumps({"timestamp": "2026-12-28T10:00:00Z", "requestId": mid, "message": {"id": mid, "usage": {"input_tokens": 5}}}) + "\n")
            os.symlink(os.path.join(home, ".claude"), linked)
            found = [{"id": f"claude:{n}", "base": "claude", "env": {"CLAUDE_CONFIG_DIR": p}} for n, p in (("two", two), ("linked", linked))]
            with mock.patch.object(tokens, "home", return_value=home):
                seen, pending = {}, {}
                self.assertEqual([e["provider"] for e in tokens.collect_claude(pending, seen)], ["claude"])
                got = tokens.collect_accounts(found, pending, seen, {})
        self.assertEqual([e["provider"] for e in got], ["claude:two"])

    def test_a_copied_home_counts_only_what_came_after(self):
        def log(top, rows):
            logs = os.path.join(top, ".gemini", "antigravity-cli", "brain", "b1", ".system_generated", "logs")
            os.makedirs(logs, exist_ok=True)
            with open(os.path.join(logs, "transcript_full.jsonl"), "w") as f:
                f.writelines(json.dumps({"step_index": i, "created_at": f"2026-12-28T10:0{i}:00Z", "input_tokens": 5}) + "\n" for i in rows)
        with tempfile.TemporaryDirectory() as d:
            home, two = os.path.join(d, "home"), os.path.join(d, "two")
            log(home, [1])
            log(two, [1, 2])
            found = [{"id": "agy:agy2", "base": "agy", "env": {"HOME": two}}]
            now = tokens.to_epoch_ms("2026-12-28T12:00:00Z")
            with mock.patch.object(tokens, "home", return_value=home), mock.patch.object(tokens, "now_ms", return_value=now):
                self.assertEqual(tokens.build("7d", [], {}, found)["totals"]["tokens"], 10)
                self.assertEqual(tokens.build("7d", [], {}, found)["totals"]["tokens"], 10)
                self.assertEqual([e["provider"] for e in tokens.load_events(None)], ["agy", "agy:agy2"])

    def test_a_day_without_use_is_a_zero(self):
        day, now = 86_400_000, tokens.to_epoch_ms("2026-12-28T12:00:00Z")
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tokens, "home", return_value=d), mock.patch.object(tokens, "now_ms", return_value=now):
            tokens.ensure_cache_version()
            tokens.append_events([{"t": now - n * day, "provider": "claude", "cwd": None, "model": "m", "input": 7, "output": 0, "cache_read": 0, "cache_write": 0, "tokens": 7, "cost": 0} for n in (4, 0)])
            self.assertEqual([sum(x["by"]) for x in tokens.build("7d", [], {})["daily"]], [7, 0, 0, 0, 7])


if __name__ == "__main__":
    unittest.main()
