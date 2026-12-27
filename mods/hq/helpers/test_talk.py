"""talk.py on made-up session logs: whose messages count, which helpers still run."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import talk  # noqa: E402

NOW = 1_798_000_000_000
MIN = 60_000
S = "3ba735fd-e2cc-41e3-beaa-bb8552185aa1"


def iso(ago_min):
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime((NOW - ago_min * MIN) / 1000))


def user(text, ago=1, **more):
    return {"type": "user", "timestamp": iso(ago), "message": {"role": "user", "content": text}, **more}


class Talk(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = tmp.name
        self.dir = os.path.join(self.root, "-x-acme")
        os.makedirs(os.path.join(self.dir, S, "subagents"))

    def log(self, *rows, ago=0):
        path = os.path.join(self.dir, S + ".jsonl")
        with open(path, "w", encoding="utf-8") as f:
            f.write("".join((r if isinstance(r, str) else json.dumps(r, ensure_ascii=False)) + "\n" for r in rows))
        os.utime(path, ((NOW - ago * MIN) / 1000,) * 2)

    def helper(self, name, ago, **meta):
        base = os.path.join(self.dir, S, "subagents", "agent-" + name)
        with open(base + ".meta.json", "w", encoding="utf-8") as f:
            json.dump({"description": name, **meta}, f)
        with open(base + ".jsonl", "w", encoding="utf-8") as f:
            f.write("{}\n")
        os.utime(base + ".jsonl", ((NOW - ago * MIN) / 1000,) * 2)

    def read(self, sessions=None):
        return talk.read(sessions or {"t1": S}, self.root, NOW)

    def test_messages(self):
        self.log(
            user('<hc from="t9">Yayın hazır,\n bakar mısın?</hc>', 5),
            user("<hc from=t8>Bitti: https://x.y/a?b=1</hc>", 4),
            {"type": "attachment", "timestamp": iso(3), "attachment": {"type": "queued_command", "prompt": '<hc from="t7">kuyruk</hc>'}},
            user([{"type": "text", "text": '<pasted_content id="1">\n<hc from="t6">yapıştırılmış</hc>\n</pasted_content>'}], 2),
        )
        got = self.read()["messages"]
        self.assertEqual([(m["from"], m["to"], m["text"], m["asks"]) for m in got], [("t9", "t1", "Yayın hazır, bakar mısın?", True), ("t8", "t1", "Bitti: https://x.y/a?b=1", False), ("t7", "t1", "kuyruk", False), ("t6", "t1", "yapıştırılmış", False)])
        self.assertEqual(got[0]["at"], NOW - 5 * MIN)

    def test_what_is_not_a_message(self):
        self.log(
            user('<hc from="t9">eski</hc>', 61), user('bak: <hc from="t9">alıntı</hc>'), user('<hc from="t9">araç</hc>', toolUseResult={}),
            user('<hc from="t9">yan</hc>', isSidechain=True), user('<hc from="t9">özet</hc>', isCompactSummary=True), '{"broken <hc from=', "[1, \"<hc from=\"]",
            {"type": "queue-operation", "timestamp": iso(1), "content": '<hc from="t9">sıra</hc>'},
            {"type": "assistant", "timestamp": iso(1), "message": {"content": [{"type": "text", "text": '<hc from="t9">ben</hc>'}]}},
        )
        self.assertEqual(self.read()["messages"], [])

    def test_the_same_words_twice_are_two_messages_and_text_is_cut(self):
        long = "a" * 500
        self.log(user(f'<hc from="t9">{long}</hc>', 2), user(f'<hc from="t9">{long}</hc>', 1))
        self.assertEqual([len(m["text"]) for m in self.read()["messages"]], [talk.TEXT] * 2)

    def test_an_odd_line_costs_only_itself(self):
        self.log(
            {"type": "user", "timestamp": iso(1), "message": '<hc from="t9">x</hc>'}, {"type": "attachment", "attachment": ['<hc from="t9">x</hc>']},
            '{"type": "user", "timestamp": Infinity, "message": {"content": "<hc from=t9>x</hc>"}}', "[" * 100000 + '"<hc from="', user('<hc from="t9">iyi</hc>'),
        )
        self.assertEqual([m["text"] for m in self.read()["messages"]], ["iyi"])

    def test_only_the_tail_of_a_large_log(self):
        self.log(user('<hc from="t9">önce</hc>', 3), user("x" * talk.TAIL, 2), user('<hc from="t9">sonra</hc>', 1))
        self.assertEqual([m["text"] for m in self.read()["messages"]], ["sonra"])

    def test_helpers(self):
        self.log(user("x"), ago=20)
        self.helper("runs", 2)
        self.helper("done", 1, finished=True)
        self.helper("lost", 45)
        self.helper("old", 90, finished=True)
        with open(os.path.join(self.dir, S, "subagents", "agent-bad.meta.json"), "w") as f:
            f.write("{")
        a = self.read()["agents"]["t1"]
        self.assertEqual([(h["name"], h["done"]) for h in a["helpers"]], [("runs", False), ("done", True), ("lost", True)])
        self.assertEqual(a["last"], NOW - MIN)

    def test_ids_are_not_paths(self):
        self.log(user('<hc from="t9">x</hc>'))
        self.assertEqual(self.read({"t1": "../" + S, "t2": "*", "t3": None, "t4": S.replace("3", "4")})["agents"], {})

    def test_always_one_json_object(self):
        here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "talk.py")
        for args in ([], ["{"], ["[]"]):
            p = subprocess.run([sys.executable, "-I", here, *args], capture_output=True, text=True, timeout=20)
            self.assertIn("error", json.loads(p.stdout))
            self.assertEqual(p.returncode, 0)


if __name__ == "__main__":
    unittest.main()
