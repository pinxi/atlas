"""Check selection, failure reporting and evidence without launching nested suites."""
import argparse
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import verify as v


class Selection(unittest.TestCase):
    def test_development_runtime(self):
        checks, gaps = v.select({"scripts/check_dev_history.py", "scripts/check_observability.py", "dev/collector.alloy"})
        self.assertEqual(set(checks), {v.unit("dev_runtime"), v.unit("build_signals")})
        self.assertFalse(any("Choose checks" in gap for gap in gaps))

    def test_runtime_helpers(self):
        paths = {"scripts/atlas-desktop", "scripts/atlas_chat_preview.py", "scripts/atlas_integration.py", "dev/k8s/README.md"}
        checks, gaps = v.select(paths)
        self.assertEqual(set(checks), {v.unit("atlas_desktop"), v.CHAT, v.unit("orders", "walkthroughs")})
        self.assertIn(v.unit("orders", "walkthroughs"), v.select(paths, full=True)[0])
        self.assertFalse(any("Choose checks" in gap for gap in gaps))

    def test_preview_scope(self):
        paths = {"scripts/atlas_preview_job.py"}
        self.assertEqual(v.select(paths)[0], [v.unit("atlas_preview_job")])
        self.assertIn(v.SMOKE, v.select(paths, full=True)[0])
        self.assertEqual(v.select({"dev/k8s/preview/web.yaml"})[0], [v.unit("atlas_preview*"), v.SMOKE])

    def test_expanding_and_sampled(self):
        paths = {"scripts/graph_clients.py"}
        self.assertEqual(set(v.select(paths, related={})[0]), {v.unit("graph_clients"), v.unit("graph_workflows")})
        paths.update((".ai/routing.toml", "scripts/verify.py"))
        self.assertEqual(v.select(paths)[0], [v.AGENTS])
        self.assertEqual(set(v.select(paths, full=True)[0]), {v.INVENTORY, v.unit("*"), v.EVALUATION})
        self.assertNotIn(v.E2E, v.select({"api/explorer/decision_policy.go"})[0])
        for paths in ({"api/explorer/decision_store.go"}, {"api/a.go", "web/src/b.ts"}):
            self.assertEqual(v.select(paths)[0][-1], v.E2E)

    def test_storage_and_history_add_checks(self):
        self.assertIn(v.STORAGE, v.select({"api/explorer/work.go"})[0])
        self.assertNotIn(v.STORAGE, v.select({"api/explorer/decision_policy.go"})[0])
        self.assertNotIn(v.STORAGE, v.select({"api/explorer/decision_store.go"})[0])
        why = {}
        related = {"scripts/atlas_status.py": {"scripts/test_dev_graph.py": "imports it"},
                   "web/src/a.tsx": {"web/tasks-check.cjs": "changed with it in 2 of 3 commits"}}
        checks, gaps = v.select(set(related), related=related, why=why)
        self.assertIn(v.unit("dev_graph"), checks)
        self.assertEqual(why[v.unit("dev_graph")], {"scripts/test_dev_graph.py imports it (scripts/atlas_status.py)"})
        self.assertTrue(any("web/tasks-check.cjs" in gap for gap in gaps))
        self.assertIn(v.CHAT, v.select({"scripts/atlas-chat"}, related={})[0])

    def test_history_reads_imports_and_shared_commits(self):
        grep = "scripts/b.py:from a import x\nscripts/test_b.py:import b\nscripts/test_c.py:import c"
        log = "\x01\n\nscripts/a.py\nweb/x-check.cjs\n\x01\n\nscripts/a.py\nweb/x-check.cjs\nREADME.md\n\x01\n\nscripts/a.py\nweb/y-check.cjs\n"
        with patch("verify.git", side_effect=[grep, log]):
            self.assertEqual(v.history({"scripts/a.py"}), {"scripts/a.py": {
                "scripts/test_b.py": "imports it", "web/x-check.cjs": "changed with it in 2 of 3 commits"}})

    def test_untracked_and_staged_expand_scope(self):
        with patch("verify.git", side_effect=["old\0new\0", "staged\0", "new\0untracked\0"]):
            self.assertEqual(v.changes("HEAD"), {"old", "new", "staged", "untracked"})


