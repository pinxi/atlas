"""Exercise the actual routing and packet code without sending anything."""

from argparse import Namespace
from contextlib import redirect_stderr
from io import StringIO
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from unittest.mock import Mock, patch


agent = runpy.run_path(str(Path(__file__).with_name("atlas-agent")))
root = agent["ROOT"]


class Inventory(unittest.TestCase):
    def test_native_inventory(self):
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            for folder in (".ai", ".codex/agents", ".claude/agents"):
                shutil.copytree(root / folder, copy / folder, symlinks=True)
            cmd = [sys.executable, "-B", ".ai/scripts/agents.py", "list"]
            result = subprocess.run(cmd, cwd=copy, text=True, capture_output=True, check=True)
            roles = tomllib.loads((copy / ".ai/routing.toml").read_text())["roles"]
            self.assertEqual(result.stdout.splitlines(), [
                f"{role}  Codex: atlas_{role}  Claude: atlas-{role}" for role in roles
            ])

            (copy / ".claude/agents/atlas-product.md").unlink()
            result = subprocess.run(cmd, cwd=copy, text=True, capture_output=True)
            self.assertEqual(result.returncode, 1)
            self.assertIn("product  Codex: atlas_product  Claude: MISSING", result.stdout)


    def test_manage_definition(self):
        with tempfile.TemporaryDirectory() as directory:
            copy = Path(directory)
            shutil.copytree(root / ".ai", copy / ".ai", symlinks=True)
            shutil.copy(root / "justfile", copy)

            def run(*args, ok=True):
                result = subprocess.run(["just", *args], cwd=copy, text=True, capture_output=True)
                self.assertEqual(result.returncode == 0, ok, result.stderr)
                return result.stdout

            role = "fixture_" + copy.name.lower().replace("-", "_")
            run("agent-create", role, "Check demo cases.")
            original = run("agent-show", role)
            self.assertIn("Check demo cases.", original)
            run("agent-create", role, "Overwrite", ok=False)
            run("agent-create", "../outside", ok=False)
            replacement = copy / "update.md"
            replacement.write_text("")
            run("agent-update", role, str(replacement), ok=False)
            self.assertEqual(run("agent-show", role), original)
            replacement.write_text(original + "Clarify unknowns.\n")
            run("agent-update", role, str(replacement))
            self.assertEqual(run("agent-show", role), replacement.read_text())
            self.assertFalse((copy / ".codex").exists())
            self.assertFalse((copy / ".claude").exists())


