"""The model-scoped weekly window (Claude "Fable") carries a forecast like the weekly one."""

from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import quota as quota_mod  # noqa: E402

DAY = 86_400_000


class WeeklyModelForecast(unittest.TestCase):
    def test_forecast_present(self):
        now = 10 * DAY
        limits: list = []
        # Half the week gone (resets in 3.5 days), 36% used -> on pace for 72%.
        quota_mod._add_weekly_model(limits, "Fable", 36, now + int(3.5 * DAY), now)
        self.assertEqual(len(limits), 1)
        self.assertEqual(limits[0]["id"], "weekly_model")
        self.assertEqual(limits[0]["scope"], "Fable")
        self.assertNotIn("label", limits[0])
        self.assertEqual(limits[0]["elapsed"], 50)
        self.assertEqual(limits[0]["forecast"], 72)


if __name__ == "__main__":
    unittest.main()
