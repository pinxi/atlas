"""Account limit readings offline. No client is started."""
from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest

import client_limits as limits

NOW = datetime(2030, 12, 30, 20, 30, tzinfo=timezone.utc)  # 15:30 in New York


def said(text):
    return [{"type": "system"}, {"type": "assistant", "message": {"content": [{"type": "text", "text": text}]}}]


class LimitTests(unittest.TestCase):
    def test_claude_text(self):
        rows = limits.parse_claude(said(
            "Current session: 12% used · resets Dec 30 at 5:59pm (America/New_York)\n"
            "Current week (all models): 5% used · resets Jan 1, 2031 at 2pm (America/New_York)\n"
            "Current week (Sonnet only): 0% used\n"
            "Current week (Fable): 7% used · resets soon (America/New_York)\n"
            "What's contributing to your limits usage?\n  88% of your usage came from subagent-heavy sessions"), NOW)
        self.assertEqual(rows, [
            dict(name="5-hour", usedPercent=12, resetsAt="2030-12-30T22:59:00+00:00"),
            dict(name="7-day", usedPercent=5, resetsAt="2031-01-01T19:00:00+00:00"),
            dict(name="7-day, Sonnet", usedPercent=0, resetsAt=None),
            dict(name="7-day, Fable", usedPercent=7, resetsAt=None)])

    def test_reset_forms(self):
        for text, zone, want in (
                ("4pm", "America/New_York", "2030-12-30T21:00:00+00:00"),
                ("3pm", "America/New_York", "2030-12-31T20:00:00+00:00"),  # Already past today.
                ("12am", "America/New_York", "2030-12-31T05:00:00+00:00"),
                ("Dec 31, 12pm", "UTC", "2030-12-31T12:00:00+00:00"),
                ("Dec 31 at 2pm", "Nowhere/Else", None), ("Foo 31 at 2pm", "UTC", None), ("Dec 41 at 2pm", "UTC", None)):
            found = limits.reset_time(text, zone, NOW)
            self.assertEqual(found and found.astimezone(timezone.utc).isoformat(), want, text)

    def test_claude_report_is_preferred(self):
        row = dict(kind="weekly_scoped", group="weekly", percent=31.5, resets_at="2031-01-01T19:00:00Z",
                   scope={"model": {"display_name": "Fable"}})
        messages = said("Current session: 99% used")
        messages[1]["usage_report"] = {"rate_limits": {"limits": [
            dict(kind="session", group="session", percent=2, resets_at=None), row]}}
        self.assertEqual(limits.parse_claude(messages, NOW), [
            dict(name="5-hour", usedPercent=2, resetsAt=None),
            dict(name="7-day, Fable", usedPercent=31.5, resetsAt="2031-01-01T19:00:00+00:00")])

    def test_codex_windows(self):
        self.assertEqual(limits.parse_codex({"accountId": "private", "rateLimitsByLimitId": {
            "codex": {"planType": "private", "primary": {"usedPercent": 15, "windowDurationMins": 300, "resetsAt": 1924992000},
                      "secondary": {"usedPercent": 140, "windowDurationMins": 10080}},
            "other": {"limitName": "Spark", "primary": {"usedPercent": 1, "windowDurationMins": 90}}}}), [
            dict(name="5-hour", usedPercent=15, resetsAt="2031-01-01T00:00:00+00:00"),
            dict(name="7-day", usedPercent=None, resetsAt=None),
            dict(name="1.5-hour, Spark", usedPercent=1, resetsAt=None)])

    def test_a_failed_read_keeps_the_last_one(self):
        for messages in (said("Usage is unavailable"), [{"usage_report": {"rate_limits": None}}]):
            with self.assertRaisesRegex(ValueError, "no limits"):
                limits.parse_claude(messages, NOW)
        with self.assertRaisesRegex(ValueError, "no limits"):
            limits.parse_codex({"rateLimits": {"primary": None}})

        def missing(now):
            raise FileNotFoundError("/private/path")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "home/limits.json"
            row = limits.window("7-day", 5)
            self.assertEqual(limits.capture(path, {"claude": lambda now: [row], "codex": missing}),
                             ["codex limits not read: FileNotFoundError"])
            first = json.loads(path.read_text())
            self.assertEqual(list(first), ["claude"])
            self.assertEqual(len(limits.capture(path, {"claude": missing})), 1)
            self.assertEqual(json.loads(path.read_text()), first)


if __name__ == "__main__":
    unittest.main()
