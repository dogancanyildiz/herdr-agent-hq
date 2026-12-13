"""fetch_copilot: premium-request quota from `gh api` JSON (made-up values only)."""

from __future__ import annotations

import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import quota as quota_mod  # noqa: E402

NOW = 1_798_000_000_000  # Dec 2026


def body(**over) -> dict:
    b = {
        "copilot_plan": "individual",
        "quota_reset_date_utc": "2027-01-01T00:00:00.000Z",
        "quota_snapshots": {
            "chat": {"unlimited": True, "percent_remaining": 100.0},
            "premium_interactions": {"unlimited": False, "percent_remaining": 94.3, "entitlement": 200},
        },
    }
    b.update(over)
    return b


def fetch(out: str, code: int = 0, gh: str | None = "/bin/gh") -> dict:
    with mock.patch.object(quota_mod, "which", return_value=gh), \
            mock.patch.object(quota_mod, "run", return_value=(code, out, "")):
        return quota_mod.fetch_copilot(NOW)


class CopilotQuota(unittest.TestCase):
    def test_normal(self):
        got = fetch(json.dumps(body(), indent=2))  # indented like real gh output
        self.assertTrue(got["ok"])
        self.assertEqual(got["plan"], "individual")
        (lim,) = got["limits"]
        self.assertEqual(lim["used"], 6)
        self.assertEqual(lim["role"], "weekly")
        self.assertEqual(lim["resets_at"], 1_798_761_600_000)
        self.assertEqual(lim["duration_ms"], 31 * quota_mod.DAY_MS)  # December

    def test_unlimited_only_is_not_a_limit(self):
        snaps = {"premium_interactions": {"unlimited": True, "percent_remaining": 100.0}}
        got = fetch(json.dumps(body(quota_snapshots=snaps)))
        self.assertFalse(got["ok"])
        self.assertEqual(got["reason"], "no limits")

    def test_gh_missing(self):
        self.assertFalse(fetch("", gh=None)["ok"])

    def test_gh_failure(self):
        got = fetch("", code=1)
        self.assertFalse(got["ok"])
        self.assertEqual(got["reason"], "gh api failed")

    def test_bad_json(self):
        got = fetch("<html>nope</html>")
        self.assertFalse(got["ok"])
        self.assertEqual(got["reason"], "no reply")

    def test_missing_reset_date(self):
        got = fetch(json.dumps(body(quota_reset_date_utc=None)))
        self.assertTrue(got["ok"])
        (lim,) = got["limits"]
        self.assertNotIn("resets_at", lim)
        self.assertEqual(lim["role"], "weekly")

    def test_date_only_fallback(self):
        got = fetch(json.dumps(body(quota_reset_date_utc=None, quota_reset_date="2027-01-01")))
        self.assertEqual(got["limits"][0]["resets_at"], 1_798_761_600_000)

    def test_used_is_clamped(self):
        snaps = {"premium_interactions": {"unlimited": False, "percent_remaining": -12.0}}
        self.assertEqual(fetch(json.dumps(body(quota_snapshots=snaps)))["limits"][0]["used"], 100)

    def test_month_length_wraps_year_and_short_months(self):
        ms = quota_mod.to_epoch_ms
        self.assertEqual(quota_mod._month_ms(ms("2027-01-01T00:00:00Z")), 31 * quota_mod.DAY_MS)
        self.assertEqual(quota_mod._month_ms(ms("2027-03-01T00:00:00Z")), 28 * quota_mod.DAY_MS)
        # Mar 31 has no Feb 31: falls back to Feb 28 instead of raising.
        self.assertEqual(quota_mod._month_ms(ms("2027-03-31T00:00:00Z")), 31 * quota_mod.DAY_MS)


if __name__ == "__main__":
    unittest.main()
