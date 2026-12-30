"""Preview Job sequencing and cleanup without a cluster."""
from pathlib import Path
import signal
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import atlas_preview as preview
import atlas_preview_job as job


NAME = "atlas-preview-0123456789ab"
IMAGES = ["atlas-web:123", "atlas-api:456"]
APP = preview.objects(NAME, "local", "d" * 40, IMAGES)[2]


class PreviewJob(unittest.TestCase):
    def test_job_is_explicit_bounded_and_read_only(self):
        spec = job.manifest(NAME, "atlas-check-0123456789ab", IMAGES[0])["spec"]
        self.assertEqual(spec["backoffLimit"], 0)
        self.assertEqual(spec["activeDeadlineSeconds"], 90)
        pod = spec["template"]["spec"]
        self.assertEqual(pod["restartPolicy"], "Never")
        self.assertFalse(pod["automountServiceAccountToken"])
        self.assertIn("default_transaction_read_only=on", pod["initContainers"][0]["command"][-1])
        self.assertEqual(pod["containers"][0]["image"], IMAGES[0])
        project = preview.objects(NAME, "local", "d" * 40, IMAGES)[1]
        self.assertNotIn("Job", [rule["kind"] for rule in project["spec"]["namespaceResourceWhitelist"]])

    @patch.object(job, "wait")
    @patch.object(subprocess, "run")
    def test_failure_and_cancel_keep_evidence_and_delete_only_this_job(self, run, wait):
        run.return_value.stdout = "step result"
        with tempfile.TemporaryDirectory() as home, patch.object(Path, "home", return_value=Path(home)):
            for reason in ("Failed", "Timeout", "Cancelled"):
                wait.return_value = reason
                if reason == "Cancelled":
                    wait.side_effect = lambda *args: job.interrupt(signal.SIGTERM, None)
                with self.assertRaises(SystemExit) as error:
                    job.check(NAME, APP)
                if reason == "Cancelled":
                    self.assertEqual(error.exception.code, 143)
                command = run.call_args.args[0]
                self.assertIn("delete", command)
                self.assertIn(f"{preview.OWNER}={NAME}", command)
                selector = command[command.index("--field-selector") + 1]
                self.assertRegex(selector, r"^metadata.name=atlas-check-[a-f0-9]{12}$")
                path = Path(home) / ".atlas-dev/k8s/runs" / (selector.split("=")[1] + ".log")
                self.assertIn(reason, path.read_text())
                self.assertIn("step result", path.read_text())

    @patch("atlas_preview_cleanup.validate")
    @patch("atlas_preview_cleanup.cleanup")
    @patch.object(preview, "owned", return_value=APP)
    @patch.object(preview, "ready", return_value=True)
    @patch.object(preview, "deploy")
    @patch.object(job, "check")
    def test_reset_preserves_selection_and_checks_new_preview(self, check, deploy, ready,
                                                              owned, cleanup, validate):
        from argparse import Namespace
        preview.operate(Namespace(command="reset"), NAME)
        cleanup.assert_called_once_with(NAME)
        deploy.assert_called_once_with(NAME, "local", "d" * 40, IMAGES)
        self.assertEqual(validate.call_count, 2)
        check.assert_called_once_with(NAME, APP)
