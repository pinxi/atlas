"""Offline safeguards for the local reference stack."""
import json
import unittest
from unittest.mock import patch

import atlas_persistence as ref


class Persistence(unittest.TestCase):
    def test_storage_and_credentials(self):
        resources = {(x["kind"], x["metadata"]["name"]): x for x in
                     ref.workloads("atlas-api:abc", {"db": "aaa", "build-db": "bbb"})}
        pods = {name: obj["spec"]["template"]["spec"] for (kind, name), obj in resources.items()
                if kind == "Deployment"}
        self.assertEqual(set(pods), {"api", "db", "build-db", "graph"})
        for name in ["db", "build-db", "graph"]:
            self.assertIn(("PersistentVolumeClaim", name), resources)
            self.assertEqual(pods[name]["volumes"][0]["persistentVolumeClaim"]["claimName"], name)
        self.assertNotIn("localdemo", json.dumps(pods))
        self.assertNotIn("aaa", json.dumps(pods))
        self.assertNotIn("bbb", json.dumps(pods))
        self.assertEqual({item["name"]: item["valueFrom"]["secretKeyRef"]["name"]
                          for item in pods["api"]["containers"][0]["env"]},
                         {"ATLAS_DB_DSN": "db", "ATLAS_BUILD_DB_DSN": "build-db"})
        self.assertEqual(resources["Secret", "db"]["stringData"]["dsn"], "postgres://postgres:aaa@db/postgres?sslmode=disable")

    def test_desktop_reconnects_to_web_without_reprovisioning(self):
        with patch.object(ref, "ready"), patch.object(ref, "command") as command, patch.object(
                ref.socket, "socket"), patch.object(ref.time, "sleep"), patch.object(
                ref.subprocess, "run", side_effect=[None, KeyboardInterrupt]) as run:
            ref.main(["desktop", "--ports", "18181", "18182", "18185"])
            self.assertEqual(run.call_count, 2)
            for call in run.call_args_list:
                self.assertEqual(call.args[0], ["kubectl", "-n", "atlas-reference", "port-forward",
                    "--address", "127.0.0.1", "service/web", "18181:80", "18182:80", "18185:80"])
            command.assert_not_called()

    def test_synthetic_reference_cannot_claim_active_desktop_ports(self):
        with patch.object(ref.Path, "exists", return_value=True), patch("sys.stderr"):
            for args in [[], ["--ports", "18181", "18082", "18185"]]:
                with self.assertRaises(SystemExit):
                    ref.main(["desktop", *args])

    @patch.object(ref.Path, "exists", return_value=False)
    def test_desktop_rejects_partial_access(self, _exists):
        with patch.object(ref, "ready"), patch.object(ref.socket, "socket") as sock, patch.object(
                ref.subprocess, "run") as run:
            with self.assertRaisesRegex(SystemExit, "distinct"):
                ref.main(["desktop", "--ports", "18181", "18181", "18185"])
            sock.return_value.__enter__.return_value.bind.side_effect = [None, OSError("busy")]
            with self.assertRaisesRegex(SystemExit, "18082"):
                ref.main(["desktop"])
            run.assert_not_called()

    def test_existing_namespace_refused(self):
        with patch.object(ref, "build"), patch.object(ref, "load_images"), patch.object(
                ref, "command", side_effect=RuntimeError("exists")), patch.object(ref.subprocess, "run") as run:
            with self.assertRaisesRegex(RuntimeError, "exists"):
                ref.main(["check"])
            run.assert_not_called()

    def test_rehearsal_refuses_reference(self):
        for ns in [ref.REFERENCE, "atlas-preview-123", "atlas-restore-123"]:
            with self.assertRaisesRegex(SystemExit, "disposable namespace"):
                ref.exercise(["kubectl", "-n", ref.REFERENCE], ns, "", None)
