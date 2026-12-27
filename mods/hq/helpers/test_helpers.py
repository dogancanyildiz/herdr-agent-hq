#!/usr/bin/env python3
"""Unit tests for parse/calc helpers — no real CLI calls, no real ~/.cache/hq."""
from __future__ import annotations

import io
import json
import datetime
import os
import plistlib
import select
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from zoneinfo import ZoneInfo
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import _common  # noqa: E402
import ctxmode as ctxmode_mod  # noqa: E402
import ops as ops_mod  # noqa: E402
import rtk as rtk_mod  # noqa: E402
import tokens as tokens_mod  # noqa: E402
import quota as quota_mod  # noqa: E402
import skills as skills_mod  # noqa: E402


class CommonTests(unittest.TestCase):
    def test_elapsed_forecast_two_rates(self):
        now = 1_000_000_000_000
        # half window → elapsed 50; used 25 → forecast 50
        resets = now + 2.5 * 3600_000
        elapsed, forecast = _common.elapsed_forecast(25, resets, 5 * 3600_000, now)
        self.assertEqual(elapsed, 50)
        self.assertEqual(forecast, 50)
        # elapsed 25; used 50 → forecast 200
        resets2 = now + 3.75 * 3600_000
        elapsed2, forecast2 = _common.elapsed_forecast(50, resets2, 5 * 3600_000, now)
        self.assertEqual(elapsed2, 25)
        self.assertEqual(forecast2, 200)

    def test_forecast_cap_999(self):
        now = 1_000_000_000_000
        # elapsed 10%; used 50 → raw 500 → capped? 500
        resets = now + 0.90 * 5 * 3600_000
        elapsed, forecast = _common.elapsed_forecast(50, resets, 5 * 3600_000, now)
        self.assertEqual(elapsed, 10)
        self.assertEqual(forecast, 500)
        # elapsed 10%; used 200 → 2000 → capped 999
        _, forecast2 = _common.elapsed_forecast(200, resets, 5 * 3600_000, now)
        self.assertEqual(forecast2, 999)

    def test_elapsed_zero_no_forecast(self):
        now = 1_000_000_000_000
        resets = now + 5 * 3600_000
        elapsed, forecast = _common.elapsed_forecast(10, resets, 5 * 3600_000, now)
        self.assertEqual(elapsed, 0)
        self.assertIsNone(forecast)

    def test_forecast_null_when_elapsed_under_10(self):
        now = 1_000_000_000_000
        # 5% elapsed
        resets = now + 0.95 * 5 * 3600_000
        elapsed, forecast = _common.elapsed_forecast(16, resets, 5 * 3600_000, now)
        self.assertEqual(elapsed, 5)
        self.assertIsNone(forecast)

    def test_json_lines(self):
        text = "hi\n{\"a\":1}\nnotjson\n{\"b\":2}\n"
        self.assertEqual(_common.json_lines(text), [{"a": 1}, {"b": 2}])

    def test_to_epoch_ms_iso(self):
        ms = _common.to_epoch_ms("2026-11-30T12:00:00+00:00")
        self.assertIsInstance(ms, int)
        self.assertGreater(ms, 1e12)

    def test_to_epoch_ms_epoch_zero(self):
        self.assertIsNone(_common.to_epoch_ms("1970-01-01T00:00:00Z"))
        self.assertIsNone(_common.to_epoch_ms(0))
        self.assertIsNone(_common.to_epoch_ms(-1))


class OpsScheduleTests(unittest.TestCase):
    def test_cron_next_supports_lists_ranges_steps_and_star(self):
        now = datetime.datetime(2026, 12, 1, 10, 7)
        self.assertEqual(ops_mod._cron_next(["*/15", "*", "*", "*", "*"], now), datetime.datetime(2026, 12, 1, 10, 15))
        self.assertEqual(ops_mod._cron_next(["5,20", "11-13", "*", "*", "*"], now), datetime.datetime(2026, 12, 1, 11, 5))
        self.assertEqual(ops_mod._cron_next(["0", "*/6", "*", "*", "*"], now), datetime.datetime(2026, 12, 1, 12, 0))
        self.assertIsNone(ops_mod._cron_next(["bad", "*", "*", "*", "*"], now))
        self.assertIsNone(ops_mod._cron_next(["99", "*", "*", "*", "*"], now))

    def test_cron_command_name_omits_arguments(self):
        self.assertEqual(ops_mod._cron_name("/usr/bin/python3 /private/path/task.py --token secret"), "python3")
        for command, expected in [("SECRET=xyz /bin/job", "job"), ('API_TOKEN=sk-abc /usr/bin/backup --x', "backup"), ('env TOKEN="abc def" nice -n 5 /usr/bin/task', "task")]:
            self.assertEqual(ops_mod._cron_name(command), expected)

    def test_cron_percent_stops_command_before_stdin_text(self):
        now = datetime.datetime(2026, 12, 1, 10, 0, tzinfo=datetime.timezone.utc)
        with mock.patch.object(ops_mod, "_run_jobs", side_effect=[(1, "", ""), (0, "30 11 * * * /usr/bin/backup%SECRET=stdin\n", "")]):
            self.assertEqual(ops_mod.scheduled_jobs(now, "Darwin", "/missing"), [{"name": "backup", "in_hours": 1.5, "source": "cron"}])

    def test_cron_names_aliases_steps_wildcard_days_and_percent(self):
        now = datetime.datetime(2026, 12, 1, 10, 7)
        self.assertEqual(ops_mod._cron_next(["@hourly"], now), datetime.datetime(2026, 12, 1, 11, 0))
        self.assertEqual(ops_mod._cron_next(["5/15", "*", "*", "*", "*"], now), datetime.datetime(2026, 12, 1, 10, 20))
        self.assertIsNone(ops_mod._cron_next(["*", "*", "*/2", "*", "1"], datetime.datetime(2026, 12, 3, 10, 0)))
        self.assertEqual(ops_mod._cron_next(["0", "0", "4", "*", "1"], datetime.datetime(2026, 12, 3, 23, 59)), datetime.datetime(2026, 12, 4, 0, 0))
        monday = datetime.datetime(2027, 1, 3, 23, 57)
        self.assertEqual(ops_mod._cron_next(["0", "0", "*", "JAN", "MON"], monday), datetime.datetime(2027, 1, 4, 0, 0))

    def test_cron_search_uses_local_wall_minutes_across_dst(self):
        zone = ZoneInfo("America/New_York")
        now = datetime.datetime(2026, 3, 8, 1, 50, tzinfo=zone)
        self.assertEqual(ops_mod._cron_next(["30", "2", "*", "*", "*"], now), datetime.datetime(2026, 3, 9, 2, 30, tzinfo=zone))

    def test_launchagent_calendar_dict_and_list(self):
        with tempfile.TemporaryDirectory() as home:
            folder = os.path.join(home, "Library", "LaunchAgents")
            os.makedirs(folder)
            samples = [
                {"Label": "dict-job", "StartCalendarInterval": {"Hour": 11, "Minute": 30}},
                {"Label": "list-job", "StartCalendarInterval": [{"Hour": 12, "Minute": 0}, {"Hour": 13, "Minute": 0}]},
            ]
            for i, sample in enumerate(samples):
                with open(os.path.join(folder, f"{i}.plist"), "wb") as f:
                    plistlib.dump(sample, f)
            now = datetime.datetime(2026, 12, 1, 10, 0, tzinfo=datetime.timezone.utc)
            with mock.patch.object(ops_mod, "_run_jobs", return_value=(1, "", "")):
                jobs = ops_mod.scheduled_jobs(now, "Darwin", home)
            self.assertEqual([(j["name"], j["in_hours"], j["source"]) for j in jobs], [
                ("dict-job", 1.5, "launchagent"), ("list-job", 2.0, "launchagent"),
                ("list-job", 3.0, "launchagent"),
            ])

    def test_start_interval_is_repeating_and_disabled_or_unloaded_are_skipped(self):
        with tempfile.TemporaryDirectory() as home:
            folder = os.path.join(home, "Library", "LaunchAgents")
            os.makedirs(folder)
            for name, item in [("repeat", {"Label": "repeat", "StartInterval": 3600}), ("disabled", {"Label": "disabled", "Disabled": True, "StartInterval": 1800}), ("unloaded", {"Label": "unloaded", "StartInterval": 1800})]:
                with open(os.path.join(folder, name + ".plist"), "wb") as f: plistlib.dump(item, f)
            def run(argv):
                if argv[0] == "launchctl": return (0, "PID Status Label\n- 0 repeat\n", "")
                return (1, "", "")
            with mock.patch.object(ops_mod, "_run_jobs", side_effect=run):
                jobs = ops_mod.scheduled_jobs(datetime.datetime(2026, 12, 1, tzinfo=datetime.timezone.utc), "Darwin", home)
            self.assertEqual(jobs, [{"name": "repeat", "interval_hours": 1.0, "source": "launchagent"}])

    def test_systemd_json_and_missing_tools(self):
        now = datetime.datetime(2026, 12, 1, 10, 0, tzinfo=datetime.timezone.utc)
        sample = json.dumps([{"next": int(datetime.datetime(2026, 12, 1, 11, 30, tzinfo=datetime.timezone.utc).timestamp() * 1_000_000), "unit": "backup.timer", "activates": "backup.service"}])
        with mock.patch.object(ops_mod, "_run_jobs", return_value=(0, sample, "")) as run:
            self.assertEqual(ops_mod.scheduled_jobs(now, "Linux")[0], {"name": "backup.timer", "in_hours": 1.5, "source": "systemd"})
        run.assert_called_once_with(["systemctl", "--user", "list-timers", "--all", "--json=short"])
        with mock.patch.object(ops_mod, "_run_jobs", return_value=(1, "", "missing")):
            self.assertEqual(ops_mod.scheduled_jobs(now, "Linux"), [])

    def test_systemd_table_fallback_uses_timer_column_after_variable_left(self):
        now = datetime.datetime(2017, 2, 26, 17, 55, 42, tzinfo=datetime.timezone(datetime.timedelta(hours=-5)))
        sample = "NEXT                         LEFT          LAST                         PASSED     UNIT                         ACTIVATES\n-                            -             Thu 2017-02-23 13:40:29 EST  3 days ago ureadahead-stop.timer        ureadahead-stop.service\nSun 2017-02-26 18:55:42 EST  1min 14s left Thu 2017-02-23 13:54:44 EST  3 days ago systemd-tmpfiles-clean.timer systemd-tmpfiles-clean.service\nSun 2017-02-26 20:37:16 EST  1h 42min left Sun 2017-02-26 11:56:36 EST  6h ago     apt-daily.timer              apt-daily.service\n"
        with mock.patch.object(ops_mod, "_run_jobs", side_effect=[(1, "", "unsupported json"), (0, sample, "")]):
            self.assertEqual(ops_mod.scheduled_jobs(now, "Linux"), [{"name": "systemd-tmpfiles-clean.timer", "in_hours": 1.0, "source": "systemd"}, {"name": "apt-daily.timer", "in_hours": 2.69, "source": "systemd"}])


