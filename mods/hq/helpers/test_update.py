#!/usr/bin/env python3
"""update.py version compare, and install.sh's install.json. No real network, no real home."""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import update as update_mod  # noqa: E402


def _resolved(path: str) -> str:
    out = subprocess.run(["sh", "-c", 'cd "$1" && pwd', "sh", path], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def _stamp(path: str):
    if not os.path.exists(path):
        return None
    st = os.stat(path)
    return (st.st_mtime_ns, st.st_size)


def _home_stamps():
    home = os.path.expanduser("~")
    return (
        _stamp(os.path.join(home, ".config", "herdr-app", "mods", "hq", "install.json")),
        _stamp(os.path.join(home, ".local", "bin", "hq-send")),
    )


class VersionTests(unittest.TestCase):
    def test_numeric_compare_not_string_sort(self):
        self.assertTrue(update_mod.is_newer("v0.9.1", "v0.10.0"))
        self.assertFalse(update_mod.is_newer("v0.10.0", "v0.9.1"))
        self.assertFalse(update_mod.is_newer("v0.10.0", "v0.10.0"))
        self.assertFalse(update_mod.is_newer("", "v0.3.0"))

    def test_describe_suffix_is_the_base_release(self):
        self.assertEqual(update_mod.base_version("v0.2.0-3-gabc"), "v0.2.0")
        self.assertEqual(update_mod.base_version("v0.2.0"), "v0.2.0")
        self.assertEqual(update_mod.base_version("abc1234"), "")
        self.assertEqual(update_mod.base_version("v0.2.0-rc.1"), "")

    def test_junk_tags_are_ignored(self):
        text = "\n".join([
            "aaa\trefs/tags/v0.9.1",
            "bbb\trefs/tags/v0.10.0-rc.1",
            "ccc\trefs/tags/nope",
            "ddd\trefs/tags/v1.2",
            "eee\trefs/tags/v0.10.0^{}",
            "fff\trefs/tags/v0.10.0",
        ])
        self.assertEqual(update_mod.highest_tag(text), "v0.10.0")

    def test_highest_tag_is_not_the_last_line_or_a_nested_name(self):
        text = "\n".join([
            "aaa\trefs/tags/v0.10.0",
            "bbb\trefs/tags/release/v9.0.0",
            "ccc\trefs/tags/v0.2.0",
        ])
        self.assertEqual(update_mod.highest_tag(text), "v0.10.0")

    def test_describe_base_is_older_than_the_next_release(self):
        self.assertTrue(update_mod.is_newer(update_mod.base_version("v0.2.0-3-gabc"), "v0.3.0"))


class CheckTests(unittest.TestCase):
    def _install(self, payload):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = os.path.join(tmp.name, "install.json")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(payload if isinstance(payload, str) else json.dumps(payload))
        return path

    def test_missing_install_json_is_empty(self):
        missing = os.path.join(tempfile.gettempdir(), "hq-update-no-such-install.json")
        self.assertEqual(update_mod.from_file(missing), {})

    def test_script_without_install_json_prints_empty_object(self):
        with tempfile.TemporaryDirectory() as tmp:
            helpers = os.path.join(tmp, "mods", "hq", "helpers")
            os.makedirs(helpers)
            shutil.copy(os.path.join(HERE, "update.py"), helpers)
            shutil.copy(os.path.join(HERE, "_common.py"), helpers)
            proc = subprocess.run(
                [sys.executable, "-I", os.path.join(helpers, "update.py")],
                capture_output=True, text=True, timeout=15,
            )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout), {})

    def test_bad_json_is_not_newer(self):
        path = self._install("{bad")
        with mock.patch("update.run", side_effect=AssertionError("git")):
            out = update_mod.from_file(path)
        self.assertEqual(out["error"], "install.json")
        self.assertFalse(out["newer"])

    def test_non_dict_install_json_is_not_newer(self):
        path = self._install([])
        with mock.patch("update.run", side_effect=AssertionError("git")):
            out = update_mod.from_file(path)
        self.assertEqual(out["error"], "install.json")
        self.assertFalse(out["newer"])

    def test_missing_source_is_not_newer(self):
        path = self._install({"version": "v0.2.0"})
        with mock.patch("update.run", side_effect=AssertionError("git")):
            out = update_mod.from_file(path)
        self.assertEqual(out["current"], "v0.2.0")
        self.assertEqual(out["error"], "install.json")
        self.assertFalse(out["newer"])

    def test_git_failure_is_not_newer(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "install.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"version": "v0.2.0-3-gabc", "source": "/src"}, fh)
            with mock.patch("update.run", return_value=(128, "", "fatal: no origin")):
                out = update_mod.from_file(path)
        self.assertEqual(out["current"], "v0.2.0")
        self.assertFalse(out["newer"])
        self.assertEqual(out["error"], "fatal: no origin")
        self.assertNotIn("latest", out)

    def test_remote_tags_pick_the_highest_release(self):
        listing = "aaa\trefs/tags/v0.2.0\nbbb\trefs/tags/v0.3.0-rc.1\nccc\trefs/tags/v1.2\nddd\trefs/tags/v0.3.0\n"
        seen = {}

        def fake(argv, timeout=25, input_text=None):
            seen["argv"] = argv
            seen["timeout"] = timeout
            return 0, listing, ""

        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "install.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"version": "v0.2.0-3-gabc", "source": "/src"}, fh)
            with mock.patch("update.run", fake):
                out = update_mod.from_file(path)
        self.assertEqual(seen["argv"], ["git", "-C", "/src", "ls-remote", "--tags", "--refs", "origin"])
        self.assertEqual(seen["timeout"], 20)
        self.assertEqual(os.environ.get("GIT_TERMINAL_PROMPT"), "0")
        self.assertEqual(os.environ.get("GIT_SSH_COMMAND"), "ssh -o BatchMode=yes")
        self.assertEqual(out["current"], "v0.2.0")
        self.assertEqual(out["latest"], "v0.3.0")
        self.assertTrue(out["newer"])
        self.assertEqual(out["source"], "/src")
        self.assertNotIn("error", out)


class InstallScriptTests(unittest.TestCase):
    def _run(self, script: str, src: str):
        before = _home_stamps()
        with tempfile.TemporaryDirectory() as tmp:
            home = os.path.join(tmp, "home")
            app = os.path.join(tmp, "herdr")
            os.makedirs(home)
            env = os.environ.copy()
            env["HOME"] = home
            env["HERDR_APP_HOME"] = app
            env["GIT_TERMINAL_PROMPT"] = "0"
            proc = subprocess.run(["sh", script], cwd=src, env=env, capture_output=True, text=True, timeout=120)
            install_json = os.path.join(app, "mods", "hq", "install.json")
            self.assertTrue(os.path.isfile(install_json), proc.stderr)
            with open(install_json, encoding="utf-8") as fh:
                info = json.loads(fh.read())
            self.assertTrue(os.path.isfile(os.path.join(home, ".local", "bin", "hq-send")))
        self.assertEqual(_home_stamps(), before, "install.sh touched the real home")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return info

    def test_install_json_records_describe_and_source(self):
        info = self._run(os.path.join(ROOT, "install.sh"), ROOT)
        described = subprocess.run(
            ["git", "-C", ROOT, "describe", "--tags", "--always"],
            capture_output=True, text=True, check=True,
        )
        self.assertEqual(set(info), {"version", "source"})
        self.assertEqual(info["source"], _resolved(ROOT))
        self.assertEqual(info["version"], described.stdout.strip())

    def test_install_json_version_empty_when_not_a_clone(self):
        with tempfile.TemporaryDirectory() as src:
            for rel in ("mods/hq", "mods/hq-tabs", "mods/hq-toast", "mods/hq-graph", "mods/hq-issues", "layouts", "bin", "themes"):
                os.makedirs(os.path.join(src, rel))
            for rel, text in (("layouts/agent-hq.json", "{}\n"), ("themes/agent-hq-night.json", "{}\n"), ("bin/hq-send", "#!/bin/sh\n")):
                with open(os.path.join(src, rel), "w", encoding="utf-8") as fh:
                    fh.write(text)
            with open(os.path.join(src, "layouts", "agent-hq.png"), "wb") as fh:
                fh.write(b"png")
            sender = os.path.join(src, "bin", "hq-send")
            os.chmod(sender, os.stat(sender).st_mode | stat.S_IEXEC)
            script = os.path.join(src, "install.sh")
            shutil.copy(os.path.join(ROOT, "install.sh"), script)
            os.chmod(script, os.stat(script).st_mode | stat.S_IEXEC)
            resolved = _resolved(src)
            info = self._run(script, src)
            self.assertEqual(info["version"], "")
            self.assertEqual(info["source"], resolved)
