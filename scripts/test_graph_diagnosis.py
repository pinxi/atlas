"""Local checks for diagnostic dispatch. No database or model required."""
from contextlib import contextmanager, redirect_stdout
import io
import subprocess
import unittest
from unittest.mock import call, patch

import graph_diagnosis as diagnosis


class DiagnosisTest(unittest.TestCase):
    def setUp(self):
        self.log = self.enterContext(redirect_stdout(io.StringIO()))
        self.removed = []
        targets = iter(["fault", "clean"])

        @contextmanager
        def disposable():
            cid = next(targets)
            try:
                yield f"bolt://{cid}", cid
            finally:
                self.removed.append(cid)

        self.enterContext(patch.object(diagnosis, "disposable", disposable))
        self.regression = self.enterContext(patch.object(
            diagnosis, "regression", side_effect=["reversed row", "clean row"]))
        self.run = self.enterContext(patch.object(
            subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout="advice")))

    def test_default_requires_no_specialist(self):
        self.assertEqual(diagnosis.check(), 0)
        self.run.assert_not_called()
        self.assertEqual(self.regression.call_args_list, [
            call("bolt://fault", faulty=True), call("bolt://clean", faulty=False)])
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_diagnosis_uses_only_faulty_container_and_local_model(self):
        self.run.return_value.stdout = "CREATE (a)-[r:INCLUDES]->(b)\n"
        self.assertEqual(diagnosis.check("diagnosis", "local-model"), 0)
        self.run.assert_called_once()
        args = self.run.call_args.args[0]
        self.assertEqual(args[args.index("mgagent") - 1], "fault")
        self.assertIn("bolt://127.0.0.1:7687", args)
        self.assertIn("OPENAI_BASE_URL=http://host.docker.internal:18097/v1", args)
        self.assertIn("reversed row", args[-1])
        self.assertIn("Do not call tools", args[-1])
        self.assertIn("CREATE (SOURCE)-[r:INCLUDES]->(TARGET)", args[-1])
        self.assertNotIn("CREATE (b)-[r:INCLUDES]->(a)", args[-1])
        self.assertNotIn(self.run.return_value.stdout.strip(), args[-1])
        self.assertNotIn("-y", args)
        self.assertNotIn("--yes", args)
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_wrong_direction_is_rejected(self):
        self.run.return_value.stdout = "CREATE (b)-[r:INCLUDES]->(a)"
        self.assertEqual(diagnosis.check("diagnosis"), 2)
        self.regression.assert_called_with("bolt://clean", faulty=False)

    def test_unrelated_advice_is_rejected(self):
        self.run.return_value.stdout = "Physical endpoints match. Add an index."
        self.assertEqual(diagnosis.check("diagnosis"), 2)
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_correct_statement_in_extra_output_is_rejected(self):
        self.run.return_value.stdout = "CREATE (a)-[r:INCLUDES]->(b)\nDELETE a"
        self.assertEqual(diagnosis.check("diagnosis"), 2)

    def test_correct_answer_cannot_override_failed_rebuild(self):
        self.run.return_value.stdout = "CREATE (a)-[r:INCLUDES]->(b)"
        self.regression.side_effect = ["faulty row", RuntimeError("rebuild failed")]
        with self.assertRaisesRegex(RuntimeError, "rebuild failed"):
            diagnosis.check("diagnosis")
        self.assertNotIn("PASS mgagent", self.log.getvalue())
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_optimization_uses_only_clean_container(self):
        self.assertEqual(diagnosis.check("optimization"), 0)
        self.run.assert_called_once()
        args = self.run.call_args.args[0]
        self.assertEqual(args[args.index("mgagent") - 1], "clean")
        self.assertIn("EXPLAIN", args[-1])
        self.assertIn("clean row", args[-1])

    def test_no_model_is_incomplete_and_still_checks_fix(self):
        self.run.return_value = subprocess.CompletedProcess([], 2, stdout="", stderr="private")
        self.assertEqual(diagnosis.check("diagnosis"), 2)
        self.regression.assert_called_with("bolt://clean", faulty=False)
        self.assertNotIn("private", self.log.getvalue())
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_timeout_still_checks_fix(self):
        self.run.side_effect = subprocess.TimeoutExpired("mgagent", 120)
        self.assertEqual(diagnosis.check("diagnosis"), 2)
        self.regression.assert_called_with("bolt://clean", faulty=False)
        self.assertEqual(self.removed, ["fault", "clean"])

    def test_failure_removes_faulty_container_without_dispatch(self):
        self.regression.side_effect = RuntimeError("build failed")
        with self.assertRaisesRegex(RuntimeError, "build failed"):
            diagnosis.check("diagnosis")
        self.run.assert_not_called()
        self.assertEqual(self.removed, ["fault"])


class RegressionTest(unittest.TestCase):
    @patch.object(subprocess, "run", return_value=subprocess.CompletedProcess([], 1, stdout="build failed"))
    def test_unrelated_failure_cannot_pass_as_seeded_error(self, run):
        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(RuntimeError, "seeded endpoint"):
            diagnosis.regression("bolt://fault", faulty=True)


if __name__ == "__main__":
    unittest.main()
