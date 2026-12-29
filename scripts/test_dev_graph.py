"""Offline controls and an optional real Memgraph traversal with synthetic data."""
from contextlib import redirect_stdout
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from dev_graph import disposable, history, main, project, query, sources, trace


FILE = "scripts/example.py"
COMMIT = "a" * 40
WORK = {"tasks": [
    {"id": "T-1", "version": 2, "status": "Done", "dependsOn": []},
    {"id": "T-2", "version": 1, "status": "Done", "dependsOn": ["T-1"]},
    {"id": "T-3", "version": 1, "status": "Backlog", "dependsOn": ["T-2"]},
    {"id": "T-4", "version": 1, "status": "Ready", "dependsOn": []}],
    "activity": [{"item": {"id": "T-1", "version": 1}}]}
RUN = {"id": "RUN-8", "agent": "atlas_engineer", "client": "codex",
       "commit": COMMIT, "status": "Finished", "workedOn": [{"id": "T-1", "version": 1}],
       "checks": [{"id": "test_access", "outcome": "Failed"}]}


class GraphTests(unittest.TestCase):
    def test_literal_git_path_and_subject_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            def git(*args):
                subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.org",
                                "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null",
                                *args], cwd=tmp, check=True, capture_output=True)
            git("init")
            Path(tmp, "[demo]").write_text("private fixture text")
            git("add", "--all")
            git("commit", "-m", "T-1 fix T-1", "-m", "T-99 not a subject")
            head, changes = history("[demo]", tmp)
            self.assertEqual(changes, {head: ["T-1"]})
            self.assertEqual(history("*", tmp)[1], {})
            with self.assertRaises(ValueError):
                history("../foreign", tmp)

    def test_excludes_raw_data_and_unknown_pins(self):
        bad = dict(RUN, result="EXCLUDED", workedOn=[{"id": "T-2", "version": 8}])
        data = sources(FILE, {COMMIT: ["T-99"]}, WORK, [bad])
        self.assertNotIn("EXCLUDED", repr(data))
        self.assertFalse(any(rel in ("WORKED_ON", "MENTIONS") for _, rel, _ in data[1]))
        self.assertEqual(len(data[2]), 2)

    def test_duplicate_run(self):
        args = FILE, {COMMIT: ["T-1"]}, WORK
        self.assertEqual(sources(*args, [RUN, RUN]), sources(*args, [RUN]))
        with self.assertRaises(ValueError):
            sources(*args, [RUN, dict(RUN, status="Failed")])

    def test_missing_attribution_and_invalid_metadata(self):
        args = FILE, {COMMIT: []}, WORK
        _, links, gaps = sources(*args, [dict(RUN, workedOn=[])])
        self.assertIn("RUN-8: no attributed work", gaps)
        self.assertFalse(any(rel == "RUN_AT" for _, rel, _ in links))
        for fields in (dict(agent="raw prompt"), dict(status="Passed"), dict(client="unknown"),
                       dict(workedOn=[{"id": "T-1", "version": True}])):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                sources(*args, [dict(RUN, **fields)])

    def test_outage_keeps_git_evidence_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            snapshot = Path(tmp, "work.json")
            snapshot.write_text(json.dumps(WORK))
            with (patch("sys.argv", ["dev_graph.py", FILE, "--work", str(snapshot)]),
                  patch("dev_graph.history", return_value=(COMMIT, {COMMIT: ["T-1"]})),
                  patch("dev_graph.trace", side_effect=RuntimeError("private diagnostic")),
                  redirect_stdout(io.StringIO()) as output):
                self.assertEqual(main(), 1)
            fallback = json.loads(output.getvalue())
            self.assertEqual(fallback["mentions"], {COMMIT: ["T-1"]})
            self.assertNotIn("evidence", fallback)
            self.assertNotIn("private diagnostic", str(fallback))

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_commit_without_subject_uses_only_verified_run_pins(self):
        unrelated = dict(RUN, id="RUN-9", commit="b" * 40,
                         workedOn=[{"id": "T-4", "version": 1}])
        unknown = dict(unrelated, id="RUN-10", commit=COMMIT,
                       workedOn=[{"id": "T-4", "version": 7}])
        result = trace(FILE, sources(FILE, {COMMIT: []}, WORK, [RUN, unrelated, unknown]))
        self.assertEqual(result["anchors"], [{"sha": COMMIT, "task": "T-1", "source": "RUN-8"}])
        self.assertIn("RUN-10: unverified task revision T-4@7", result["gaps"])
        self.assertNotIn("T-4", {row["task"] for row in result["evidence"]})

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_rebuild_and_retry(self):
        from memgraph_toolbox.api.memgraph import Memgraph
        data = sources(FILE, {COMMIT: ["T-1"]}, WORK, [RUN, RUN])
        for attempt in range(2):
            with disposable() as (url, _):
                db = Memgraph(url=url, username="", password="", database="")
                try:
                    for retry in range(2):
                        project(db, data)
                        self.assertEqual(db.query("MATCH (n:Dev) RETURN count(n) AS total"),
                                         [{"total": len(data[0])}])
                        self.assertEqual(db.query("MATCH (:Dev)-[r]->(:Dev) RETURN count(r) AS total"),
                                         [{"total": len(data[1])}])
                        result = query(db, FILE, data)
                        if (attempt, retry) == (0, 0):
                            first = result
                        self.assertEqual(result, first)
                        self.assertEqual(query(db, "unrelated", data)["evidence"], [])
                finally:
                    db.close()
        self.assertEqual(result["dependentPaths"], [["T-1", "T-2"], ["T-1", "T-2", "T-3"]])
        self.assertEqual([row["task"] for row in result["evidence"]], ["T-1", "T-2", "T-3"])
        task = result["evidence"][0]
        self.assertEqual((task["inputVersion"], task["currentVersion"]), (1, 2))
        self.assertEqual((task["runStatus"], task["outcome"]), ("Finished", "Failed"))
        self.assertIn("T-3: no verified run", result["gaps"])
        self.assertIn("RUN-8: historical task revision", result["gaps"])


if __name__ == "__main__":
    unittest.main()
