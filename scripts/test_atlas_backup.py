"""Run with python3 -B scripts/test_atlas_backup.py. No running services required."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import atlas_backup as backup


class PairedBackup(unittest.TestCase):
    def test_changed_store_prevents_publishing_either_dump(self):
        for store in backup.STORES:
            with self.subTest(store=store), tempfile.TemporaryDirectory() as root:
                snapshots = [{"db": 1}, {"build": 2}, {"db": 1}, {"build": 2}]
                snapshots[2 + backup.STORES.index(store)] = {"changed": 3}
                with patch.object(backup, "ROOT", Path(root)), \
                     patch.object(backup, "desktop", side_effect=lambda s: s), \
                     patch.object(backup, "docker", return_value=b"archive"), \
                     patch.object(backup, "fingerprint", side_effect=snapshots), \
                     self.assertRaisesRegex(SystemExit, "changed during backup"):
                    backup.backup()
                self.assertEqual(list(Path(root).iterdir()), [])

    def test_corruption_stops_before_restore(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)
            (path / "db.dump").write_bytes(b"changed")
            with patch.object(backup, "check_copy") as restore, \
                 self.assertRaisesRegex(SystemExit, "checksum mismatch"):
                backup.verify(path, {"db": {"sha256": "original"}})
            restore.assert_not_called()

    def test_restore_difference_cleans_only_the_new_container(self):
        expected = {"atlas_work": [2, "A"], "atlas_work_number": [2, "t"]}
        for change in ({"atlas_work": [2, "B"]}, {"atlas_work_number": [2, "f"]}):
            with self.subTest(change=change), \
                 patch.object(backup, "docker", return_value=b"copy\n") as docker, \
                 patch.object(backup, "fingerprint", return_value=expected | change), \
                 self.assertRaisesRegex(SystemExit, "restored rows or sequences differ"):
                backup.check_copy("build_db", b"archive", expected)
            docker.assert_called_with("rm", "-f", "copy")

    def test_cutover_never_falls_back_to_compose(self):
        with patch.object(Path, "exists", return_value=True), patch.object(backup, "docker") as docker, \
             patch.object(backup.subprocess, "check_output", side_effect=["pod/build-db-1", ""]) as get:
            target = backup.desktop("build_db")
            self.assertIn("atlas-desktop", target)
            self.assertIn("app=build-db", get.call_args.args[0])
            with self.assertRaisesRegex(SystemExit, "one desktop pod"):
                backup.desktop("db")
            docker.assert_not_called()

    def test_reject_wrong_source(self):
        with patch.object(backup, "docker", return_value=b"atlas_decisions|1|hash\n"), \
             self.assertRaisesRegex(SystemExit, "separate populated"):
            backup.fingerprint("wrong", "build_db")


if __name__ == "__main__":
    unittest.main()