class TokensTests(unittest.TestCase):
    def test_match_project_git_root_live_folder(self):
        with tempfile.TemporaryDirectory() as td:
            root = os.path.join(td, "repo")
            os.makedirs(os.path.join(root, ".git"))
            nested = os.path.join(root, "src")
            os.makedirs(nested)
            live = os.path.join(root, "src")
            spaces = [{"name": "Web Shop", "folders": [live]}]
            self.assertEqual(tokens_mod.match_project(nested, spaces), "Web Shop")

    def test_match_project_worktree_belongs_to_its_repository(self):
        with tempfile.TemporaryDirectory() as td:
            repo, tree = os.path.join(td, "repo"), os.path.join(td, "trees", "fix-1")
            gitdir = os.path.join(repo, ".git", "worktrees", "fix-1")
            os.makedirs(gitdir)
            os.makedirs(tree)
            for path, text in ((os.path.join(tree, ".git"), f"gitdir: {gitdir}\n"), (os.path.join(gitdir, "commondir"), "../..\n")):
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text)
            self.assertEqual(tokens_mod.match_project(tree, [{"name": "Shop", "folders": [repo]}]), "Shop")
            self.assertEqual(tokens_mod.match_project(repo, [{"name": "Shop", "folders": [tree]}]), "Shop")
            self.assertEqual(tokens_mod.match_project(tree, []), "repo")

    def test_match_project_git_root_basename(self):
        with tempfile.TemporaryDirectory() as td:
            root = os.path.join(td, "solo-app")
            os.makedirs(os.path.join(root, ".git"))
            spaces = [{"name": "Ops", "folders": [os.path.join(td, "other")]}]
            self.assertEqual(tokens_mod.match_project(root, spaces), "solo-app")

    def test_match_project_no_git_exact_folder(self):
        spaces = [
            {"name": "Ops", "folders": ["/tmp/ops-cwd"]},
            {"name": "Dev", "folders": ["/tmp/ops-cwd"]},
        ]
        self.assertEqual(tokens_mod.match_project("/tmp/ops-cwd", spaces), "Ops")

    def test_match_project_no_git_other(self):
        spaces = [{"name": "Ops", "folders": ["/tmp/ops"]}]
        self.assertEqual(tokens_mod.match_project("/tmp/elsewhere", spaces), "other")
        self.assertIn("other", tokens_mod.top_projects([
            {"project": "other", "tokens": 1}, {"project": "known", "tokens": 2},
        ]))

    def test_find_git_root_slash_and_realpath(self):
        tokens_mod._git_root_cache.clear()
        # "/" must not become process cwd via abspath("")
        self.assertIsNone(tokens_mod.find_git_root("/"))
        with tempfile.TemporaryDirectory() as td:
            real = os.path.join(td, "real")
            link = os.path.join(td, "link")
            os.makedirs(os.path.join(real, ".git"))
            os.symlink(real, link)
            tokens_mod._git_root_cache.clear()
            self.assertEqual(tokens_mod.find_git_root(link), os.path.realpath(real))

    def test_cost_usd(self):
        c = tokens_mod.cost_usd("claude-sonnet-4", 1_000_000, 0, 0, 0)
        self.assertAlmostEqual(c, 3.0)

    def test_parse_args(self):
        r, spaces, weekly = tokens_mod.parse_args([
            "30d",
            '[{"name":"a","folders":["/a"]}]',
            '{"claude":{"start":1,"end":2,"used":59}}',
        ])
        self.assertEqual(r, "30d")
        self.assertEqual(spaces[0]["name"], "a")
        self.assertEqual(weekly["claude"]["end"], 2)

    def test_offset_reset_on_shrink(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                path = os.path.join(td, "a.jsonl")
                with open(path, "w") as f:
                    f.write('{"x":1}\n{"x":2}\n')
                pending = {}
                lines = list(tokens_mod.iter_new_lines(path, pending))
                self.assertEqual(len(lines), 2)
                tokens_mod.write_offset(path, pending[path])
                # shrink
                with open(path, "w") as f:
                    f.write('{"x":9}\n')
                pending2 = {}
                lines2 = list(tokens_mod.iter_new_lines(path, pending2))
                self.assertEqual(len(lines2), 1)
                self.assertIn('{"x":9}', lines2[0])
                # offsets landed under fake home, not real ~/.cache/hq
                cache = os.path.join(td, ".cache", "hq")
                self.assertTrue(os.path.isdir(cache))
                self.assertTrue(any(n.endswith(".offset") for n in os.listdir(cache)))

    def test_offset_saved_after_complete_line(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                path = os.path.join(td, "b.jsonl")
                with open(path, "wb") as f:
                    f.write(b'{"a":1}\n{"b":2}')  # no trailing newline on last
                pending = {}
                lines = list(tokens_mod.iter_new_lines(path, pending))
                self.assertEqual(len(lines), 1)
                self.assertEqual(pending[path], len(b'{"a":1}\n'))

    def test_build_saves_offsets(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                claude_dir = os.path.join(td, ".claude", "projects", "p")
                os.makedirs(claude_dir)
                path = os.path.join(claude_dir, "s.jsonl")
                row = {
                    "type": "assistant",
                    "cwd": "/x",
                    "timestamp": "2026-11-30T12:00:00Z",
                    "requestId": "req_build",
                    "message": {
                        "id": "msg_build",
                        "model": "claude-sonnet",
                        "usage": {
                            "input_tokens": 1, "output_tokens": 2,
                            "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0,
                        },
                    },
                }
                with open(path, "w") as f:
                    f.write(json.dumps(row) + "\n")
                tokens_mod.build("7d", [], {})
                cache = os.path.join(td, ".cache", "hq")
                self.assertTrue(any(n.endswith(".offset") for n in os.listdir(cache)))
                self.assertTrue(os.path.isfile(os.path.join(cache, "tokens_events.jsonl")))

    def test_claude_dedup(self):
        with tempfile.TemporaryDirectory() as td:
            path = os.path.join(td, "c.jsonl")
            row = {
                "type": "assistant",
                "cwd": "/x",
                "timestamp": "2026-11-30T12:00:00Z",
                "requestId": "req_1",
                "message": {
                    "id": "msg_1",
                    "model": "claude-sonnet",
                    "usage": {"input_tokens": 1, "output_tokens": 2, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0},
                },
            }
            with open(path, "w") as f:
                f.write(json.dumps(row) + "\n")
                f.write(json.dumps(row) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                os.makedirs(os.path.join(td, ".claude", "projects", "p"), exist_ok=True)
                dest = os.path.join(td, ".claude", "projects", "p", "s.jsonl")
                with open(dest, "w") as f:
                    f.write(json.dumps(row) + "\n" + json.dumps(row) + "\n")
                pending = {}
                seen = {}
                ev = tokens_mod.collect_claude(pending, seen)
            self.assertEqual(len(ev), 1)
            self.assertIn("msg_1|req_1", seen)

    def test_seen_keys_prune_by_age(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                now = 2_000_000_000_000
                seen = {
                    "old": now - tokens_mod.PRUNE_AFTER_MS - 1,
                    "new": now - 1000,
                }
                tokens_mod.save_seen(seen, now)
                loaded = tokens_mod.load_seen()
                self.assertNotIn("old", loaded)
                self.assertIn("new", loaded)

    def test_cache_version_resets(self):
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                cache = tokens_mod.cache_dir()
                events = os.path.join(cache, "tokens_events.jsonl")
                with open(events, "w") as f:
                    f.write("{}\n")
                with open(tokens_mod.seen_path(), "w") as f:
                    f.write("{}")
                with open(tokens_mod.meta_path(), "w") as f:
                    f.write('{"x":1}')
                with open(tokens_mod.version_path(), "w") as f:
                    f.write("1")  # old
                tokens_mod.ensure_cache_version()
                self.assertFalse(os.path.isfile(events))
                self.assertFalse(os.path.isfile(tokens_mod.meta_path()))
                self.assertEqual(open(tokens_mod.version_path()).read().strip(), str(tokens_mod.CACHE_VERSION))

    def test_codex_only_usage_record(self):
        with tempfile.TemporaryDirectory() as td:
            sess = os.path.join(td, ".codex", "sessions", "2026")
            os.makedirs(sess)
            path = os.path.join(sess, "rollout-x.jsonl")
            lines = [
                {"type": "session_meta", "timestamp": "2026-11-30T12:00:00Z", "payload": {"cwd": "/proj"}},
                {"type": "turn_context", "timestamp": "2026-11-30T12:00:01Z", "payload": {"model": "gpt-5", "cwd": "/proj"}},
                {"type": "token_usage_record", "timestamp": "2026-11-30T12:00:02Z", "payload": {
                    "usage": {"input_tokens": 100, "cached_input_tokens": 40, "cache_write_input_tokens": 0,
                              "output_tokens": 20, "reasoning_output_tokens": 5, "total_tokens": 120},
                }},
                {"type": "event_msg", "timestamp": "2026-11-30T12:00:03Z", "payload": {
                    "type": "token_count",
                    "info": {"last_token_usage": {
                        "input_tokens": 100, "cached_input_tokens": 40, "cache_write_input_tokens": 0,
                        "output_tokens": 20, "reasoning_output_tokens": 5, "total_tokens": 120,
                    }},
                }},
            ]
            with open(path, "w") as f:
                for o in lines:
                    f.write(json.dumps(o) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                pending = {}
                meta = {}
                ev = tokens_mod.collect_codex(pending, meta)
            self.assertEqual(len(ev), 1)
            self.assertEqual(ev[0]["output"], 20)  # no extra reasoning
            self.assertEqual(ev[0]["cwd"], "/proj")
            self.assertEqual(ev[0]["model"], "gpt-5")

    def test_codex_meta_persists_across_turns(self):
        with tempfile.TemporaryDirectory() as td:
            sess = os.path.join(td, ".codex", "sessions", "2026")
            os.makedirs(sess)
            path = os.path.join(sess, "rollout-y.jsonl")
            # first pass: meta only
            with open(path, "w") as f:
                f.write(json.dumps({"type": "session_meta", "timestamp": "2026-11-30T12:00:00Z", "payload": {"cwd": "/keep"}}) + "\n")
                f.write(json.dumps({"type": "turn_context", "timestamp": "2026-11-30T12:00:01Z", "payload": {"model": "o3"}}) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                pending = {}
                meta = {}
                tokens_mod.collect_codex(pending, meta)
                tokens_mod.write_offset(path, pending[path])
                tokens_mod.save_meta(meta)
                # second pass: usage without repeating meta
                with open(path, "a") as f:
                    f.write(json.dumps({"type": "token_usage_record", "timestamp": "2026-11-30T12:00:02Z", "payload": {
                        "usage": {"input_tokens": 10, "output_tokens": 2, "cached_input_tokens": 0, "cache_write_input_tokens": 0},
                    }}) + "\n")
                meta2 = tokens_mod.load_meta()
                pending2 = {}
                ev = tokens_mod.collect_codex(pending2, meta2)
            self.assertEqual(len(ev), 1)
            self.assertEqual(ev[0]["cwd"], "/keep")
            self.assertEqual(ev[0]["model"], "o3")

    def test_agy_skips_chunks_when_full_exists_and_offset_continues(self):
        with tempfile.TemporaryDirectory() as td:
            brain = "brain-test-1"
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", brain, ".system_generated", "logs")
            chunks = os.path.join(logs, "chunks", "transcript")
            os.makedirs(chunks)
            row1 = {
                "step_index": 1, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:00:00Z",
                "input_tokens": 10, "cache_read_tokens": 2, "output_tokens": 3,
            }
            row2 = {
                "step_index": 2, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:01:00Z",
                "input_tokens": 4, "cache_read_tokens": 0, "output_tokens": 5,
            }
            full = os.path.join(logs, "transcript_full.jsonl")
            with open(full, "w") as f:
                f.write(json.dumps(row1) + "\n")
            # duplicate in chunks — must not be read while full exists
            with open(os.path.join(chunks, "00000000.jsonl"), "w") as f:
                f.write(json.dumps(row1) + "\n")
            cache = os.path.join(td, ".gemini", "antigravity-cli", "cache")
            os.makedirs(cache)
            with open(os.path.join(cache, "last_conversations.json"), "w") as f:
                json.dump({"/proj/agy": brain}, f)
            with mock.patch.object(tokens_mod, "home", return_value=td):
                pending = {}
                meta = {}
                ev = tokens_mod.collect_agy(pending, meta)
                self.assertEqual(len(ev), 1)
                self.assertEqual(ev[0]["provider"], "agy")
                self.assertEqual(ev[0]["tokens"], 15)
                self.assertEqual(ev[0]["cwd"], "/proj/agy")
                self.assertEqual(ev[0]["cost"], tokens_mod.NO_PRICE)
                tokens_mod.write_offset(full, pending[full])
                with open(full, "a") as f:
                    f.write(json.dumps(row2) + "\n")
                pending2 = {}
                ev2 = tokens_mod.collect_agy(pending2, meta)
            self.assertEqual(len(ev2), 1)
            self.assertEqual(ev2[0]["output"], 5)
            self.assertEqual(ev2[0]["tokens"], 9)

    def test_agy_skips_tokenless_and_maps_history_jsonl(self):
        with tempfile.TemporaryDirectory() as td:
            brain = "brain-hist"
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", brain, ".system_generated", "logs")
            os.makedirs(logs)
            rows = [
                {"step_index": 0, "type": "USER_INPUT", "created_at": "2026-11-30T11:00:00Z"},
                {
                    "step_index": 1, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:00:00Z",
                    "input_tokens": 3, "cache_read_tokens": 0, "output_tokens": 4,
                },
            ]
            with open(os.path.join(logs, "transcript_full.jsonl"), "w") as f:
                for r in rows:
                    f.write(json.dumps(r) + "\n")
            root = os.path.join(td, ".gemini", "antigravity-cli")
            os.makedirs(os.path.join(root, "cache"), exist_ok=True)
            with open(os.path.join(root, "history.jsonl"), "w") as f:
                f.write(json.dumps({"conversationId": brain, "workspace": "/from/history"}) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                ev = tokens_mod.collect_agy({}, {})
            self.assertEqual(len(ev), 1)
            self.assertEqual(ev[0]["tokens"], 7)
            self.assertEqual(ev[0]["cwd"], "/from/history")

    def test_agy_skips_bad_numeric_line(self):
        with tempfile.TemporaryDirectory() as td:
            brain = "brain-bad"
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", brain, ".system_generated", "logs")
            os.makedirs(logs)
            rows = [
                {
                    "step_index": 1, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:00:00Z",
                    "input_tokens": "nope", "output_tokens": 1,
                },
                {
                    "step_index": 2, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:01:00Z",
                    "input_tokens": 2, "cache_read_tokens": 0, "output_tokens": 3,
                },
            ]
            with open(os.path.join(logs, "transcript_full.jsonl"), "w") as f:
                for r in rows:
                    f.write(json.dumps(r) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                ev = tokens_mod.collect_agy({}, {})
            self.assertEqual(len(ev), 1)
            self.assertEqual(ev[0]["tokens"], 5)

    def test_agy_model_is_priced_and_old_cache_rows_are_replaced_once(self):
        with tempfile.TemporaryDirectory() as td:
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", "b", ".system_generated", "logs")
            os.makedirs(logs)
            at = tokens_mod.datetime.fromtimestamp(time.time() - 3600, tz=tokens_mod.timezone.utc).isoformat()
            row = {"step_index": 1, "created_at": at, "model": "gemini-4-neon-high",
                   "input_tokens": 1_000_000, "cache_read_tokens": 1_000_000, "output_tokens": 1_000_000}
            full = os.path.join(logs, "transcript_full.jsonl")
            with open(full, "w") as f:
                f.write(json.dumps(row) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                tokens_mod.ensure_cache_version()
                # what the previous version cached, plus an event whose log no longer exists
                key = f"agy|b|1|{at}"
                old = {"t": tokens_mod.now_ms(), "provider": "agy", "model": "agy", "cwd": None, "input": 1, "output": 1,
                       "cache_read": 0, "cache_write": 0, "tokens": 2, "cost": tokens_mod.NO_PRICE}
                tokens_mod.append_events([dict(old, k=key), dict(old, k="gone")])
                tokens_mod.write_offset(full, os.path.getsize(full))
                for _ in range(2):
                    tokens_mod.build("all", [], {})
                    ev = {e["k"]: e for e in tokens_mod.load_events(None)}
                    self.assertEqual(len(tokens_mod.load_events(None)), 2)
                    self.assertEqual(ev[key]["model"], "gemini-4-neon")
                    self.assertAlmostEqual(ev[key]["cost"], 18.15)
                    self.assertIn("gone", ev)

    def test_agy_reread_crash_before_stamp_does_not_duplicate_and_skips_pruned_rows(self):
        with tempfile.TemporaryDirectory() as td:
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", "b", ".system_generated", "logs")
            os.makedirs(logs)
            stamp = lambda age_s: tokens_mod.datetime.fromtimestamp(time.time() - age_s, tz=tokens_mod.timezone.utc).isoformat()
            rows = [{"step_index": i, "created_at": stamp(age), "model": "gemini-4-neon",
                     "input_tokens": 10, "cache_read_tokens": 0, "output_tokens": 10}
                    for i, age in ((1, 3600), (2, 7200), (3, 100 * 86400))]  # the last is past the 90-day prune
            with open(os.path.join(logs, "transcript_full.jsonl"), "w") as f:
                f.write("".join(json.dumps(r) + "\n" for r in rows))
            with mock.patch.object(tokens_mod, "home", return_value=td):
                tokens_mod.ensure_cache_version()
                with mock.patch.object(tokens_mod, "save_meta", side_effect=SystemExit):
                    with self.assertRaises(SystemExit):
                        tokens_mod.build("all", [], {})
                self.assertFalse(os.path.exists(os.path.join(tokens_mod.cache_dir(), "agy_models")))
                for _ in range(2):
                    tokens_mod.build("all", [], {})
                    self.assertEqual(sorted(e["k"].split("|")[2] for e in tokens_mod.load_events(None)), ["1", "2"])

    def test_orchestrator_is_unpriced(self):
        self.assertEqual(tokens_mod.cost_usd("gemini-pro-orchestrator-neon", 1, 1, 0, 0), tokens_mod.NO_PRICE)

    def test_unknown_gemini_is_unpriced(self):
        self.assertEqual(tokens_mod.cost_usd("gemini-3-pro", 1000, 1000, 0, 0), tokens_mod.NO_PRICE)
        self.assertIsInstance(tokens_mod.cost_usd("claude-sonnet", 1000, 0, 0, 0), float)

    def test_agy_reads_chunks_when_full_missing(self):
        with tempfile.TemporaryDirectory() as td:
            brain = "brain-chunks-only"
            logs = os.path.join(td, ".gemini", "antigravity-cli", "brain", brain, ".system_generated", "logs")
            chunks = os.path.join(logs, "chunks", "transcript")
            os.makedirs(chunks)
            row = {
                "step_index": 7, "type": "PLANNER_RESPONSE", "created_at": "2026-11-30T12:00:00Z",
                "input_tokens": 1, "cache_read_tokens": 0, "output_tokens": 2,
            }
            with open(os.path.join(chunks, "00000000.jsonl"), "w") as f:
                f.write(json.dumps(row) + "\n")
            with mock.patch.object(tokens_mod, "home", return_value=td):
                ev = tokens_mod.collect_agy({}, {})
            self.assertEqual(len(ev), 1)
            self.assertEqual(ev[0]["tokens"], 3)

    def test_burn_rate_hour_equals_window(self):
        # last hour is the whole window → rate == used
        now = 2_000_000_000_000
        week_start = now - tokens_mod.HOUR_MS
        keep = ["A"]
        events = [
            {"provider": "claude", "t": now - 10_000, "project": "A", "tokens": 100},
        ]
        burn = tokens_mod.build_burn(events, keep, "claude", now, used=50, week_start=week_start)
        self.assertEqual(burn[0]["rate"], 50.0)

    def test_burn_rate_hour_is_tenth_of_window(self):
        # last hour is 1/10 of week-window tokens → rate = used/10
        now = 2_000_000_000_000
        week_start = now - 10 * tokens_mod.HOUR_MS
        keep = ["A"]
        events = [
            {"provider": "claude", "t": now - 30_000, "project": "A", "tokens": 10},
            {"provider": "claude", "t": week_start + 1000, "project": "A", "tokens": 90},
        ]
        burn = tokens_mod.build_burn(events, keep, "claude", now, used=50, week_start=week_start)
        self.assertEqual(burn[0]["tokens"], 10)
        self.assertEqual(burn[0]["rate"], 5.0)  # 10/100 * 50
        burn_null = tokens_mod.build_burn(events, keep, "claude", now, used=None, week_start=week_start)
        self.assertIsNone(burn_null[0]["rate"])

    def test_burn_60_min_window_only(self):
        now = 2_000_000_000_000
        week_start = now - 7 * tokens_mod.DAY_MS
        keep = ["A", "B"]
        events = [
            {"provider": "claude", "t": now - 10_000, "project": "A", "tokens": 50},
            {"provider": "claude", "t": now - tokens_mod.HOUR_MS - 1000, "project": "B", "tokens": 999},
        ]
        burn = tokens_mod.build_burn(events, keep, "claude", now, used=40, week_start=week_start)
        self.assertEqual(len(burn), 1)
        self.assertEqual(burn[0]["project"], 0)
        self.assertEqual(burn[0]["tokens"], 50)

    def test_weekly_bucket_boundary_real_stamps(self):
        # bucket i covers [start + i*BUCKET, start + (i+1)*BUCKET)
        start = 1_700_000_000_000
        now = start + 2 * tokens_mod.BUCKET_MS + 1000
        end = start + 7 * tokens_mod.DAY_MS
        events = [
            {"provider": "claude", "t": start + 100, "project": "A", "tokens": 1,
             "input": 1, "output": 0, "cache_read": 0, "cache_write": 0, "cost": 0, "model": "x", "cwd": "/a"},
            {"provider": "claude", "t": start + tokens_mod.BUCKET_MS, "project": "A", "tokens": 2,
             "input": 2, "output": 0, "cache_read": 0, "cache_write": 0, "cost": 0, "model": "x", "cwd": "/a"},
            {"provider": "claude", "t": start + 2 * tokens_mod.BUCKET_MS, "project": "A", "tokens": 4,
             "input": 4, "output": 0, "cache_read": 0, "cache_write": 0, "cost": 0, "model": "x", "cwd": "/a"},
        ]
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                with mock.patch.object(tokens_mod, "now_ms", return_value=now):
                    with mock.patch.object(tokens_mod, "collect_claude", return_value=[]):
                        with mock.patch.object(tokens_mod, "collect_codex", return_value=[]):
                            with mock.patch.object(tokens_mod, "collect_agy", return_value=[]):
                                # seed events file
                                tokens_mod.ensure_cache_version()
                                with open(tokens_mod.state_path(), "w") as f:
                                    for e in events:
                                        f.write(json.dumps(e) + "\n")
                                out = tokens_mod.build(
                                    "7d",
                                    [{"name": "A", "folders": ["/a"]}],
                                    {"claude": {"start": start, "end": end, "used": 10}},
                                )
        buckets = out["weekly"]["claude"]["buckets"]
        # bucket 0,1,2 filled; later null
        self.assertEqual(buckets[0][0], 1)
        self.assertEqual(buckets[1][0], 2)
        self.assertEqual(buckets[2][0], 4)
        self.assertIsNone(buckets[3])
        self.assertEqual(out["weekly"]["claude"]["bucket_ms"], tokens_mod.BUCKET_MS)

    def test_weekly_buckets_span_full_30d_window(self):
        start = 1_700_000_000_000
        end = start + 30 * tokens_mod.DAY_MS
        bucket_ms = (end - start) // tokens_mod.N_BUCKETS
        # event near day 15 → bucket index ≈ 15d / bucket_ms
        t_mid = start + 15 * tokens_mod.DAY_MS
        now = start + 20 * tokens_mod.DAY_MS
        events = [
            {"provider": "codex", "t": t_mid, "project": "A", "tokens": 9,
             "input": 9, "output": 0, "cache_read": 0, "cache_write": 0, "cost": 0.1, "model": "x", "cwd": "/a"},
        ]
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                with mock.patch.object(tokens_mod, "now_ms", return_value=now):
                    with mock.patch.object(tokens_mod, "collect_claude", return_value=[]):
                        with mock.patch.object(tokens_mod, "collect_codex", return_value=[]):
                            with mock.patch.object(tokens_mod, "collect_agy", return_value=[]):
                                tokens_mod.ensure_cache_version()
                                with open(tokens_mod.state_path(), "w") as f:
                                    for e in events:
                                        f.write(json.dumps(e) + "\n")
                                out = tokens_mod.build(
                                    "30d",
                                    [{"name": "A", "folders": ["/a"]}],
                                    {"codex": {"start": start, "end": end, "used": 10}},
                                )
        weekly = out["weekly"]["codex"]
        self.assertEqual(weekly["bucket_ms"], bucket_ms)
        self.assertGreater(bucket_ms, tokens_mod.BUCKET_MS)
        idx = int((t_mid - start) // bucket_ms)
        self.assertEqual(weekly["buckets"][idx][0], 9)
        # early buckets exist (null or list) across the 30d span — mid index is past first week
        self.assertGreater(idx, 7)

    def test_build_unpriced_agy_and_priced_claude(self):
        now = 2_000_000_000_000
        start = now - 3 * tokens_mod.DAY_MS
        end = now + 4 * tokens_mod.DAY_MS
        events = [
            {"provider": "claude", "t": now - 1000, "project": "A", "tokens": 100,
             "input": 100, "output": 0, "cache_read": 0, "cache_write": 0,
             "cost": 1.5, "model": "sonnet", "cwd": "/a"},
            {"provider": "agy", "t": now - 2000, "project": "A", "tokens": 50,
             "input": 40, "output": 10, "cache_read": 0, "cache_write": 0,
             "cost": tokens_mod.NO_PRICE, "model": "agy", "cwd": "/a"},
        ]
        with tempfile.TemporaryDirectory() as td:
            with mock.patch.object(tokens_mod, "home", return_value=td):
                with mock.patch.object(tokens_mod, "now_ms", return_value=now):
                    with mock.patch.object(tokens_mod, "collect_claude", return_value=[]):
                        with mock.patch.object(tokens_mod, "collect_codex", return_value=[]):
                            with mock.patch.object(tokens_mod, "collect_agy", return_value=[]):
                                tokens_mod.ensure_cache_version()
                                with open(tokens_mod.state_path(), "w") as f:
                                    for e in events:
                                        f.write(json.dumps(e) + "\n")
                                out = tokens_mod.build(
                                    "7d",
                                    [{"name": "A", "folders": ["/a"]}],
                                    {
                                        "claude": {"start": start, "end": end, "used": 10},
                                        "agy": {"start": start, "end": end, "used": 5},
                                    },
                                )
        self.assertEqual(out["totals"]["cost"], 1.5)
        self.assertEqual(out["totals"]["unpriced_tokens"], 50)
        self.assertEqual(out["totals"]["tokens"], 150)
        proj = next(p for p in out["projects"] if p["name"] == "A")
        self.assertEqual(proj["cost"], 1.5)
        self.assertEqual(proj["unpriced_tokens"], 50)


class RtkTests(unittest.TestCase):
    def test_parse_commands_text(self):
        sample = """
RTK Token Savings
By Command
────────────────────────────────────────────────────────────────────────
 1.  rtk grep                  10858    1.9M   39.5%   748ms  ████
 2.  rtk read                   5255  676.6K   14.7%     0ms  █
────────────────────────────────────────────────────────────────────────
Recent Commands
"""
        cmds = rtk_mod.parse_commands_text(sample)
        self.assertGreaterEqual(len(cmds), 2)
        self.assertEqual(cmds[0]["cmd"], "rtk grep")
        self.assertEqual(cmds[0]["count"], 10858)
        self.assertEqual(cmds[0]["saved"], 1.9e6)
        self.assertEqual(cmds[0]["pct"], 39.5)

    def test_group_cmd(self):
        self.assertEqual(
            rtk_mod.group_cmd("rtk dotnet build /Users/x/proj/App.csproj --no-restore"),
            "rtk dotnet build",
        )
        self.assertEqual(rtk_mod.group_cmd("rtk grep pattern"), "rtk grep pattern")
        # 4th word is real (not a path) — depth must stop at 3 tokens
        self.assertEqual(rtk_mod.group_cmd("rtk git log oneline"), "rtk git log")

    def test_group_commands_merges(self):
        rows = [
            {"cmd": "rtk dotnet build /a/b.csproj", "count": 2, "saved": 100, "pct": 50},
            {"cmd": "rtk dotnet build /c/d.csproj", "count": 3, "saved": 100, "pct": 25},
        ]
        got = rtk_mod.group_commands(rows)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["cmd"], "rtk dotnet build")
        self.assertEqual(got[0]["count"], 5)
        self.assertEqual(got[0]["saved"], 200)
        # raw = 100/0.5 + 100/0.25 = 200 + 400 = 600; pct = 200/600*100
        self.assertEqual(got[0]["pct"], 33.3)

    def test_group_commands_depth_and_limit_8(self):
        rows = [
            {"cmd": f"rtk tool{i} sub /path/{i}", "count": 1, "saved": 100 - i, "pct": 50}
            for i in range(12)
        ]
        got = rtk_mod.group_commands(rows)
        self.assertEqual(len(got), 8)
        self.assertTrue(all(c["cmd"].count(" ") == 2 for c in got))  # rtk <prog> <sub>
        # real 4th word must not be kept (depth 3)
        self.assertEqual(rtk_mod.group_cmd("rtk git log oneline"), "rtk git log")

    def test_num(self):
        self.assertEqual(rtk_mod._num("5.1M"), 5.1e6)
        self.assertEqual(rtk_mod._num("676.6K"), 676600.0)


class QuotaTests(unittest.TestCase):
    def test_limit_forecast(self):
        now = 1_000_000_000_000
        lim = quota_mod._limit("weekly", "Haftalık", 50, now + 3.5 * 24 * 3600_000, 7 * 24 * 3600_000, now, True)
        self.assertEqual(lim["id"], "weekly")
        self.assertIn("elapsed", lim)
        self.assertIn("forecast", lim)
        self.assertIn("duration_ms", lim)

    def test_codex_from_rpc_primary_secondary(self):
        now = 1_000_000_000_000
        result = {
            "rateLimits": {
                "limitId": "codex",
                "planType": "Plus",
                "primary": {"usedPercent": 12, "windowDurationMins": 300, "resetsAt": now / 1000 + 3600},
                "secondary": {"usedPercent": 32, "windowDurationMins": 10080, "resetsAt": now / 1000 + 86400},
            }
        }
        got = quota_mod._codex_from_rpc(result, now)
        self.assertTrue(got["ok"])
        self.assertEqual(got["plan"], "Plus")
        ids = [l["id"] for l in got["limits"]]
        self.assertIn("session", ids)
        self.assertIn("weekly", ids)
        self.assertTrue(all("label" not in l for l in got["limits"]))
        self.assertEqual(next(l for l in got["limits"] if l["id"] == "session")["duration_ms"], quota_mod.SESSION_MS)
        roles = {l["id"]: l["role"] for l in got["limits"]}
        self.assertEqual(roles["session"], "session")
        self.assertEqual(roles["weekly"], "weekly")
        self.assertTrue(all("label" not in lim for lim in got["limits"]))

    def test_codex_skip_expired_window(self):
        now = 1_000_000_000_000
        result = {
            "rateLimits": {
                "limitId": "codex",
                "primary": {"usedPercent": 12, "windowDurationMins": 300, "resetsAt": now / 1000 - 10},
                "secondary": {"usedPercent": 32, "windowDurationMins": 10080, "resetsAt": now / 1000 + 86400},
            }
        }
        got = quota_mod._codex_from_rpc(result, now, skip_expired=True)
        self.assertTrue(got["ok"])
        ids = [l["id"] for l in got["limits"]]
        self.assertNotIn("session", ids)
        self.assertIn("weekly", ids)

    def test_codex_free_plan_long_window_label_and_role(self):
        now = 1_000_000_000_000
        # 43200 min = 30 days; free plan single window
        result = {
            "rateLimits": {
                "limitId": "codex",
                "planType": "Free",
                "primary": {"usedPercent": 98, "windowDurationMins": 43200, "resetsAt": now / 1000 + 10 * 86400},
            }
        }
        got = quota_mod._codex_from_rpc(result, now)
        self.assertTrue(got["ok"])
        lim = got["limits"][0]
        self.assertEqual(lim["id"], "win_43200")
        self.assertEqual(lim["days"], 30)
        self.assertNotIn("label", lim)
        self.assertEqual(lim["role"], "weekly")  # longest fills weekly slot
        self.assertIn("forecast", lim)  # weekly role gets forecast

    def test_assign_roles_with_weekly(self):
        now = 1_000_000_000_000
        limits = [
            quota_mod._limit("session", "5 saatlik", 10, now + 3600_000, quota_mod.SESSION_MS, now),
            quota_mod._limit("weekly", "Haftalık", 40, now + 86400_000, quota_mod.WEEK_MS, now, True),
            quota_mod._limit("weekly_model", "X", 70, now + 86400_000, quota_mod.WEEK_MS, now),
        ]
        quota_mod.assign_roles(limits, now)
        by_id = {l["id"]: l["role"] for l in limits}
        self.assertEqual(by_id["session"], "session")
        self.assertEqual(by_id["weekly"], "weekly")
        self.assertEqual(by_id["weekly_model"], "model")
        self.assertEqual(sum(1 for l in limits if l["role"] == "weekly"), 1)

    def test_assign_roles_without_weekly_uses_longest(self):
        now = 1_000_000_000_000
        limits = [
            quota_mod._limit("session", "5 saatlik", 10, now + 3600_000, quota_mod.SESSION_MS, now),
            quota_mod._limit("win_43200", "30 günlük", 90, now + 10 * 86400_000, 30 * 86400_000, now),
        ]
        quota_mod.assign_roles(limits, now)
        by_id = {l["id"]: l["role"] for l in limits}
        self.assertEqual(by_id["session"], "session")
        self.assertEqual(by_id["win_43200"], "weekly")

    def test_assign_roles_requires_strictly_more_than_24_hours(self):
        for duration, expected in [(quota_mod.DAY_MS, "session"), (quota_mod.DAY_MS + 1, "weekly")]:
            limits = [{"id": "window", "duration_ms": duration, "used": 10}]
            quota_mod.assign_roles(limits, 1_000_000)
            self.assertEqual(limits[0]["role"], expected, duration)

    def test_assign_roles_single_window(self):
        now = 1_000_000_000_000
        limits = [
            quota_mod._limit("win_43200", "30 günlük", 50, now + 86400_000, 30 * 86400_000, now),
        ]
        quota_mod.assign_roles(limits, now)
        self.assertEqual(limits[0]["role"], "weekly")

    def test_assign_roles_short_window_not_weekly(self):
        """Only windows >24h may promote to weekly when id weekly is absent."""
        now = 1_000_000_000_000
        limits = [
            quota_mod._limit("session", "5 saatlik", 10, now + 3600_000, quota_mod.SESSION_MS, now),
        ]
        quota_mod.assign_roles(limits, now)
        self.assertEqual(limits[0]["role"], "session")
        self.assertNotIn("forecast", limits[0])

    def test_assign_roles_weekly_id_beats_longer_window(self):
        now = 1_000_000_000_000
        limits = [
            quota_mod._limit("weekly", "Haftalık", 40, now + 86400_000, quota_mod.WEEK_MS, now, True),
            quota_mod._limit("win_99999", "60 günlük", 90, now + 20 * 86400_000, 60 * 86400_000, now),
        ]
        quota_mod.assign_roles(limits, now)
        by_id = {l["id"]: l["role"] for l in limits}
        self.assertEqual(by_id["weekly"], "weekly")
        self.assertEqual(by_id["win_99999"], "session")

    def test_claude_weekly_all_sample_parse(self):
        now = 1_700_000_000_000
        # ~62% of week elapsed → forecast present
        week_reset = now + int(0.38 * quota_mod.WEEK_MS)
        sess_reset = now + int(0.5 * quota_mod.SESSION_MS)
        sample = {
            "type": "control_response",
            "response": {
                "subtype": "success",
                "response": {
                    "subscription_type": "pro",
                    "rate_limits": {
                        "limits": [
                            {"kind": "session", "percent": 12, "resets_at": sess_reset},
                            {"kind": "weekly_all", "percent": 59, "resets_at": week_reset},
                            {
                                "kind": "weekly_scoped",
                                "percent": 74,
                                "resets_at": week_reset,
                                "scope": {"model": {"display_name": "Fable"}},
                            },
                        ],
                    },
                },
            },
        }
        out_lines = json.dumps(sample) + "\n"

        def fake_run(*_a, **_k):
            return 0, out_lines, ""

        with mock.patch.object(quota_mod, "which", return_value="/bin/claude"):
            with mock.patch.object(quota_mod, "run", side_effect=fake_run):
                got = quota_mod.fetch_claude(now)
        self.assertTrue(got["ok"])
        by_id = {l["id"]: l for l in got["limits"]}
        self.assertEqual(by_id["weekly"]["used"], 59)
        self.assertEqual(by_id["weekly"]["role"], "weekly")
        self.assertIn("forecast", by_id["weekly"])
        self.assertEqual(by_id["weekly_model"]["role"], "model")
        self.assertEqual(by_id["session"]["role"], "session")

    def test_weekly_model_dedup(self):
        now = 1_000_000_000_000
        limits = []
        quota_mod._add_weekly_model(limits, "A", 40, now + 86400_000, now)
        quota_mod._add_weekly_model(limits, "B", 70, now + 86400_000, now)
        self.assertEqual(len([l for l in limits if l["id"] == "weekly_model"]), 1)
        self.assertEqual(limits[0]["used"], 70)

    def test_fetch_agy_used_from_remaining(self):
        """used = (1 - remaining_fraction) * 100 — fixed expected values, no formula in assert."""
        now = 1_700_000_000_000
        sample = {
            "status": "SUCCESS",
            "command": {
                "data": {
                    "groups": [{
                        "buckets": [
                            {
                                "id": "gemini-5h",
                                "remaining_fraction": 0.88,
                                "reset_time": "2026-12-01T12:00:00Z",
                            },
                            {
                                "id": "gemini-weekly",
                                "remaining_fraction": 0.85,
                                "reset_time": "2026-12-07T12:45:02Z",
                            },
                        ],
                    }],
                },
            },
        }

        def fake_run(*_a, **_k):
            return 0, json.dumps(sample) + "\n", ""

        with mock.patch.object(quota_mod, "which", return_value="/bin/agy"):
            with mock.patch.object(quota_mod, "run", side_effect=fake_run):
                got = quota_mod.fetch_agy(now)
        self.assertTrue(got["ok"])
        by_id = {l["id"]: l for l in got["limits"]}
        self.assertEqual(by_id["weekly"]["used"], 15)
        self.assertEqual(by_id["session"]["used"], 12)

    def test_agy_lists_an_untouched_group_without_a_reset(self):
        buckets = [
            {"id": "gemini-weekly", "remaining_fraction": 0.8, "reset_time": "2026-12-07T12:00:00Z"},
            {"id": "3p-weekly", "remaining_fraction": 1},
        ]
        got = quota_mod._agy_limits(buckets, {b["id"]: b for b in buckets}, 0)
        self.assertEqual([(l["id"], l["scope"], l["used"], "resets_at" in l) for l in got], [("weekly", "gemini", 20, True), ("weekly_model", "other_models", 0, False)])

    def test_agy_skips_epoch_reset_bucket(self):
        # Without the epoch filter, used 3p-weekly (remaining 0.5) would win over
        # unused x-weekly (remaining 1). Filter must skip epoch and pick x-weekly.
        buckets = [
            {"id": "3p-weekly", "remaining_fraction": 0.5, "reset_time": "1970-01-01T00:00:00Z"},
            {"id": "x-weekly", "remaining_fraction": 1.0, "reset_time": "2026-12-07T12:00:00Z"},
        ]
        by_id = {b["id"]: b for b in buckets}
        limits = quota_mod._agy_limits(buckets, by_id, 0)
        self.assertEqual(sum(1 for l in limits if l["id"] == "weekly"), 1)
        picked = quota_mod._pick_agy_weekly(buckets, by_id)
        self.assertEqual(picked["id"], "x-weekly")

    def test_codex_app_server_two_replies_one_chunk(self):
        """Fake server writes id1+id2 in a single write; client must still see id2."""
        with tempfile.TemporaryDirectory() as td:
            fake = os.path.join(td, "fake-codex")
            with open(fake, "w") as f:
                f.write(textwrap.dedent("""\
                    #!/usr/bin/env python3
                    import sys
                    if len(sys.argv) > 1 and sys.argv[1] == "app-server":
                        # one kernel write, two JSON-RPC replies
                        sys.stdout.write(
                            '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}\\n'
                            '{"jsonrpc":"2.0","id":2,"result":{"rateLimits":{'
                            '"limitId":"codex","planType":"Free",'
                            '"primary":{"usedPercent":42,"windowDurationMins":43200,'
                            '"resetsAt":2000000000}}}}\\n'
                        )
                        sys.stdout.flush()
                        # keep stdin open briefly like real app-server
                        try:
                            sys.stdin.read(1)
                        except Exception:
                            pass
                        sys.exit(0)
                    sys.exit(1)
                """))
            os.chmod(fake, 0o755)
            result = quota_mod._codex_app_server(fake, timeout=5)
            self.assertIsNotNone(result)
            self.assertIn("rateLimits", result)
            got = quota_mod._codex_from_rpc(result, 1_000_000_000_000)
            self.assertTrue(got["ok"])
            self.assertEqual(got["limits"][0]["used"], 42)


class OpsTests(unittest.TestCase):
    def test_parse_vm_stat_excludes_inactive(self):
        sample = """Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               5938.
Pages active:                           609318.
Pages inactive:                         604685.
Pages speculative:                        2861.
Pages wired down:                       293873.
Pages occupied by compressor:           787291.
"""
        mem = ops_mod.parse_vm_stat(sample)
        used = 609318 + 293873 + 787291
        free = 5938 + 2861
        inactive = 604685
        expected = 100.0 * used / (used + free + inactive)
        self.assertAlmostEqual(mem, expected, places=5)
        # inactive-inclusive formula would be higher — ensure we differ
        wrong = 100.0 * (used + inactive) / (used + free + inactive)
        self.assertLess(mem, wrong)

    def test_cpu_from_top_empty_returns_none(self):
        self.assertIsNone(ops_mod._cpu_from_top(""))
        self.assertIsNone(ops_mod._cpu_from_top("no cpu here"))

    def test_cpu_from_top_parses_last_sample(self):
        text = (
            "CPU usage: 1.0% user, 2.0% sys, 97.0% idle\n"
            "CPU usage: 40.0% user, 10.0% sys, 50.0% idle\n"
        )
        self.assertEqual(ops_mod._cpu_from_top(text), 50.0)

    def test_cpu_from_ps_accepts_locale_comma(self):
        sample = "  0,4\n  12,5\n  1,0\n"
        with mock.patch.object(ops_mod, "run", side_effect=[(0, sample, ""), (0, "2\n", "")]):
            self.assertAlmostEqual(ops_mod._cpu_from_ps(), 6.95)

    def test_macos_cpu_is_null_when_ps_and_top_fail(self):
        with mock.patch.object(ops_mod, "run", return_value=(1, "", "failed")), \
             mock.patch.object(ops_mod, "disk_pct", return_value=0), \
             mock.patch.object(ops_mod, "load1", return_value=0):
            self.assertIsNone(ops_mod.macos()["cpu"])


class SkillsLogTests(unittest.TestCase):
    def test_parse_log_jsonl(self):
        text = "\n".join([
            json.dumps({"ts": "2026-12-01T10:00:00+03:00", "cmd": "sync", "args": {"targets_total": 13}, "status": "ok", "ms": 10}),
            json.dumps({"ts": "2026-12-01T11:00:00+03:00", "cmd": "diff", "args": {}, "status": "ok", "ms": 2}),
            json.dumps({"ts": "2026-11-30T11:00:00+03:00", "cmd": "check", "args": {}, "status": "ok", "ms": 1}),
        ])
        now = int(__import__("datetime").datetime.fromisoformat("2026-12-01T12:00:00+03:00").timestamp() * 1000)
        last, rows = skills_mod.parse_log_jsonl(text, now)
        self.assertIsInstance(last, int)
        self.assertTrue(any("diff" in r["text"] for r in rows))
        self.assertFalse(any("check" in r["text"] for r in rows))  # yesterday


class PluginTargetTests(unittest.TestCase):
    def _state(self, home, plugin_id, text):
        folder = os.path.join(home, ".local", "state", "skillshare", "plugins", plugin_id)
        os.makedirs(folder)
        with open(os.path.join(folder, "state.json"), "w", encoding="utf-8") as f:
            f.write(text)

    def test_state_json_targets_and_version(self):
        good = json.dumps({
            "version": 1,
            "bindings": {
                "ponytail": {
                    "claude": {"applied": {"binding": {"id": "x", "version": ""}}},
                    "codex": {"applied": {"binding": {"id": "y", "version": "5.3.3"}}},
                    "copilot": {"applied": {"binding": {"id": "z", "version": "5.3.3"}}},
                    "antigravity-cli": {"applied": {"binding": {"id": "a"}}},
                    "flag": {"applied": True},
                    "bare": {"applied": {}},
                    "cursor": {"pending": True},
                    "weird": 1,
                },
                "other": "not-a-dict",
            },
        })
        with tempfile.TemporaryDirectory() as home:
            self._state(home, "good", good)
            self._state(home, "bad", "{not json")
            self._state(home, "odd", json.dumps({"bindings": []}))
            self._state(home, "list", json.dumps([1, 2]))
            with mock.patch.object(_common, "home", return_value=home), \
                 mock.patch.object(_common, "run", return_value=(0, "✓ ponytail injected · x\n", "")) as run:
                targets, version = _common.plugin_targets("ponytail")
                other, _ = _common.plugin_targets("other")
                self.assertEqual(rtk_mod.ponytail_agents_from_plugin(), targets)
        self.assertEqual(targets, {"claude", "codex", "copilot", "antigravity-cli", "flag", "bare"})
        self.assertEqual(other, set())
        self.assertEqual(version, "5.3.3")
        run.assert_not_called()

    def test_missing_state_falls_back_to_plugin_list(self):
        text = "✓ ponytail claude hooks\nponytail codex · skills\nsee ponytail docs\n"
        with tempfile.TemporaryDirectory() as home, \
             mock.patch.object(_common, "home", return_value=home), \
             mock.patch.object(_common, "run", return_value=(0, text, "")) as run:
            targets, version = _common.plugin_targets("ponytail")
        self.assertEqual(targets, {"claude", "codex"})
        self.assertIsNone(version)
        run.assert_called_once()
        self.assertEqual(run.call_args.args[0], ["skillshare", "plugin", "list", "-g"])

    def test_update_notice_from_list_stderr(self):
        def fake_run(argv, timeout=25, input_text=None):
            if "status" in argv:
                return 0, json.dumps({"skill_count": 0, "targets": []}), ""
            if "--json" in argv and "list" in argv:
                return 0, "[]", "Update available: 0.35.0 -> 0.36.1\n"
            if "--version" in argv:
                return 0, "skillshare 0.35.0\n", ""
            return 0, "", ""

        captured = []
        with tempfile.TemporaryDirectory() as home:
            self._state(home, "good", json.dumps({
                "version": 1,
                "bindings": {"ponytail": {"claude": {"applied": {"binding": {"version": "5.3.3"}}}}},
            }))
            with mock.patch.object(skills_mod, "which", return_value="skillshare"), \
                 mock.patch.object(skills_mod, "home", return_value=home), \
                 mock.patch.object(_common, "home", return_value=home), \
                 mock.patch.object(skills_mod, "run", side_effect=fake_run), \
                 mock.patch.object(_common, "run", return_value=(0, "", "")), \
                 mock.patch.object(skills_mod, "emit", side_effect=captured.append):
                skills_mod.main()
        self.assertEqual(captured[0]["version"], {"cli": "0.35.0", "latest": "0.36.1"})
        self.assertEqual(captured[0]["library"][0]["name"], "ponytail 5.3.3")

    def test_update_notice_from_plain_list_when_json_is_quiet(self):
        def fake_run(argv, timeout=25, input_text=None):
            if "status" in argv:
                return 0, json.dumps({"skill_count": 0, "targets": []}), ""
            if "--json" in argv and "list" in argv:
                return 0, "[]", ""
            if argv[:2] == ["skillshare", "list"]:
                return 0, "Skills\n", "! Update available: 0.35.0 -> 0.36.1\n"
            if "--version" in argv:
                return 0, "skillshare 0.35.0\n", ""
            return 0, "", ""

        captured = []
        with tempfile.TemporaryDirectory() as home:
            self._state(home, "good", json.dumps({"version": 1, "bindings": {}}))
            with mock.patch.object(skills_mod, "which", return_value="skillshare"), \
                 mock.patch.object(skills_mod, "home", return_value=home), \
                 mock.patch.object(_common, "home", return_value=home), \
                 mock.patch.object(skills_mod, "run", side_effect=fake_run), \
                 mock.patch.object(_common, "run", return_value=(0, "", "")), \
                 mock.patch.object(skills_mod, "emit", side_effect=captured.append):
                skills_mod.main()
        self.assertEqual(captured[0]["version"]["latest"], "0.36.1")


class OpsImportTests(unittest.TestCase):
    def test_ops_emits_json(self):
        path = os.path.join(HERE, "ops.py")
        p = subprocess.run(
            [sys.executable, "-I", path],
            capture_output=True, text=True, timeout=30,
        )
        data = json.loads(p.stdout.strip().splitlines()[-1])
        for k in ("cpu", "mem", "disk", "load", "uptime_s", "os"):
            self.assertIn(k, data)


class CtxModeTests(unittest.TestCase):
    EVENTS = """CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL,
        worktree TEXT NOT NULL, agent TEXT NOT NULL, kind TEXT NOT NULL, tool TEXT, turn INTEGER NOT NULL,
        sandbox_bytes INTEGER NOT NULL DEFAULT 0, returned_bytes INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, accessed_at INTEGER NOT NULL, subagent TEXT)"""

    def _db(self, path, rows):
        import sqlite3
        conn = sqlite3.connect(path)
        conn.execute(self.EVENTS)
        conn.executemany(
            "INSERT INTO events (session_id, worktree, agent, kind, tool, turn, sandbox_bytes, returned_bytes,"
            " created_at, accessed_at) VALUES ('s', '/w', 'claude-code', ?, ?, 0, ?, ?, ?, ?)",
            [(k, t, p, r, at, at) for k, t, p, r, at in rows],
        )
        conn.commit()
        conn.close()

    def test_summarize_matches_ctx_stats_rules(self):
        rows = [
            ("2026-12-18", "Bash", "s1", 3, 1000, 400),
            ("2026-12-19", "Bash", "s1", 1, 500, 100),
            ("2026-12-19", "ctx_index", "s1", 1, 2000, 0),
            ("2026-12-19", "ctx_search", "s1", 2, 0, 1500),  # search returns indexed text: merged with index
            ("2026-12-19", "ctx_execute", "s1", 1, 50, 300),  # returned more than made: tool clamps to 0, not listed
        ]
        got = ctxmode_mod.summarize(rows)
        self.assertEqual(got["summary"], {"calls": 8, "produced": 3550, "returned": 2300, "saved": 1250, "pct": 35.2})
        self.assertEqual(got["daily"], [{"date": "2026-12-18", "saved": 600}, {"date": "2026-12-19", "saved": 650}])
        self.assertEqual([t["tool"] for t in got["tools"]], ["Bash", "ctx_index + search"])
        self.assertEqual(got["tools"][0], {"tool": "Bash", "count": 4, "saved": 1000, "pct": 66.7})
        self.assertEqual(got["tools"][1]["count"], 3)
        self.assertEqual(ctxmode_mod.summarize([])["summary"]["pct"], 0.0)

    def test_search_only_session_does_not_cancel_other_savings(self):
        rows = [
            ("2026-12-19", "Bash", "s1", 1, 9000, 0),
            ("2026-12-19", "ctx_search", "s2", 1, 0, 12000),
        ]
        got = ctxmode_mod.summarize(rows)
        self.assertEqual(got["summary"]["saved"], 9000)
        self.assertEqual(got["daily"], [{"date": "2026-12-19", "saved": 9000}])

    def test_summarize_keeps_last_days_and_top_tools(self):
        rows = [(f"2026-11-{d:02d}", f"t{d}", "s", 1, 100 + d, 0) for d in range(1, 31)]
        rows += [(f"2026-10-{d:02d}", "old", "s", 1, 10, 0) for d in range(1, 6)]
        got = ctxmode_mod.summarize(rows, days=30, limit=8)
        self.assertEqual(len(got["daily"]), 30)
        self.assertEqual(got["daily"][0]["date"], "2026-11-01")
        self.assertEqual(len(got["tools"]), 8)
        self.assertEqual(got["tools"][0]["tool"], "t30")

    def test_main_reads_every_project_read_only_and_skips_bad_db(self):
        # 00:30 local: a UTC date would be the day before on this machine (UTC+3)
        day_ms = int(datetime.datetime(2026, 12, 19, 0, 30).timestamp() * 1000)
        with tempfile.TemporaryDirectory() as home:
            root = os.path.join(home, ".context-mode", "projects")
            for name in ("a", "b", "bad"):
                os.makedirs(os.path.join(root, name))
            self._db(os.path.join(root, "a", "context.db"), [
                ("cmd", "Bash", 900, 100, day_ms),
                ("cmd", "ctx_stats", 0, 2000, day_ms),  # ctx_stats itself is not counted
                ("cost", "Bash", 5000, 0, day_ms),  # cost rows are not calls
                ("prompt", None, 7000, 0, day_ms),  # no tool: not a call
            ])
            self._db(os.path.join(root, "b", "context.db"), [("index", "Read", 1000, 0, day_ms)])
            with open(os.path.join(root, "bad", "context.db"), "w") as f:
                f.write("not sqlite")
            before = {p: os.path.getmtime(os.path.join(root, p, "context.db")) for p in ("a", "b")}
            out = io.StringIO()
            with mock.patch.object(ctxmode_mod, "home", return_value=home), mock.patch("sys.stdout", out):
                ctxmode_mod.main()
            after = {p: os.path.getmtime(os.path.join(root, p, "context.db")) for p in ("a", "b")}
        data = json.loads(out.getvalue())
        self.assertEqual(data["summary"], {
            "calls": 2, "produced": 1900, "returned": 100, "saved": 1800, "pct": 94.7, "projects": 2, "skipped": 1})
        self.assertEqual(data["daily"], [{"date": "2026-12-19", "saved": 1800}])
        self.assertEqual(before, after)

    def test_main_errors_when_every_db_is_unreadable(self):
        with tempfile.TemporaryDirectory() as home:
            path = os.path.join(home, ".context-mode", "projects", "a")
            os.makedirs(path)
            with open(os.path.join(path, "context.db"), "w") as f:
                f.write("not sqlite")
            out = io.StringIO()
            with mock.patch.object(ctxmode_mod, "home", return_value=home), mock.patch("sys.stdout", out), \
                 self.assertRaises(SystemExit):
                ctxmode_mod.main()
        self.assertEqual(json.loads(out.getvalue()), {"error": "context-mode data unreadable"})

    def test_main_without_context_mode_fails_cleanly(self):
        out = io.StringIO()
        with tempfile.TemporaryDirectory() as home, \
             mock.patch.object(ctxmode_mod, "home", return_value=home), mock.patch("sys.stdout", out), \
             self.assertRaises(SystemExit):
            ctxmode_mod.main()
        self.assertEqual(json.loads(out.getvalue()), {"error": "context-mode not installed"})

    def test_rtk_coverage_has_context_mode_column(self):
        def targets(name):
            return ({"claude", "antigravity-cli"} if name == "context-mode" else {"codex"}), None
        with tempfile.TemporaryDirectory() as home:
            os.makedirs(os.path.join(home, ".cursor"))
            with open(os.path.join(home, ".cursor", "hooks.json"), "w") as f:
                f.write("ponytail")  # Cursor ponytail hint must not leak into the context-mode column
            with mock.patch.object(rtk_mod, "home", return_value=home), \
                 mock.patch.object(rtk_mod, "plugin_targets", side_effect=targets):
                rows = {r["agent"]: r for r in rtk_mod.build_coverage()}
        self.assertEqual(rows["Claude Code"]["ctx"], "full")
        self.assertEqual(rows["Antigravity"]["ctx"], "full")
        self.assertEqual(rows["Codex"]["ctx"], "none")
        self.assertEqual(rows["Cursor"]["ctx"], "none")
        self.assertEqual(rows["Cursor"]["ponytail"], "partial")
        self.assertEqual(rows["Codex"]["ponytail"], "full")


if __name__ == "__main__":
    unittest.main()
