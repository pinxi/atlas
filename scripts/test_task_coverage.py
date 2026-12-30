"""Task coverage using isolated Git repositories and a synthetic Tasks response."""

from contextlib import chdir
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from chat_changes import Changes
import task_coverage as coverage


class TaskCoverage(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.root = self.folder / "atlas"
        self.root.mkdir()
        git = coverage.git
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "config", "user.name", "Test")
        git(self.root, "config", "user.email", "test@example.invalid")
        git(self.root, "-c", "commit.gpgSign=false", "commit", "--allow-empty", "-qm", "T-110: setup")
        self.enterContext(patch.object(coverage, "ROOT", self.root))
        self.enterContext(chdir(self.root))
        self.item = dict(id="T-11", team="Development", title="Edit example", status="In progress")
        self.work = dict(tasks=[self.item], activity=[dict(item=self.item, at="2020-01-01T00:00:00Z")])
        self.read = self.enterContext(patch.object(coverage, "urlopen",
            side_effect=lambda *a, **kw: BytesIO(json.dumps(self.work).encode())))

    def test_invalid_refs(self):
        for task in ("", "OBJ-11", "T-10", "T-11?"):
            with self.assertRaises(ValueError):
                coverage.check(task)
        with self.assertRaisesRegex(ValueError, "subject"):
            coverage.check("T-11", "HEAD")
        self.work["tasks"].append(self.item)
        with self.assertRaisesRegex(ValueError, "one Development"):
            coverage.check("T-11")
        self.work["tasks"].pop()
        self.item["team"] = "Architecture"
        with self.assertRaisesRegex(ValueError, "Development"):
            coverage.check("T-11")

    def test_foreign_repo(self):
        coverage.git(self.folder, "init", "-q")
        with chdir(self.folder), self.assertRaisesRegex(ValueError, "Atlas"):
            coverage.check("T-11")
        self.read.assert_not_called()

    def test_chat_handoff(self):
        item = coverage.check("T-11")
        changes = Changes(self.folder / "changes", self.root, os.environ, self.fail)
        self.addCleanup(changes.held.close)
        change = changes.begin(item["id"], item["title"])
        (change.code / "example").write_text("updated")
        change.commit("Example change")
        changes.running.discard(item["id"])
        again = changes.begin(item["id"], item["title"])
        self.assertEqual(again.branch, change.branch)
        self.assertEqual(changes.repo.head(), change.data["base"])
        self.assertEqual(change.data["task"], item["id"])
        self.item["status"] = "Done"
        with self.assertRaisesRegex(ValueError, "closed"):
            coverage.check("T-11")
        coverage.check(change.data["task"], change.tip())
        self.work["activity"][0]["at"] = "2099-01-01T00:00:00Z"
        with self.assertRaisesRegex(ValueError, "commit time"):
            coverage.check(change.data["task"], change.tip())
