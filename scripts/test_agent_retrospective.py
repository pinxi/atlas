"""Synthetic retrospectives. The optional check replays them through Memgraph."""
import copy
import json
import os
import unittest

from agent_retrospective import SCOPE, analyze, assumptions, clusters, linked_task, proposal
from atlas_status import ROOT
from dev_events import unique_runs

SHA = "a" * 40
CASE = dict(case="desktop.md", case_version=1, case_sha256="c" * 64, verdict="failed")
BASE = {"client": "claude", "agent": "atlas_challenger", "commit": SHA, "status": "Finished",
        "workedOn": [{"id": "T-1", "version": 1}],
        "checks": [{"id": "mixing", "outcome": "Failed", "cause": "fenced-json"},
                   {"id": "hosting", "outcome": "Failed", "cause": "fenced-json"}]}
WORK = {"tasks": [{"id": "T-1", "version": 1, "status": "Done", "dependsOn": [], "refs": [], "team": "Development"},
                  {"id": "T-23", "version": 6, "status": "Done", "dependsOn": [], "refs": [], "team": "Development"}],
        "activity": [{"item": {"id": "T-23", "version": 3}}]}
SCOPE_TEXT = (ROOT / SCOPE).read_text()


def run(number, digest, **fields):
    context = fields.pop("context", "blind")
    return {**copy.deepcopy(BASE), "id": f"RUN-{number}", "requestId": f"REQ-{number}",
            "startedAt": f"2026-12-29T21:00:0{number}Z",
            "evaluation": {**CASE, "pass": 1 if context == "blind" else 2, "context": context,
                           "input_sha256": digest * 64}, **fields}


def offline(runs, commits=(SHA,)):
    """The rows the graph query returns, without Docker."""
    result = []
    for r in runs.values():
        for c in r.get("checks", []):
            if c["outcome"] == "Failed":
                result.append(dict(run=r["id"], agent=r["agent"], client=r["client"],
                                   checkId=f"{r['id']}/{c['id']}", cause=c.get("cause"),
                                   evaluationCase=r["evaluation"]["case"], caseHash=r["evaluation"]["case_sha256"],
                                   context=r["evaluation"]["context"],
                                   tasks=[f"{p['id']}@{p['version']}" for p in r["workedOn"]],
                                   commits=[r["commit"]] if r.get("commit") in commits else []))
    return result


def find(*items, **options):
    runs = unique_runs(items)
    return clusters(offline(runs, **options), runs)


