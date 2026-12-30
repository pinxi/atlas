"""Check Lab isolation without changing either graph or starting clients."""
import unittest
from unittest.mock import patch

import graph_lab


class Lab(unittest.TestCase):
    def test_separate_local_clients(self):
        for target, namespace, port, job in (
                ("atlas", "atlas-desktop", 13001, "local.atlas.lab"),
                ("build", "atlas-dev", 13002, "local.atlas.build-lab")):
            with self.subTest(target=target), patch("graph_lab.subprocess") as proc:
                proc.run.return_value.returncode = 1
                proc.check_output.side_effect = [b'["10.0.0.1"]', b""]
                graph_lab.lab(target)
                for call in proc.check_output.call_args_list + proc.check_call.call_args_list:
                    cmd = call.args[0]
                    self.assertEqual(cmd[cmd.index("-n") + 1], namespace)
                    self.assertIn("kind-atlas-pilot", cmd)
                self.assertIn("--env=QUICK_CONNECT_MG_HOST=graph", proc.check_call.call_args_list[0].args[0])
                forward = proc.check_call.call_args.args[0]
                self.assertIn(job, forward)
                self.assertEqual(forward[-4:], ["--address", "127.0.0.1", "pod/atlas-lab", f"{port}:3000"])

    def test_no_fallback_for_unavailable_build(self):
        with patch("graph_lab.subprocess") as proc:
            proc.check_output.return_value = b""
            with self.assertRaisesRegex(SystemExit, "unavailable in atlas-dev"):
                graph_lab.lab("build")
            proc.check_call.assert_not_called()

    def test_stop_only_removes_lab_clients(self):
        with patch("graph_lab.subprocess") as proc:
            proc.run.return_value.returncode = 0
            graph_lab.lab("build", stop=True)
            remove, delete = proc.check_call.call_args_list
            self.assertEqual(remove.args[0], ["launchctl", "remove", "local.atlas.build-lab"])
            self.assertEqual(delete.args[0][-6:], ["atlas-dev", "delete", "pod", "-l",
                                                  "atlas.local/client=lab", "--ignore-not-found"])
