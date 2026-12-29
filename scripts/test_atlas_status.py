import io
from pathlib import Path
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import atlas_status as status


def task(number, state="Backlog", **fields):
    return dict(id=f"T-{number}", title="Example", status=state, version=3, **fields)


class Planning(unittest.TestCase):
    def test_use_live_prerequisites_once_across_shared_pins(self):
        data = dict(objectives=[
            dict(id="OBJ-1", status="In progress", links=[dict(taskId="T-1", version=1)]),
            dict(id="OBJ-2", status="Blocked", links=[dict(taskId="T-1", version=2),
                                                       dict(taskId="T-5", version=3)]),
        ], tasks=[task(1, dependsOn=["T-2"]), task(2, "Done"), task(3, "Blocked"),
                  task(4, "Ready", dependsOn=["T-6", "T-99"]), task(5), task(6, "Cancelled"),
                  task(7, "Verification"), task(8, blocker="Check isolation")])
        result = status.reconcile(data, {}, None)["tasks"]
        self.assertEqual([t["assessment"] for t in result], [
            "Candidate", "Done", "Blocked", "Waiting", "Review objective", "Cancelled",
            "Verification", "Blocked"])
        self.assertEqual(result[0]["pins"], {"OBJ-1": 1, "OBJ-2": 2})
        self.assertEqual(result[0]["version"], 3)
        self.assertEqual(result[3]["waitingOn"], ["T-6", "T-99"])

    def test_explicit_task_classes(self):
        tasks = [task(1),
                 task(2, refs=["class:Agent", "branch:one", "class:Engineering",
                               "class:Agent", "class:Agents", "Application/Architecture"]),
                 task(3, refs=["class:" + name for name in status.CLASSES])]
        tasks[0]["title"] = "Agent"
        old, labeled, all_classes = status.reconcile(dict(tasks=tasks, objectives=[]), {}, None)["tasks"]
        self.assertEqual(old["classes"], [])
        self.assertEqual(labeled["classes"], ["Engineering", "Agent"])
        self.assertEqual(labeled["branches"], ["one"])
        self.assertEqual(all_classes["classes"], list(status.CLASSES))

    def test_missing_sources_are_not_empty_backlogs(self):
        with patch.object(status, "repository", return_value={"main": "abcd"}), \
                patch("urllib.request.urlopen", side_effect=OSError):
            report = status.snapshot("http://localhost")
            self.assertEqual(report["main"], "abcd")
            self.assertIsNone(report["tasks"])
            self.assertTrue(report["warnings"])
        with patch.object(status, "repository", side_effect=OSError), \
                patch("urllib.request.urlopen", return_value=io.BytesIO(
                    b'{"objectives":[],"tasks":[]}')) as get:
            report = status.snapshot("http://localhost/")
            get.assert_called_once_with("http://localhost/api/work", timeout=5)
            self.assertIsNone(report["main"])
            self.assertEqual(report["tasks"], [])
            self.assertTrue(report["warnings"])
            self.assertNotIn("secret", json.dumps(status.snapshot("http://secret@localhost")))
            get.assert_called_once()

    def test_divergence_dirty_overlap_and_commit_evidence(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        root, branch = tmp / "root", tmp / "second tree"

        def run(path, *args):
            subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.org",
                            "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null",
                            *args], cwd=path, capture_output=True, check=True)

        run(tmp, "init", "-b", "main", str(root))
        (root / "shared").write_text("base")
        run(root, "add", "shared")
        run(root, "commit", "-m", "base")
        run(root, "worktree", "add", "-b", "pilot", str(branch))
        for tree, text in ((branch, "T-12 scoped"), (root, "other")):
            (tree / "shared").write_text(text)
            run(tree, "commit", "-am", text)
            (tree / "new file").write_text(text)
        before = status.git(branch, "status", "--porcelain")
        repo = status.repository(root)
        self.assertEqual(status.git(branch, "status", "--porcelain"), before)
        main, other = repo["worktrees"]
        self.assertEqual((other["behind"], other["ahead"], other["dirty"]), (1, 1, 1))
        self.assertEqual(other["mainOverlap"], ["shared"])
        self.assertEqual(other["overlaps"][main["path"]], ["new file"])
        self.assertIsNone(other["session"])
        refs = [repo["main"], other["tip"], "branch:pilot"]
        tasks = [task(1, refs=refs), task(12, "Done")]
        first, second = status.reconcile(dict(tasks=tasks, objectives=[]), repo, root)["tasks"]
        self.assertEqual(first["referencedOnMain"], {refs[0]: True, refs[1]: False})
        self.assertTrue(first["worktrees"][0]["explicit"])
        self.assertFalse(first["worktrees"][0]["subjectMatches"])
        self.assertEqual(second["worktrees"][0]["subjectMatches"], [other["tip"]])
        self.assertFalse(second["worktrees"][0]["explicit"])