class Retrospective(unittest.TestCase):
    def test_repeat_needs_two_calls_and_a_reviewed_cause(self):
        first, second = run(1, "1"), run(2, "2", context="prepared")
        cluster, = find(first, first, second)
        self.assertEqual(cluster["finding"], "repeat failure")
        self.assertEqual(cluster["runs"]["RUN-1"]["checks"], ["mixing", "hosting"])
        self.assertEqual(find(first, first)[0]["finding"], "single observation")
        # The same call filed twice is one piece of evidence.
        copied = dict(run(3, "1"), startedAt=first["startedAt"])
        for change in ({}, dict(startedAt="2026-12-29T21:00:01.000Z"), dict(startedAt="2026-12-29T16:00:01-05:00"),
                       dict(startedAt="2026-12-29T21:00:01"), dict(startedAt=None), dict(agent=None)):
            with self.subTest(change=change):
                self.assertNotEqual(find(first, {**copied, **change})[0]["finding"], "repeat failure")
        bare = {**copied, "evaluation": {k: v for k, v in first["evaluation"].items() if k != "input_sha256"}}
        self.assertNotEqual(find(first, bare)[0]["finding"], "repeat failure")
        cited = [dict(run(n, "1", startedAt=None), workedOn=[{"id": "T-23", "version": 6}]) for n in (1, 2)]
        self.assertIn("possible repeat", find(*cited)[0]["finding"])
        other = run(2, "2", checks=[{"id": "mixing", "outcome": "Failed", "cause": "owner-prose"}])
        self.assertEqual({c["finding"] for c in find(first, other)}, {"single observation"})
        unknown = [run(n, str(n), checks=[{"id": "mixing", "outcome": "Failed"}]) for n in (1, 2)]
        self.assertIn("possible repeat", find(*unknown)[0]["finding"])

    def test_missing_link_is_not_a_negative_result(self):
        cluster, = find(run(1, "1"), run(2, "2", commit=None))
        self.assertIn("possible repeat", cluster["finding"])
        self.assertEqual(cluster["missingLinks"], ["RUN-2: no verified commit"])
        with self.assertRaises(ValueError):
            proposal(cluster, WORK["tasks"])

    def test_repeating_adds_nothing(self):
        cluster, = find(run(1, "1"), run(2, "2"))
        body = proposal(cluster, WORK["tasks"])
        self.assertEqual((body["expected"], body["item"]["status"]), (0, "Backlog"))
        self.assertEqual(body, proposal(cluster, WORK["tasks"]))
        saved = [*WORK["tasks"], dict(body["item"], id="T-9", version=1)]
        self.assertIsNone(proposal(cluster, saved))
        self.assertEqual(linked_task(cluster, saved)["id"], "T-9")
        # New evidence extends that task and keeps what it had.
        saved[-1]["refs"].append("branch:x")
        more = proposal(find(run(1, "1"), run(2, "2"), run(3, "3"))[0], saved)
        self.assertEqual((more["item"]["id"], more["expected"]), ("T-9", 1))
        self.assertIn("branch:x", more["item"]["refs"])
        self.assertEqual(more["item"]["evidence"].count("REQ-1 "), 1)
        self.assertIn("REQ-3 ", more["item"]["evidence"])
        with self.assertRaisesRegex(ValueError, "Reconcile"):
            proposal(cluster, [*saved, dict(saved[-1], id="T-10")])
        with self.assertRaisesRegex(ValueError, "reopen"):
            proposal(find(run(3, "3"), run(4, "4"))[0], [dict(saved[-1], status="Done")])

    def test_attach_to_existing_task(self):
        cluster, = find(run(1, "1"), run(2, "2"))
        task = dict(id="T-9", version=4, status="Backlog", team="Development", refs=["x"], evidence="Before.")
        body = proposal(cluster, [task], "T-9")
        self.assertEqual((body["expected"], body["item"]["refs"][0]), (4, "x"))
        self.assertTrue(body["item"]["evidence"].startswith("Before.\n"))
        for wrong in (dict(task, team="Architecture"), dict(task, id="T-8")):
            with self.assertRaises(ValueError):
                proposal(cluster, [wrong], "T-9")

    def note(self, **fields):
        return dict(run(5, "5"), checks=[], workedOn=[{"id": "T-23", "version": 6}],
                    observations=[dict(id="OBS-2", summary="A shared pilot for two teams is proposed.", **fields)])

    def test_changed_assumption_goes_to_a_human_once(self):
        runs = unique_runs([self.note(principle="Trusted desktop")])
        row = dict(observation="OBS-2", principle="Trusted desktop", run="RUN-5", correctedBy=[],
                   tasks=["T-23@6"], commits=[SHA])
        item, = assumptions([row], runs, SCOPE_TEXT)
        self.assertIn("single trusted developer", item["currentWording"])
        self.assertIn("Human review", item["recommendation"])
        later, = assumptions([dict(row, correctedBy=["OBS-3"])], runs, SCOPE_TEXT)
        self.assertEqual((later["correctedBy"], later["recommendation"]), (["OBS-3"], item["recommendation"]))
        with self.assertRaises(ValueError):
            assumptions([dict(row, principle="No such rule")], runs, SCOPE_TEXT)

    def test_reject_misplaced_cause(self):
        with self.assertRaises(ValueError):
            unique_runs([run(1, "1", checks=[{"id": "x", "outcome": "Passed", "cause": "y"}])])

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_graph_replay(self):
        old = dict(run(3, "3"), checks=[{"id": "launcher", "outcome": "Failed", "cause": "direct-reuse"}],
                   workedOn=[{"id": "T-23", "version": 3}],
                   observations=[dict(id="OBS-1", summary="Another project wrote outside.md.")])
        fix = dict(run(4, "4"), checks=[], workedOn=[{"id": "T-23", "version": 6}],
                   observations=[dict(id="OBS-4", summary="Deliberate reuse is a known limit.", corrects="OBS-1")])
        runs = unique_runs([run(1, "1"), run(2, "2"), old, fix, self.note(principle="Trusted desktop"),
                            run(6, "6", status="Failed", checks=[]), run(7, "7", checks=[])])
        report = analyze(runs, WORK, SCOPE_TEXT, {SHA: []})
        self.assertEqual({c["cause"]: c["finding"] for c in report["clusters"]},
                         {"fenced-json": "repeat failure", "direct-reuse": "single observation"})
        self.assertEqual([h["observation"] for h in report["humanReview"]], ["OBS-2"])
        self.assertEqual(report["incompleteRuns"], ["RUN-6"])
        # The fixture verdict is failed, so a run without checks must not vanish.
        self.assertEqual(report["failedWithoutChecks"], ["RUN-4", "RUN-5", "RUN-7"])
        self.assertEqual(report["missingLinks"], [])
        lost = analyze(runs, WORK, SCOPE_TEXT, {})
        self.assertIn("RUN-1: commit not in Git", lost["missingLinks"])
        self.assertNotIn("repeat failure", {c["finding"] for c in lost["clusters"]})


class Receipts(unittest.TestCase):
    def test_recorded_baseline(self):
        runs = unique_runs(json.loads((ROOT / ".ai/evaluations/runs-2026-12-29.json").read_text()))
        found = clusters(offline(runs, commits={r["commit"] for r in runs.values()}), runs)
        self.assertEqual({(c["client"], c["cause"], c["finding"], len(c["runs"])) for c in found},
                         {("claude", "fenced-json", "repeat failure", 4),
                          ("codex", "owner-prose", "single observation", 1)})


if __name__ == "__main__":
    unittest.main()
