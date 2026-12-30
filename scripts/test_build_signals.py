import unittest
from unittest.mock import patch
import build_signals as signals


class Signals(unittest.TestCase):
    def test_no_metric_ids_or_body(self):
        with patch.object(signals, "send") as send, patch.dict("os.environ", {
                "ATLAS_WORK": "T-127@3", "ATLAS_RUN": "RUN-9"}):
            signals.verify("a"*40, [{"seconds": 1.5, "command": "PRIVATE"}], "passed")
            trace, log, metric = send.call_args_list
            self.assertEqual(trace.args[1]["spans"][0]["traceId"], log.args[1]["logRecords"][0]["traceId"])
            for key in ["T-127@3", "RUN-9", "a"*40]:
                self.assertIn(key, str(trace))
                self.assertNotIn(key, str(metric))
            self.assertNotIn("PRIVATE", str(send.call_args_list))
            self.assertNotIn("PRIVATE", str(signals.context("PRIVATE", "T-1@2 PRIVATE", "PRIVATE")))

    def test_unknowns(self):
        points = signals.summary([dict(client="claude", costUsd=0), dict(client="claude")], {}, {})
        labels = dict(client="claude", signal="costUsd")
        self.assertIn(("reported", 0, labels), points)
        self.assertIn(("reporting", 1, labels), points)
        self.assertIn(("reported", None, dict(client="codex", signal="costUsd")), points)
