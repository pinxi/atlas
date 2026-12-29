"""Run the approval and rollback proof on disposable clones."""
import json
import subprocess
import sys
import unittest

from atlas_status import ROOT
from check_improvement import Trial


class Improvement(unittest.TestCase):
    def test_refuses_the_real_checkout(self):
        for root in (ROOT, ROOT / "scripts"):
            with self.assertRaises(ValueError):
                Trial(root)

    def test_each_decision(self):
        # Separate clones, so the three runs can share the time.
        runs = {d: subprocess.Popen([sys.executable, "-B", "scripts/check_improvement.py", "--decision", d],
                                    cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
                for d in ("accepted", "rejected", "revise")}
        for decision, process in runs.items():
            output, _ = process.communicate(timeout=120)
            with self.subTest(decision=decision):
                report = json.loads(output)
                self.assertEqual([s["step"] for s in report["steps"] if not s["passed"]], [])
                self.assertTrue(report["checkoutUnchanged"])
                self.assertEqual(process.returncode, 0)
                last = report["decisions"][-1]
                self.assertEqual((last["decision"], bool(last["applied"])), (decision, decision == "accepted"))


if __name__ == "__main__":
    unittest.main()