class Evidence(unittest.TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        root = tmp / "repo"
        (root / "scripts").mkdir(parents=True)
        self.enterContext(patch.object(v, "ROOT", root))
        self.enterContext(patch("verify.sys.stderr", io.StringIO()))
        self.enterContext(patch("verify.platform.platform", return_value="desktop"))
        self.source = root / "scripts/verify.py"
        self.source.write_text("a")
        for name in ("test_verify.py", "test_atlas_status.py"):
            (root / "scripts" / name).touch()
        self.args = argparse.Namespace(base="HEAD", paths=[], full=False, run=True, evidence=tmp / "out.json")
        self.enterContext(patch.dict(os.environ, ATLAS_GRAPH_TEST="0"))
        self.git = self.enterContext(patch("verify.git", return_value="rev"))
        self.enterContext(patch("verify.history", return_value={}))
        self.enterContext(patch("verify.changes", return_value={"scripts/verify.py"}))
        self.enterContext(patch("verify.subprocess.check_output", return_value=b"just"))
        self.command = self.enterContext(patch("verify.subprocess.run"))
        self.command.return_value.returncode = 0

    def test_preview_and_reuse(self):
        self.args.run = False
        self.assertEqual(v.run(self.args)[0]["status"], "preview")
        self.command.assert_not_called()
        self.assertFalse(self.args.evidence.exists())
        self.args.run = True
        self.assertEqual(v.run(self.args)[0]["status"], "passed")
        self.command.reset_mock()
        self.assertEqual(v.run(self.args)[0]["status"], "reused")
        self.command.assert_not_called()
        self.source.write_text("b")
        self.assertEqual(v.run(self.args)[0]["status"], "passed")
        self.git.return_value = "merged"
        self.assertEqual(v.run(self.args)[0]["status"], "passed")
        self.args.paths = ["scripts/atlas_status.py"]
        self.assertEqual(v.run(self.args)[0]["status"], "passed")
        for flag in ("1", "1", "0"):
            os.environ["ATLAS_GRAPH_TEST"] = flag
            self.assertEqual(v.run(self.args)[0]["status"], "passed")
        self.args.full = True
        for _ in range(2):
            self.assertEqual(v.run(self.args)[0]["status"], "passed")

    def test_failures_and_unknowns(self):
        self.command.return_value.returncode = 7
        for _ in range(2):
            report, code = v.run(self.args)
            self.assertNotEqual(code, 0)
            self.assertEqual(report["results"][0]["exit"], 7)
            self.assertIn("Stopped after failure", report["deferred"][-1])
        self.command.return_value.returncode = 0
        self.args.paths = ["new-tool.bin"]
        self.assertEqual(v.run(self.args)[0]["status"], "unmapped")
        self.args.evidence.write_text("{}")
        with self.assertRaises(ValueError):
            v.run(self.args)
        self.assertEqual(self.args.evidence.read_text(), "{}")

    def test_changed_during_run(self):
        def mutate(*args, **kwargs):
            self.source.write_text("changed")
            return self.command.return_value
        self.command.side_effect = mutate
        self.assertEqual(v.run(self.args)[0]["status"], "failed")

    def test_missing_test_and_inherited_target(self):
        with patch.dict(os.environ, EXPLORER_API="active"):
            with self.assertRaises(ValueError):
                v.run(self.args)
        self.source.with_name("test_verify.py").unlink()
        report, code = v.run(self.args)
        self.assertEqual((report["status"], code), ("unmapped", 1))


if __name__ == "__main__":
    unittest.main()
