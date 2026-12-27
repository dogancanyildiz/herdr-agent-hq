"""today.py's reading of GitHub's reply and orbit.py against a local server: no network, no keychain."""
from __future__ import annotations

import http.server
import json
import os
import sys
import threading
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import orbit  # noqa: E402
import today  # noqa: E402

NOW = 1_798_000_000_000


def iso(ago_h):
    return today.time.strftime("%Y-%m-%dT%H:%M:%SZ", today.time.gmtime(NOW / 1000 - ago_h * 3600))


def roll(state, *checks):
    return {"target": {"statusCheckRollup": {"state": state, "contexts": {"nodes": [{"name": n, "conclusion": c} for n, c in checks]}}}}


class GitHub(unittest.TestCase):
    def test_reading(self):
        def pr(**kw):
            return {"isDraft": False, "mergeable": "MERGEABLE", "statusCheckRollup": {"state": "SUCCESS"}, **kw}
        repo = {"dev": roll("FAILURE", ("lint", "SUCCESS"), ("test", "FAILURE")), "main": roll("SUCCESS"),
                "open": {"nodes": [pr(), pr(isDraft=True), pr(mergeable="CONFLICTING"), pr(statusCheckRollup={"state": "PENDING"}), pr(statusCheckRollup=None)]},
                "merged": {"nodes": [{"mergedAt": iso(1), "headRefName": "x"}, {"mergedAt": iso(1), "headRefName": "dev"}, {"mergedAt": iso(25), "headRefName": "y"}]},
                "releases": {"nodes": [{"publishedAt": iso(2), "isDraft": False}, {"publishedAt": None, "isDraft": True}]}}
        self.assertEqual(today.reading(repo, NOW), {"ci": {"state": "fail", "check": "test"}, "ready": 1, "merged": 1, "releases": 1})
        self.assertEqual(today.ci_state({"dev": None, "main": roll("PENDING")}), {"state": "run", "check": None})
        self.assertEqual(today.ci_state({"dev": roll("SUCCESS"), "main": roll("FAILURE", ("e2e", "FAILURE"))}), {"state": "fail", "check": "e2e"})
        self.assertIsNone(today.ci_state({"main": {"target": {"statusCheckRollup": None}}}))

    def test_runners(self):
        r = mock.Mock()
        r.gh.side_effect = [{"runners": [{"name": "a", "status": "online", "busy": True}, {"name": "b", "status": "offline", "busy": False}, {"name": "c", "status": "online", "busy": False}]},
                            {"workflow_runs": [{"created_at": iso(1)}, {"created_at": iso(2)}]}]
        got = today.runners(r, ("o", "n"))
        self.assertEqual([x["state"] for x in got["list"]], ["busy", "off", "idle"])
        self.assertEqual((got["queued"], got["queued_since"]), (2, NOW - 7_200_000))
        r.gh.side_effect = today.Unread("github")
        self.assertIsNone(today.runners(r, ("o", "n")))


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):  # what urllib makes of a followed 302
        self.server.seen.append((self.path, "GET", self.headers["Authorization"]))
        self.send_error(404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.seen.append((self.path, body["method"], self.headers["Authorization"]))
        if self.server.answer:
            self.send_response(self.server.answer)
            self.send_header("Location", "/elsewhere")
            self.end_headers()
            return
        page = body.get("params", {}).get("arguments", {}).get("cursor")
        task = {"identifier": "A-2" if page else "A-1", "title": "t", "due_at": "2020-01-01", "completed_at": None, "url": "https://x", "description": "private"}
        result = {"content": [{"type": "text", "text": json.dumps({"items": [task], "next_cursor": None if page else "c"})}]}
        text = json.dumps({"jsonrpc": "2.0", "id": body.get("id"), "result": result})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream" if page else "application/json")
        self.end_headers()
        self.wfile.write((f"event: message\ndata: {text}\n\n" if page else text).encode())

    def log_message(self, *_args):
        pass


class OrbitTasks(unittest.TestCase):
    def setUp(self):
        self.server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        self.server.seen, self.server.answer = [], None
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_port}/mcp"

    def collect(self):
        out = []
        with mock.patch.object(orbit, "account", return_value=(self.url, "KEY")), mock.patch.object(orbit, "emit", out.append), mock.patch.object(orbit, "fail", lambda m: out.append({"error": m})):
            orbit.main()
        return out[0]

    def test_every_page_in_either_format_without_descriptions_or_the_key(self):
        got = self.collect()
        self.assertEqual([x["id"] for x in got["tasks"]], ["A-1", "A-2"])
        self.assertNotIn("private", json.dumps(got))
        self.assertNotIn("KEY", json.dumps(got))

    def test_a_refused_key_and_a_redirect(self):
        self.server.answer = 401
        self.assertEqual(self.collect(), {"error": "auth"})
        for code in (302, 307):
            self.server.answer, self.server.seen = code, []
            self.assertEqual(self.collect(), {"error": "http"})
            self.assertEqual([p for p, *_ in self.server.seen], ["/mcp"])

    def test_which_tasks_are_due(self):
        def task(n, due, done=None):
            return {"identifier": n, "title": n, "due_at": due, "completed_at": done, "url": "u"}
        got = orbit.due_tasks([task("today", "2026-12-27"), task("late", "2026-12-20"), task("next", "2026-12-28"), task("none", None), task("done", "2026-12-20", "x")], "2026-12-27")
        self.assertEqual([x["id"] for x in got], ["late", "today"])

    def test_the_account_is_an_https_address(self):
        with mock.patch.object(orbit, "run", return_value=(0, '    "acct"<blob>="http://x/mcp"\n', "")):
            self.assertIsNone(orbit.account())
        with mock.patch.object(orbit, "run", side_effect=[(0, '    "acct"<blob>="https://x/mcp"\n', ""), (0, "K\n", "")]):
            self.assertEqual(orbit.account(), ("https://x/mcp", "K"))


if __name__ == "__main__":
    unittest.main()
