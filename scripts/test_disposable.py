"""Teardown controls. Opt in to disposable Docker fixtures with ATLAS_GRAPH_TEST=1."""
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from check_dev_recovery import isolated_api
from disposable_memgraph import disposable, docker


def recipe(body):
    script = ". scripts/disposable_stack.sh; disposable_stack atlas-cleanup; " + body
    return subprocess.run(["sh", "-eu", "-c", script], cwd=Path(__file__).resolve().parents[1],
                          capture_output=True, text=True)


class CleanupTests(unittest.TestCase):
    def test_recipe_status(self):
        for body, expected in [("true", 0), ("exit 7", 7), ("kill -TERM $$", 143),
                               ("kill -INT $$", 130), ("kill -HUP $$", 129)]:
            with self.subTest(body):
                result = recipe('docker() { echo "$@" >&2; }; ' + body)
                self.assertEqual(result.returncode, expected, result.stderr)
                self.assertIn("compose --profile tools down --volumes", result.stderr)
                self.assertIn("Verified volume cleanup", result.stdout)

    def test_teardown_failure_is_visible(self):
        for command in ("return 1", "echo retained"):
            result = recipe("docker() { " + command + "; }; true")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("atlas-cleanup-", result.stderr)

    def test_interrupt_before_id_returned(self):
        before = signal.getsignal(signal.SIGTERM)
        with patch("disposable_memgraph.docker",
                   side_effect=[KeyboardInterrupt, "new-id", "new-vol", "new-id", "unrelated"]) as run:
            with self.assertRaises(KeyboardInterrupt), disposable():
                self.fail("Interrupted startup")
        launch = run.call_args_list[0].args
        label = launch[launch.index("--label") + 1]
        self.assertEqual(run.call_args_list[1].args[-1], "label=" + label)
        self.assertEqual(run.call_args_list[3].args, ("rm", "-fv", "new-id"))
        self.assertEqual(signal.getsignal(signal.SIGTERM), before)

    def test_recovery_interrupted_before_ready(self):
        with tempfile.TemporaryDirectory() as tmp, patch("check_dev_recovery.docker",
                side_effect=[KeyboardInterrupt, "", ""]) as run:
            with self.assertRaises(KeyboardInterrupt), isolated_api(Path(tmp)):
                self.fail("Interrupted startup")
        up, down, verify = run.call_args_list
        project = up.args[2]
        self.assertTrue(project.startswith("atlas-recovery-"))
        self.assertEqual(down.args[:3], ("compose", "-p", project))
        self.assertIn("--volumes", down.args)
        self.assertEqual(verify.args[-1], "label=com.docker.compose.project=" + project)

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_compose_volumes(self):
        for body, expected in [("true", 0), ("exit 7", 7), ("kill -TERM $$", 143)]:
            with self.subTest(body):
                result = recipe('docker compose create --pull never db graph; '
                                'docker inspect -f "{{range .Mounts}}{{println .Name}}{{end}}" $(docker compose ps -aq); '
                                + body)
                self.assertEqual(result.returncode, expected, result.stderr)
                project = result.stdout.splitlines()[0].split()[-1]
                volumes = result.stdout.splitlines()[1:-1]
                self.assertIn(project + "_architecture_data", volumes)
                self.assertIn(project + "_architecture_graph", volumes)
                self.assertFalse(set(volumes).intersection(docker("volume", "ls", "-q").split()))
                for resource in ("container", "network", "volume"):
                    flags = ["--all"] if resource == "container" else []
                    self.assertFalse(docker(resource, "ls", "-q", *flags, "--filter",
                                            "label=com.docker.compose.project=" + project))

    @unittest.skipUnless(os.environ.get("ATLAS_GRAPH_TEST") == "1", "requires disposable Docker")
    def test_memgraph_interrupt(self):
        with self.assertRaises(KeyboardInterrupt), disposable() as (_, cid):
            volumes = docker("inspect", "-f", "{{range .Mounts}}{{println .Name}}{{end}}", cid).split()
            signal.raise_signal(signal.SIGTERM)
        self.assertFalse(docker("ps", "-aq", "--filter", "id=" + cid))
        self.assertFalse(set(volumes).intersection(docker("volume", "ls", "-q").split()))


if __name__ == "__main__":
    unittest.main()
