"""Inspect actual helper packets with only local stand-ins on PATH."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import run


class Pilot(unittest.TestCase):
    def test_packets(self):
        work = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, PATH=str(work)))
        original = (run.ROOT / run.SCOPE).read_text()
        for client in ("claude", "codex"):
            stub = work / client
            stub.write_text(f"#!{sys.executable}\n" + """
import json, sys
packet = sys.stdin.read().splitlines()[-1]
if sys.argv[1] == "exec":
    print(json.dumps(dict(type="item.completed", item=dict(type="agent_message", text=packet))))
    print(json.dumps(dict(type="turn.completed")))
else:
    print(json.dumps(dict(type="result", subtype="success", result=packet)))
""")
            stub.chmod(0o700)
            for case in (1, 2, 3):
                name = f"case-{case}.md"
                for trial in (1, 2):
                    result = run.review(client, case, trial)
                    self.assertEqual((result["case"], result["pass"], result["provider"]),
                                     (case, trial, client))
                    packet = json.loads(result["verdict"])
                    self.assertEqual(packet["question"], run.QUESTION +
                                     ("\n\n" + run.LESSON if trial == 2 else ""))
                    artifacts = packet["artifacts"]
                    self.assertEqual(set(artifacts), {run.SCOPE, name})
                    self.assertEqual(artifacts[name], (run.HERE / name).read_text())
                    self.assertEqual(run.LESSON in result["verdict"], trial == 2)
                    for line in original.splitlines():
                        if line.startswith("|"):
                            keep, example, _ = line.rsplit("|", 2)
                            self.assertIn(keep + "|", artifacts[run.SCOPE])
                            if example != "---":
                                self.assertNotIn(example.strip(), result["verdict"])
                        elif line:
                            self.assertIn(line, artifacts[run.SCOPE])
            blind = run.review(client, 4, 1)
            informed = run.review(client, 4, 2)
            self.assertEqual(blind["case_sha256"], informed["case_sha256"])
            self.assertEqual(blind["scope_sha256"], informed["scope_sha256"])
            first = json.loads(blind["verdict"])
            second = json.loads(informed["verdict"])
            self.assertEqual(set(first["artifacts"]), {run.SCOPE, "desktop.md"})
            self.assertIn("Trusted desktop", first["artifacts"][run.SCOPE])
            self.assertEqual(second["artifacts"].pop(run.DESKTOP_LESSON),
                             (run.ROOT / run.DESKTOP_LESSON).read_text())
            self.assertEqual(first, second)
            stub.unlink()

    def test_sources(self):
        first, second, third = [(run.HERE / f"case-{i}.md").read_text() for i in (1, 2, 3)]
        for case, source in ((first, "okta.cjs"), (second, "okta.test.cjs")):
            for line in case.splitlines():
                if line.startswith(("- Description", "- Criterion")):
                    term = line.split(" — ")[1]
                    self.assertEqual(case.count(term), 2)
                    self.assertIn(term, (run.ROOT / "web" / source).read_text())
        self.assertTrue(third.startswith(second + "\nSynthetic verifier"))
        self.assertIn('control.description.includes("MFA")', third)

    def test_failure(self):
        with tempfile.TemporaryDirectory() as work:
            stub = Path(work) / "codex"
            stub.write_text("#!/bin/sh\necho private >&2\nexit 1\n")
            stub.chmod(0o700)
            response = subprocess.run([sys.executable, run.__file__, "codex", "1", "1"],
                                      env={"PATH": work}, capture_output=True, text=True)
            self.assertEqual(response.returncode, 1)
            self.assertEqual(response.stdout, "")
            self.assertEqual(json.loads(response.stderr), {
                "case": 1, "pass": 1, "client": "codex", "error": "CalledProcessError"})


if __name__ == "__main__":
    unittest.main()
