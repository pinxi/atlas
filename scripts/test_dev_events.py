"""Synthetic T-47 fixtures. No client sign-in or active service required."""
import json
import os
import tempfile
from unittest.mock import patch
from pathlib import Path
import runpy
import unittest

from dev_events import evaluated_run, unique_runs, review_state, save_attempt
from dev_graph import sources, trace
from test_dev_graph import RUN, WORK, FILE, COMMIT


def fixture():
    # Real packet preparation. Only execution and scoring results are synthetic.
    evaluator = runpy.run_path(str(Path(__file__).with_name("agent-evaluation") / "run.py"))
    result = evaluator["evaluate"]("challenger", "desktop", "codex", False, False)
    result.update(status="completed", attempted=result["requested"],
                  scores={"mixing": "failed"}, verdict="failed", answer="EXCLUDED")
    run = {**RUN, "checks": [], "agent": "atlas_challenger", "requestId": "REQ-1",
           "agentRevision": "b" * 40, "recorder": "helper",
           "observations": [{"id": "OBS-1", "summary": "Check unrelated worktree."}]}
    return evaluated_run(run, result)


class Events(unittest.TestCase):
    def test_separate_format_decision_and_evidence_checks(self):
        evaluator = runpy.run_path(str(Path(__file__).with_name("agent-evaluation") / "run.py"))
        result = evaluator["evaluate"]("challenger", "desktop", "codex")
        result.update(status="completed", attempted=result["requested"],
                      scores={"format": "failed", "mixing": "matched", "mixing.owner": "unknown"})
        row = evaluated_run(dict(RUN, checks=[], agent="atlas_challenger"), result)
        self.assertEqual(row["evaluation"]["verdict"], "unverified")
        self.assertEqual({c["id"]: c["outcome"] for c in row["checks"]},
                         {"format": "Failed", "mixing": "Passed", "mixing.owner": "Unknown"})

    def test_native_evaluation_extract(self):
        result = fixture()
        self.assertNotIn("EXCLUDED", str(result))
        self.assertEqual(result["client"], "codex")
        self.assertEqual(result["requestedEffort"], "high")
        self.assertIsNone(result["effort"])
        self.assertIsNone(result["model"])
        self.assertEqual(result["evaluation"]["pass"], 1)
        self.assertEqual(len(result["evaluation"]["case_sha256"]), 64)
        self.assertEqual(result["evaluation"]["verdict"], "failed")
        self.assertEqual(result["checks"], [{"id": "mixing", "outcome": "Failed"}])
        self.assertEqual(result["status"], "Finished")

    def test_deliveries_and_attempts(self):
        first = dict(RUN, requestId="REQ-1")
        second = dict(first, id="RUN-9", continuesRunId="RUN-8", requestId="REQ-2")
        self.assertEqual(list(unique_runs([first, first, second])), ["RUN-8", "RUN-9"])
        for bad in [dict(first, id="RUN-9"), dict(first, workedOn=[*RUN["workedOn"], {"id":"T-1","version":2}]),
                    dict(first, status="Failed")]:
            with self.assertRaises(ValueError):
                unique_runs([first, bad])

    def test_observation_identity(self):
        first = dict(RUN, observations=[dict(id="OBS-1", summary="Original.")])
        unique_runs([first, first])
        for note in [dict(id="OBS-1", summary="Reused."),
                     dict(id="OBS-2", summary="Revision.", corrects="OBS-2")]:
            with self.assertRaises(ValueError):
                unique_runs([first, dict(RUN, id="RUN-9", observations=[note])])

    def test_interrupt_and_reconcile(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "runs.json")
            original = fixture()
            save_attempt(path, original)
            second = dict(original, id="RUN-9", requestId="REQ-2", continuesRunId=original["id"],
                          status="Failed", observations=[], evaluation={**original["evaluation"], "pass":2,
                          "context":"prepared", "input_sha256":"e"*64, "verdict":"unverified"})
            save_attempt(path, second)
            retry = dict(second, id="RUN-10", requestId="REQ-3", continuesRunId=second["id"],
                         status="Finished", evaluation={**second["evaluation"], "verdict":"passed"})
            with patch.object(Path, "replace", side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
                save_attempt(path, retry)
            self.assertEqual(review_state(path), ("failed", "pending"))
            for key in ("input_sha256", "scope_sha256", "principle_revision", "context"):
                with self.subTest(key=key), self.assertRaises(ValueError):
                    save_attempt(path, dict(retry, evaluation={**retry["evaluation"],
                                 key: "recalled" if key == "context" else "a"*64}))
            with self.assertRaises(ValueError):
                save_attempt(path, dict(retry, client="claude"))
            with self.assertRaises(ValueError):
                save_attempt(path, dict(retry, commit="a" * 40, requestId="REQ-1"))
            with self.assertRaises(ValueError):
                save_attempt(path, dict(retry, workedOn=[dict(id="T-1", version=2)]))
            save_attempt(path, retry)
            save_attempt(path, retry)
            self.assertEqual(review_state(path), ("failed", "passed"))
            self.assertEqual(json.loads(path.read_text()), [original, second, retry])

    def test_informed_failure_keeps_blind_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "review.json")
            first = fixture()
            first["evaluation"]["verdict"] = "passed"
            first["checks"] = []
            save_attempt(path, first)
            second = dict(first, id="RUN-9", requestId="REQ-2", continuesRunId=first["id"],
                          observations=[], evaluation={**first["evaluation"], "pass":2,
                          "context":"prepared", "input_sha256":"d"*64, "verdict":"failed"})
            save_attempt(path, second)
            self.assertEqual(review_state(path), ("passed", "failed"))
            self.assertEqual(json.loads(path.read_text())[0], first)

    def test_reject_unknown_fields(self):
        for bad in [dict(prompt="private"), dict(agent=[]), dict(model={"output": "raw"}),
                    dict(workedOn=[{"id":"T-1","version":1,"transcript":"x"}]),
                    dict(checks=[{"id":"x","outcome":"Passed","toolPayload":"x"}]),
                    dict(evaluation={"answer":"private"}),dict(observations=[{"id":"x","reasoning":"x"}]),
                    dict(observations=[{"id":"x","summary":"raw\noutput"}])]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                sources(FILE, {}, WORK, [dict(RUN, **bad)])

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_saved_evidence_not_input_and_corrections_preserve_source(self):
        first = fixture()
        retry = dict(first, id="RUN-9", requestId="REQ-2", continuesRunId=first["id"],
                     observations=[dict(id="OBS-2", summary="Recheck working directory.", corrects="OBS-1")])
        activity = [*WORK["activity"], {"runId":"RUN-8", "item":WORK["tasks"][0]},
                    {"runId":"RUN-8","item":WORK["tasks"][3]}]
        data = sources(FILE, {COMMIT: []}, dict(WORK, activity=activity), [first, retry, retry])
        self.assertNotIn("Recheck working directory", str(data))
        self.assertIn(("Observation:OBS-2","CORRECTS","Observation:OBS-1"), data[1])
        self.assertIn(("Run:RUN-9","CONTINUES","Run:RUN-8"), data[1])
        result = trace(FILE, data, "OBS-2")
        self.assertEqual([(r["observation"], r["run"]) for r in result["observationHistory"]],
                         [("OBS-2", "RUN-9"), ("OBS-1", "RUN-8")])
        self.assertEqual([a["task"] for a in result["anchors"]], ["T-1","T-1"])
        old, new = [r for r in result["evidence"] if r["task"] == "T-1"]
        self.assertEqual(old["savedVersions"], [2])
        self.assertEqual(old["inputVersion"], 1)
        self.assertEqual(old["reviewContext"], "blind")
        self.assertEqual(old["inputHash"], first["evaluation"]["input_sha256"])
        self.assertEqual(old["scopeHash"], first["evaluation"]["scope_sha256"])
        self.assertEqual(old["principleRevision"], first["evaluation"]["principle_revision"])
        self.assertEqual((old["runStatus"],old["outcome"],old["verdict"]),("Finished","Failed","failed"))
        self.assertIsNone(old["model"])
        self.assertEqual(new["observations"], ["OBS-2"])
