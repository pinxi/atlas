"""No live cluster required."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import dev_runtime as runtime


class Development(unittest.TestCase):
    def test_project_boundary_and_single_writer(self):
        self.assertEqual(runtime.NS, "atlas-dev")
        self.assertIn("kind-atlas-pilot", runtime.K)
        with patch.object(runtime, "apply") as apply, patch.object(runtime, "k"), patch.object(runtime.sp, "check_output", return_value=b""):
            for name in runtime.SERVICES:
                runtime.start(name)
                spec = apply.call_args.kwargs["spec"]
                self.assertEqual(spec["strategy"]["type"], "Recreate")
                pod = spec["template"]["spec"]
                self.assertFalse(pod["automountServiceAccountToken"])
                self.assertEqual(pod["volumes"][0]["persistentVolumeClaim"]["claimName"], name)
                if name == "pyroscope":
                    self.assertEqual({v["subPath"] for v in pod["containers"][0]["volumeMounts"]},
                                     {"data", "profiles", "data-metastore", "data-compactor"})

    def test_refuse_corrupt_restore_and_backup_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(runtime, "k") as k:
            archive = Path(tmp) / "graph.tar"
            archive.write_bytes(b"broken")
            archive.with_suffix(".sha256").write_text("incorrect")
            for restore in (True, False):
                with self.assertRaises(SystemExit):
                    runtime.transfer("graph", archive, restore)
            k.assert_not_called()

    def test_never_copy_from_active_writer(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(runtime.sp, "check_output", return_value=b"deployment/graph"):
            with self.assertRaisesRegex(SystemExit, "Stop graph"):
                runtime.transfer("graph", Path(tmp) / "graph.tar", False)