class Routing(unittest.TestCase):
    def setUp(self):
        self.errors = self.enterContext(redirect_stderr(StringIO()))
        self.config = tomllib.loads((root / ".ai/routing.toml").read_text())
        self.args = Namespace(role="product", client="codex", data="synthetic",
                              author=None, provider=None, model=None, effort=None,
                              file=[], plan=False, work="")

    def dispatch(self, source=None):
        return agent["run"](self.args, self.config, source or StringIO("Assess scope"))

    def test_native_roles_and_defaults(self):
        self.args.plan = True
        from graph_clients import CLAUDE
        self.assertEqual(len(CLAUDE), 10)
        for role in CLAUDE:
            self.args.role = role
            prompt = f".ai/agents/atlas_{role}.md"
            codex = tomllib.loads((root / f".codex/agents/atlas-{role}.toml").read_text())
            claude = root / f".claude/agents/atlas-{role}.md"
            self.assertTrue((root / prompt).is_file())
            self.assertIn(".ai/policies/ATLAS_PRODUCT_SCOPE.md", (root / prompt).read_text())
            self.assertEqual(codex["name"], "atlas_" + role)
            self.assertIn(prompt, codex["developer_instructions"])
            self.assertIn(f"name: atlas-{role}\n", claude.read_text())
            if role == "challenger":
                self.assertTrue(claude.samefile(root / prompt))
                self.assertIn("tools: []", claude.read_text())
                self.assertEqual(codex["features"], dict.fromkeys(
                    ("shell_tool", "apps", "plugins", "memories", "request_permissions_tool"), False))
            else:
                self.assertIn(prompt, claude.read_text())
            self.assertEqual("mcp__" in claude.read_text(), role == "frontend")
            if role != "orchestrator":
                self.assertNotIn("Agent(", claude.read_text())
                self.assertIn("delegate", codex["developer_instructions"])
            for client in agent["CLIENTS"]:
                self.args.client = client
                routes = self.dispatch()["eligible"]
                self.assertEqual([r["provider"] for r in routes],
                                 [client, "claude" if client == "codex" else "codex"])
                high = role in {"orchestrator", "modeler", "migration", "challenger"}
                model = "gpt-6-astra" if client == "codex" else ("opus" if high else "sonnet")
                self.assertEqual(routes[0], dict(provider=client, model=model,
                                                 effort="high" if high else "medium"))

    def test_frontend_search_limits(self):
        claude = (root / ".claude/agents/atlas-frontend.md").read_text()
        tools = next(line for line in claude.splitlines() if line.startswith("tools: "))
        self.assertEqual(set(tools.removeprefix("tools: ").split(", ")), {
            "Read", "Grep", "Glob", "Bash", "Write", "Edit",
            "mcp__mobbin__search_screens", "mcp__mobbin__search_flows"})
        codex = tomllib.loads((root / ".codex/agents/atlas-frontend.toml").read_text())
        self.assertEqual(set(re.findall(r"mcp__\w+", codex["developer_instructions"])), {
            "mcp__codex_apps__mobbin_search_screens", "mcp__codex_apps__mobbin_search_flows"})

    def test_shared_challenger_edit_reaches_both_clients(self):
        copy = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        for folder in (".ai", ".codex/agents", ".claude/agents"):
            shutil.copytree(root / folder, copy / folder, symlinks=True)
        definition = copy / ".ai/agents/atlas_challenger.md"
        marker = "Check the synthetic approval evidence."
        with definition.open("a") as out:
            print(marker, file=out)
        self.assertIn(marker, (copy / ".claude/agents/atlas-challenger.md").read_text())
        codex = tomllib.loads((copy / ".codex/agents/atlas-challenger.toml").read_text())
        self.assertIn(".ai/agents/atlas_challenger.md", codex["developer_instructions"])
        self.args.role = "challenger"
        self.args.file = ["case.md"]
        (copy / "case.md").write_text("Optional MFA")
        scope = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"
        self.enterContext(patch.dict(agent["run"].__globals__, ROOT=copy))
        for client in agent["CLIENTS"]:
            self.args.client = client
            with self.subTest(client=client), patch("subprocess.run") as run:
                run.return_value.stdout = ('{"type":"result","subtype":"success","result":"Checked"}'
                                           if client == "claude" else
                                           '{"type":"item.completed","item":{"type":"agent_message",'
                                           '"text":"Checked"}}\n{"type":"turn.completed"}')
                self.assertEqual(self.dispatch()["provider"], client)
                cmd = run.call_args.args[0]
                data = run.call_args.kwargs["input"]
                if client == "claude":
                    instructions = cmd[cmd.index("--system-prompt") + 1]
                else:
                    instructions, data = data.rsplit("\n", 1)
                self.assertIn(marker, instructions)
                self.assertNotIn("tools: []", instructions)
                self.assertEqual(json.loads(data)["artifacts"], {
                    scope: (copy / scope).read_text(), "case.md": "Optional MFA"})

    def test_explicit_overrides(self):
        self.args.plan = True
        self.args.model = "selected"
        self.args.effort = "low"
        with self.assertRaisesRegex(ValueError, "Pin --provider"):
            self.dispatch()
        self.args.provider = "claude"
        self.assertEqual(self.dispatch()["eligible"], [
            dict(provider="claude", model="selected", effort="low")])

    def test_enterprise_denied_before_reading(self):
        self.args.data = "enterprise"
        for client in agent["CLIENTS"]:
            self.args.client = client
            source = StringIO("synthetic placeholder")
            with self.assertRaisesRegex(ValueError, "No permitted provider"):
                self.dispatch(source)
            self.assertEqual(source.tell(), 0)

    def test_unknown_or_ineligible_blocks_before_reading(self):
        source = StringIO("restricted history")
        for data in ("unknown", "restricted"):
            self.config["data"]["restricted"] = ["claude"]
            self.args.data = data
            self.args.provider = "codex"
            self.args.file = ["missing"]
            with self.assertRaisesRegex(ValueError, "No permitted provider"):
                self.dispatch(source)
            self.assertEqual(source.tell(), 0)

    def test_allowed_fallback_records_both_attempts(self):
        self.args.effort = "low"
        with patch.dict(agent["run"].__globals__, invoke=Mock(
                side_effect=[FileNotFoundError(), ("Checked", None)])):
            result = self.dispatch()
        self.assertEqual(result["failed"][0]["provider"], "codex")
        self.assertEqual(result["requested"]["provider"], "codex")
        self.assertEqual(result["provider"], "claude")
        self.assertIn("codex unavailable", self.errors.getvalue())
        self.assertEqual(result["attempted"]["effort"], "low")
        self.assertIsNone(result["model"])
        self.assertIsNone(result["effort"])

    def test_codex_review_inherits_only_the_sign_in_file_from_codex_home(self):
        source = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (source / "AGENTS.md").write_text("Excluded instructions")
        (source / "auth.json").write_text("{}")
        self.enterContext(patch.dict(os.environ, CODEX_HOME=str(source)))
        paths = []

        def inspect(cmd, *, cwd, env, **kwargs):
            home = Path(env["CODEX_HOME"])
            paths.extend([home, cwd])
            self.assertEqual(list(cwd.iterdir()), [])
            self.assertEqual(list(home.iterdir()), [home / "auth.json"])
            self.assertTrue((home / "auth.json").is_symlink())
            self.assertTrue((home / "auth.json").samefile(source / "auth.json"))
            raise subprocess.TimeoutExpired(cmd, 1)

        self.args.provider = "codex"
        with patch("subprocess.run", side_effect=inspect), self.assertRaisesRegex(ValueError, "unavailable"):
            self.dispatch()
        self.assertTrue(paths and all(not path.exists() for path in paths))
        self.assertEqual((source / "auth.json").read_text(), "{}")

    def test_evidence_runner_limits_tools_and_detects_unexpected_calls(self):
        for client, events in (
            ("codex", [{"type": "item.started", "item": {"type": "mcp_tool_call"}},
                       {"type": "turn.completed"}]),
            ("codex", [{"type": "item.completed", "item": {"type": "file_change"}},
                       {"type": "turn.completed"}]),
            ("claude", [{"type": "assistant", "message": {"content": [{"type": "tool_use"}]}},
                        {"type": "result", "subtype": "success", "result": "Done"}]),
        ):
            self.args.client = client
            with self.subTest(client=client), patch("subprocess.run") as run:
                run.return_value.stdout = "\n".join(map(json.dumps, events))
                with self.assertRaisesRegex(ValueError, "Unexpected tool activity"):
                    self.dispatch()
                self.assertEqual(run.call_count, 1)
                cmd = run.call_args.args[0]
                self.assertNotEqual(run.call_args.kwargs["cwd"], str(root))
                if client == "codex":
                    self.assertEqual(cmd[cmd.index("--sandbox") + 1], "read-only")
                    self.assertIn('approval_policy="never"', cmd)
                    self.assertEqual(cmd[cmd.index("multi_agent") - 1], "--disable")
                else:
                    self.assertEqual(cmd[cmd.index("--tools") + 1], "")
                    self.assertIn("--strict-mcp-config", cmd)

    def test_no_fallback_to_prohibited_provider(self):
        self.config["data"]["restricted"] = ["codex"]
        for fields in (dict(data="restricted"), dict(author="claude"),
                       dict(provider="codex", model="selected")):
            with self.subTest(fields=fields), patch("subprocess.run", side_effect=OSError()) as run:
                with patch.dict(vars(self.args), **fields):
                    with self.assertRaisesRegex(ValueError, "unavailable"):
                        self.dispatch(StringIO("inventory and history"))
                self.assertEqual(run.call_count, 1)
                self.assertEqual(run.call_args.args[0][0], "codex")
                if "model" in fields:
                    self.assertIn("selected", run.call_args.args[0])

    def test_challenge_needs_independent_evidence(self):
        self.args.role = "challenger"
        self.args.author = "codex"
        self.args.plan = True
        self.assertEqual([r["provider"] for r in self.dispatch()["eligible"]], ["claude"])
        self.args.plan = False
        for files in ([], ["./.ai/policies/ATLAS_PRODUCT_SCOPE.md"], ["../private"], [".env"]):
            self.args.file = files
            with self.assertRaises(ValueError):
                self.dispatch()
        with self.assertRaisesRegex(ValueError, "128 KiB"):
            self.dispatch(StringIO("x" * (agent["LIMIT"] + 1)))
