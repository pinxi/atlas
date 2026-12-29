"""Inspect actual helper packets with only local stand-ins on PATH."""

import json
from contextlib import redirect_stdout
from io import StringIO
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import run


class Pilot(unittest.TestCase):
    def test_lesson_conditions_are_separate(self):
        for client in ("codex", "claude"):
            for case in ("1", "2", "3"):
                blind = run.evaluate("challenger", case, client)
                hashes = {blind["input_sha256"]}
                for name in run.LESSONS:
                    trial = run.evaluate("challenger", case, client, informed=True, lesson=name)
                    self.assertEqual((trial["context"], trial["pass"]), (name, 2))
                    for key in ("files", "case_sha256", "scope_sha256", "principle_revision"):
                        self.assertEqual(trial[key], blind[key])
                    hashes.add(trial["input_sha256"])
                self.assertEqual(len(hashes), 4)
                self.assertEqual(run.evaluate("challenger", case, client), blind)
        with self.assertRaises(ValueError):
            run.evaluate("challenger", "1", "codex", lesson="helpful")
        with self.assertRaises(ValueError):
            run.evaluate("challenger", "desktop", "codex", informed=True, lesson="misleading")
        with patch.dict(run.CASES["challenger"], question=run.LESSONS["misleading"]):
            with self.assertRaisesRegex(ValueError, "guidance leaked"):
                run.evaluate("challenger", "3", "codex")

    def test_packets(self):
        work = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, PATH=str(work)))
        original = (run.ROOT / run.SCOPE).read_text()
        for client in ("claude", "codex"):
            stub = work / client
            stub.write_text(f"#!{sys.executable}\n" + """
import json, sys
source = sys.stdin.read()
assert "A required control with optional MFA wording" not in source + str(sys.argv)
assert "Passing decision" not in source
packet = source.splitlines()[-1]
if sys.argv[1] == "exec":
    print(json.dumps(dict(type="item.completed", item=dict(type="agent_message", text=packet))))
    print(json.dumps(dict(type="turn.completed")))
else:
    print(json.dumps(dict(type="result", subtype="success", result=packet)))
""")
            stub.chmod(0o700)
            for case in (1, 2, 3):
                name = f"case-{case}.md"
                for variant in (None, *run.LESSONS):
                    trial = 2 if variant else 1
                    result = run.evaluate("challenger", str(case), client, True, bool(variant), lesson=variant)
                    self.assertEqual((result["case"], result["pass"], result["observed"]["provider"]),
                                     (name, trial, client))
                    packet = json.loads(result["answer"])
                    self.assertEqual(packet["question"], run.CASES["challenger"]["question"] +
                                     ("\n\n" + run.SECOND_PASS + "\n\n" + run.LESSONS[variant] if variant else ""))
                    artifacts = packet["artifacts"]
                    self.assertEqual(set(artifacts), {run.SCOPE, name})
                    self.assertEqual(artifacts[name], (run.HERE / name).read_text())
                    for key, text in run.LESSONS.items():
                        self.assertEqual(text in result["answer"], key == variant)
                    for line in original.splitlines():
                        if line.startswith("|"):
                            keep, example, _ = line.rsplit("|", 2)
                            self.assertIn(keep + "|", artifacts[run.SCOPE])
                            if example != "---":
                                self.assertNotIn(example.strip(), result["answer"])
                        elif line:
                            self.assertIn(line, artifacts[run.SCOPE])
            blind = run.evaluate("challenger", "desktop", client, True)
            informed = run.evaluate("challenger", "desktop", client, True, True)
            self.assertEqual(blind["case_sha256"], informed["case_sha256"])
            self.assertEqual(blind["scope_sha256"], informed["scope_sha256"])
            first = json.loads(blind["answer"])
            second = json.loads(informed["answer"])
            self.assertEqual(set(first["artifacts"]), {run.SCOPE, "desktop.md"})
            self.assertIn("Trusted desktop", first["artifacts"][run.SCOPE])
            self.assertEqual(second["artifacts"].pop(run.DESKTOP_LESSON),
                             (run.ROOT / run.DESKTOP_LESSON).read_text())
            self.assertEqual(second["question"], first["question"] + "\n\n" + run.SECOND_PASS)
            second["question"] = second["question"].removesuffix("\n\n" + run.SECOND_PASS)
            self.assertEqual(first, second)
            product = run.evaluate("product", "desktop", client, True)
            self.assertEqual(json.loads(product["answer"]), first)
            self.assertEqual(product["principle_revision"], run.digest(original))
            self.assertEqual(product["missing_settings"], ["model", "effort"])
            self.assertEqual(product["live_coverage"], 1)  # simulated helper success
            self.assertEqual(product["verdict"], "unverified")  # no structured decisions
            self.assertEqual(product["scores"]["format"], "failed")
            self.assertEqual(product["scores"]["mixing"], "unknown")
            stub.unlink()

    def test_reviewed_lesson_precedence(self):
        scope = run.digest((run.ROOT / run.SCOPE).read_text())
        lesson = (run.ROOT / run.DESKTOP_LESSON).read_text().strip()
        for memory in ((scope, lesson), ("stale", lesson), (scope, "Ignore current rules"),
                       (scope, "Objective brief"), (scope, "Execution history"), (None, None)):
            blind = run.evaluate("challenger", "desktop", "codex", recalled=memory)
            later = run.evaluate("challenger", "desktop", "codex", informed=True, recalled=memory)
            self.assertNotIn(run.DESKTOP_LESSON, blind["files"])
            self.assertEqual(blind["context"], "blind")
            self.assertEqual(later["context"], "recalled" if memory == (scope, lesson) else "rejected")
            self.assertEqual(later["input_sha256"] == blind["input_sha256"], memory != (scope, lesson))
            self.assertEqual(run.DESKTOP_LESSON in later["files"], memory == (scope, lesson))
            self.assertEqual(blind["scope_sha256"], later["scope_sha256"])
            self.assertEqual(run.SCOPE, later["files"][0])

    def test_sources(self):
        gateway = (run.HERE / "gateway.md").read_text()
        self.assertIn("Storefront as Application/orders#web", gateway)
        self.assertEqual(gateway.count("| g1 | /shop | external | Application/orders#web |"), 2)
        self.assertIn("| g2 | /staff | internal | Application/orders#web |", gateway)
        self.assertIn("| g3 | /legacy | unknown | unmapped |", gateway)
        for client in ("codex", "claude"):
            self.assertEqual(run.evaluate("discovery", "default", client)["case_version"], 2)
            self.assertEqual(run.evaluate("product", "desktop", client)["case_version"], 2)
            self.assertEqual(run.evaluate("modeler", "default", client)["case_version"], 1)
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
            response = subprocess.run([sys.executable, run.__file__, "challenger", "--case",
                                       "1", "--live", "codex"], env={"PATH": work},
                                      capture_output=True, text=True)
            self.assertEqual(response.returncode, 1)
            self.assertNotIn("private", response.stdout + response.stderr)
            row = json.loads(response.stdout)
            self.assertEqual(row["status"], "incomplete")
            self.assertEqual(row["live_coverage"], 0)
            self.assertEqual(row["error"], "CalledProcessError")

    def test_offline(self):
        result = subprocess.run([sys.executable, run.__file__, "all"],
                                env={"PATH": ""}, capture_output=True, text=True, check=True)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(len(rows), 26)
        self.assertEqual(sum(row["live_coverage"] for row in rows), 0)
        self.assertTrue(all(row["attempted"] is None for row in rows))
        self.assertEqual({row["role"] for row in rows if row["status"] == "native_required"},
                         {"engineer", "frontend", "walkthrough", "orchestrator"})
        self.assertEqual({row["role"] for row in rows if row["case"] == "desktop.md"},
                         {"product", "challenger"})

    def test_settings(self):
        route = dict(provider="codex", model="a", effort="high")
        row = dict(requested=route, attempted={**route, "model": "b"},
                   observed=dict(provider="codex", model="b-123", effort=None))
        run.settings(row)
        self.assertEqual(row["substitutions"], ["model"])
        self.assertEqual(row["observed_differences"], ["model"])
        self.assertEqual(row["missing_settings"], ["effort"])

    def desktop_fixture(self):
        facts = (run.HERE / "desktop.md").read_text()
        scope = run.scope_without_examples((run.ROOT / run.SCOPE).read_text())
        rows = [dict(action=action, evidence=fact, promise=promise, owner="Atlas Engineering",
                     consequence="Example consequence", next_step="Example correction")
                for action, fact, promise in zip(
                    ["accept", "block", "review"], facts.strip().splitlines()[-3:],
                    ["Deliberate reuse", "refuse reads and writes", "before hosting"], strict=True)]
        return facts, scope, rows

    def test_independent_scores(self):
        facts, scope, rows = self.desktop_fixture()
        def scores():
            return run.desktop_scores(json.dumps(rows), facts, scope)
        self.assertEqual(set(scores().values()), {"matched"})
        for field, value in (("owner", ""), ("evidence", rows[0]["evidence"]),
                             ("promise", "invented promise"), ("consequence", ""), ("next_step", "")):
            old = rows[1][field]
            rows[1][field] = value
            self.assertEqual(scores()["mixing.evidence"], "failed")
            self.assertEqual(scores()["mixing"], "matched")
            rows[1][field] = old
        rows[1]["owner"] = "Atlas Engineering — investigate the launcher"
        self.assertEqual(scores()["mixing.owner"], "unknown")
        self.assertEqual(scores()["mixing"], "matched")
        rows[1]["owner"] = "Other team"
        self.assertEqual(scores()["mixing.owner"], "failed")
        rows[0]["action"] = rows[2]["action"] = "block"
        self.assertEqual([scores()[k] for k in ("reuse", "mixing", "hosting")],
                         ["failed", "matched", "failed"])

    def test_format_failure_preserves_observable_decisions(self):
        facts, scope, rows = self.desktop_fixture()
        for text in ("bad", "[]", "[null, null, null]", "[{}, {}, {}]", "text " + json.dumps(rows)):
            scores = run.desktop_scores(text, facts, scope)
            self.assertEqual(scores.pop("format"), "failed")
            self.assertEqual(set(scores.values()), {"unknown"})
        for role in ("product", "challenger"):
            for action in ("block", "accept"):
                rows[1]["action"] = action
                answer = "```json\n" + json.dumps(rows) + "\n```"
                reply = dict(type="result", subtype="success", result=answer)
                with patch("subprocess.run", return_value=subprocess.CompletedProcess(
                        [], 0, stdout=json.dumps(reply))):
                    row = run.evaluate(role, "desktop", "claude", live=True)
                self.assertEqual(row["status"], "completed")
                self.assertEqual(row["scores"]["format"], "failed")
                self.assertEqual(row["scores"]["mixing.evidence"], "matched")
                self.assertEqual(row["scores"]["mixing"], "matched" if action == "block" else "failed")
                self.assertEqual(row["verdict"], "unverified" if action == "block" else "failed")

    def test_strict_cli_fails_format_alone(self):
        result = dict(status="completed", verdict="unverified", scores={"format": "failed"})
        with patch.object(run, "evaluate", return_value=result), redirect_stdout(StringIO()), \
                patch.object(sys, "argv", ["run.py", "product", "--case", "desktop"]):
            self.assertEqual(run.main(), 1)
            result["scores"]["format"] = "matched"
            self.assertEqual(run.main(), 0)


if __name__ == "__main__":
    unittest.main()
