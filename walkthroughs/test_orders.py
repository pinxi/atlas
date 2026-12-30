"""The browser must get an endpoint from a new namespace with temporary stores."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import atlas_integration as runner


class Isolation(unittest.TestCase):
    def test_only_empty_dir(self):
        objects = list(runner.stores("api"))
        self.assertFalse(any(o["kind"] == "PersistentVolumeClaim" for o in objects))
        volumes = {o["metadata"]["name"]: o["spec"]["template"]["spec"].get("volumes", [])
                   for o in objects if o["kind"] == "Deployment"}
        for name in ("db", "build-db", "graph"):
            self.assertEqual(volumes[name], [{"name": "data", "emptyDir": {}}])

    def test_failed_creation_cannot_delete_a_namespace(self):
        with patch.object(runner, "exclusive"), patch.object(runner, "command", side_effect=RuntimeError) as command:
            with self.assertRaises(RuntimeError), runner.isolated():
                self.fail()
            self.assertEqual(command.call_count, 1)

    def test_refuse_persistent_store(self):
        with self.assertRaises(SystemExit), runner.exclusive("atlas-desktop"):
            self.fail()
        name = "atlas-test-" + "a"*32
        namespace = runner.json.dumps({"metadata": {"labels": {runner.LABEL: name}}})
        with patch.object(runner, "command", side_effect=[namespace, b"claim"]) as cmd:
            with self.assertRaisesRegex(SystemExit, "persistent"):
                runner.cleanup(name)
            self.assertEqual(cmd.call_count, 2)

    def test_refuse_foreign_proxy(self):
        with patch.object(runner.subprocess, "Popen") as launch, patch.object(runner.urllib.request, "urlopen") as get:
            proc = launch.return_value.__enter__.return_value
            proc.stdout = MagicMock()
            proc.stdout.readline.side_effect = ["Forwarding from 127.0.0.1:38870 -> 80", ""]
            get.return_value.__enter__.return_value.headers = {}
            with self.assertRaisesRegex(SystemExit, "Unexpected verification target"), runner.forward(["kubectl", "-n", "atlas-test-example"]):
                self.fail()
            proc.terminate.assert_called_once()
