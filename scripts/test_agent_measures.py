"""Fixed inputs for the T-35 measures, including missing usage."""
import json
import unittest

from agent_measures import compare, usage_rows
from atlas_status import ROOT
from dev_events import unique_runs

RUNS = [dict(id=f"RUN-{n}", client="codex", agent="atlas_product", status=status, workedOn=[],
             startedAt="2026-01-01T00:00:00Z", endedAt=f"2026-01-01T00:00:{end:02}Z",
             checks=[dict(id="owner", outcome=outcome)] if outcome else [],
             evaluation=dict(case="c.md", case_version=1, case_sha256="c" * 64, context="blind", verdict=verdict,
                             **{"pass": 1}))
        for n, status, end, outcome, verdict in (
            (1, "Finished", 6, "Passed", "passed"), (2, "Finished", 10, "Failed", "failed"),
            (3, "Failed", 2, None, "unverified"))]


class Measures(unittest.TestCase):
    def test_missing_values_stay_unknown(self):
        runs = unique_runs(RUNS)
        usage = usage_rows([dict(run="RUN-1", tokens=900, cost="0.10", currency="USD", source="invoice"),
                            dict(run="RUN-2", source="invoice")], runs)
        group, = compare(runs, usage)["groups"]
        self.assertEqual(group["verdictsPassed"], dict(rate="1/2", unknown=1))
        self.assertEqual(group["incomplete"], 1)
        self.assertEqual((group["seconds"]["mean"], group["secondsWhenReturned"]["mean"]), (6, 8))
        self.assertEqual(group["tokens"], dict(total=900, mean=900, measured="1/3", partial=True))
        self.assertEqual(group["cost"], dict(measured="1/3", partial=True, totals={"USD": "0.10"}))
        self.assertEqual(group["model"], "unknown")
        self.assertEqual(compare(runs, {})["overall"]["cost"]["totals"], "unknown")

    def test_only_like_runs_share_a_group(self):
        base = RUNS[0]
        for change in (dict(client="claude"), dict(agentRevision="b" * 40), dict(commit="d" * 40), dict(requestedEffort="high"),
                       dict(evaluation={**base["evaluation"], "case_sha256": "d" * 64}),
                       dict(evaluation={**base["evaluation"], "context": "helpful", "pass": 2})):
            with self.subTest(change=change):
                other = {**base, "id": "RUN-9", **change}
                self.assertEqual(len(compare(unique_runs([base, other]), {})["groups"]), 2)

    def test_reject_unusable_usage(self):
        runs = unique_runs(RUNS)
        for bad in (dict(run="RUN-8", source="x"), dict(run="RUN-1", source="x", cost="1"),
                    dict(run="RUN-1", source="x", cost="NaN", currency="USD"),
                    dict(run="RUN-1", source="x", tokens=-1), dict(run="RUN-1", source="x", prompt="y")):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                usage_rows([bad], runs)
        with self.assertRaises(ValueError):
            compare(unique_runs([dict(RUNS[0], endedAt="2025-01-01T00:00:00Z")]), {})

    def test_recorded_baseline(self):
        runs = unique_runs(json.loads((ROOT / ".ai/evaluations/runs-2026-12-29.json").read_text()))
        result = compare(runs, {})
        overall = result["overall"]
        self.assertEqual((overall["runs"], overall["returned"], overall["incomplete"]), (48, 29, 19))
        self.assertEqual(overall["seconds"]["total"], 1047.0)
        self.assertEqual(overall["cost"], dict(measured="0/48", partial=False, totals="unknown"))
        self.assertEqual(result["liveRecallRuns"], dict(recalled=1, rejected=0))


if __name__ == "__main__":
    unittest.main()
