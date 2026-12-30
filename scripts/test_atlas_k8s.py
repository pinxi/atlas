"""Bootstrap refusal checks. No Docker or Kubernetes access."""
import os
from pathlib import Path
import runpy
import unittest
from unittest.mock import Mock, patch


class Pilot(unittest.TestCase):
    def setUp(self):
        self.pilot = runpy.run_path(str(Path(__file__).with_name("atlas-k8s")))["main"]
        self.run_cmd = Mock()
        self.owner = Mock()
        self.owner.read_text.return_value = "ours"
        self.config = Mock()
        with_patch = patch.dict(self.pilot.__globals__, run=self.run_cmd,
                                OWNER=self.owner, CONFIG=self.config)
        with_patch.start()
        self.addCleanup(with_patch.stop)
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)

    def test_remote_override(self):
        os.environ["DOCKER_HOST"] = "tcp://remote.invalid"
        with self.assertRaisesRegex(SystemExit, "Docker overrides"):
            self.pilot("up")
        self.run_cmd.assert_not_called()

    def test_unknown_context(self):
        self.run_cmd.return_value = "unrelated"
        with self.assertRaisesRegex(SystemExit, "desktop-linux"):
            self.pilot("up")
        self.assertEqual(self.run_cmd.call_count, 1)

    def test_other_cluster_or_kubeconfig(self):
        for node, config in [("unowned", "https://127.0.0.1:1234"), ("ours", "https://remote.invalid")]:
            with self.subTest(node=node):
                self.run_cmd.side_effect = ["desktop-linux", f"unix://{Path.home()}/.docker/run/docker.sock",
                                            "atlas-pilot", node, "server: https://127.0.0.1:1234"]
                self.config.read_text.return_value = "server: " + config
                with self.assertRaisesRegex(SystemExit, "unowned|kubeconfig"):
                    self.pilot("down")
                self.owner.unlink.assert_not_called()

    def test_reference_prevents_down(self):
        self.run_cmd.side_effect = ["desktop-linux", f"unix://{Path.home()}/.docker/run/docker.sock",
                                    "atlas-pilot", "ours", "server: https://127.0.0.1:1234",
                                    "namespace/atlas-reference"]
        self.config.read_text.return_value = "server: https://127.0.0.1:1234"
        with self.assertRaisesRegex(SystemExit, "reference stores"):
            self.pilot("down")
        self.owner.unlink.assert_not_called()

    def test_unlabelled_claim_prevents_down(self):
        self.run_cmd.side_effect = ["desktop-linux", f"unix://{Path.home()}/.docker/run/docker.sock",
                                    "atlas-pilot", "ours", "server: https://127.0.0.1:1234",
                                    "", "persistentvolumeclaim/db"]
        self.config.read_text.return_value = "server: https://127.0.0.1:1234"
        with self.assertRaisesRegex(SystemExit, "volume claims"):
            self.pilot("down")
        self.owner.unlink.assert_not_called()
