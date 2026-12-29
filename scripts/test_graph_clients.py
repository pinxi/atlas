"""Offline checks. No provider, Docker or Atlas connection required."""
import json
from pathlib import Path
import shutil
import tempfile
import tomllib
import unittest
from unittest.mock import patch

import graph_clients as clients


class Permissions(unittest.TestCase):
    def test_native_access(self):
        rows = list(clients.policies(clients.ROOT))
        self.assertEqual(len(rows), 20)
        for client in clients.CLIENTS:
            roles = {role: access for name, role, access in rows if name == client}
            self.assertEqual(roles.pop("challenger"), "tool-free packet, blind first pass")
            if client == "codex":
                self.assertEqual(set(roles.values()), {"inherited shell"})
            else:
                self.assertEqual({k for k, v in roles.items() if v == "sanitized packet"},
                                 {"discovery", "migration", "product"})
                self.assertEqual(roles["test"], "Bash")
                self.assertEqual(list(roles.values()).count("Bash"), 6)

    def fixture(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for folder in (".ai", ".codex/agents", ".claude/agents", ".agents/skills", ".claude/skills"):
            shutil.copytree(clients.ROOT / folder, root / folder, symlinks=True)
        return root

    def test_custom_route_preserves_builtin_permissions(self):
        root = self.fixture()
        routing = root / ".ai/routing.toml"
        if "custom" not in tomllib.loads(routing.read_text())["roles"]:
            with routing.open("a") as routes:
                routes.write('\ncustom = ["demo", "medium", "demo", "medium"]\n')
        self.assertEqual(list(clients.policies(root)), list(clients.policies(clients.ROOT)))

    def test_rejects_role_expansion(self):
        root = self.fixture()
        for file, before, after in (
            (".codex/agents/atlas-challenger.toml", "shell_tool = false", "shell_tool = true"),
            (".claude/agents/atlas-challenger.md", "tools: []", "tools: Bash"),
            (".claude/agents/atlas-product.md", "Glob", "Glob, Bash"),
            (".claude/agents/atlas-test.md", "Bash", "Bash, Edit"),
            (".claude/agents/atlas-orchestrator.md", "Agent(atlas-test), ", ""),
            (".claude/agents/atlas-engineer.md", "Write", "Write, mcp__other__run_query"),
        ):
            path = root / file
            text = path.read_text()
            path.write_text(text.replace(before, after))
            with self.subTest(file=file), self.assertRaises(ValueError):
                list(clients.policies(root))
            path.write_text(text)
        self.assertEqual(len(list(clients.policies(root))), 20)


ARGS = {"query": "Cypher OPTIONAL MATCH", "limit": 1, "product": "database"}
URL = "https://memgraph.com/docs/database/querying/clauses/optional-match"


def events(client):
    if client == "codex":
        return [{"type": "turn.started"}, {"type": "item.completed", "item": {
            "type": "mcp_tool_call", "server": "memgraph-docs", "tool": "search_docs",
            "arguments": ARGS, "status": "completed", "result": {"content": [{"text": URL}]}}},
            {"type": "turn.completed"}]
    return [{"type": "assistant", "message": {"content": [
                {"type": "tool_use", "id": "1", "name": "mcp__memgraph-docs__search_docs",
                 "input": ARGS}]}},
            {"type": "user", "message": {"content": [
                {"type": "tool_result", "tool_use_id": "1", "content": URL}]}},
            {"type": "result", "subtype": "success", "result": URL}]


class Docs(unittest.TestCase):
    @patch("subprocess.run")
    def test_no_freeform_upload(self, run):
        for client in clients.CLIENTS:
            with self.assertRaises(ValueError):
                clients.docs(client, "unreviewed task text")
        run.assert_not_called()

    @patch("subprocess.run")
    def test_isolated_search(self, run):
        for client in clients.CLIENTS:
            run.return_value.stdout = "\n".join(map(json.dumps, events(client)))
            self.assertEqual(clients.docs(client, "OPTIONAL MATCH"), URL)
            cmd = run.call_args.args[0]
            self.assertFalse(Path(run.call_args.kwargs["cwd"]).exists())
            self.assertIn(json.dumps(ARGS), run.call_args.kwargs["input"])
            self.assertIn("https://mcp-docs.memgraph.com", " ".join(cmd))
            if client == "codex":
                self.assertIn("--ignore-user-config", cmd)
                self.assertIn("--ephemeral", cmd)
                self.assertIn('mcp_servers.memgraph-docs.enabled_tools=["search_docs"]', cmd)
                self.assertIn("shell_tool", cmd)
            else:
                self.assertIn("--no-session-persistence", cmd)
                self.assertIn("--strict-mcp-config", cmd)
                self.assertEqual(cmd[cmd.index("--permission-mode") + 1], "dontAsk")
                self.assertEqual(cmd[cmd.index("--tools") + 1], "")
                self.assertEqual(cmd[cmd.index("--disallowedTools") + 1],
                                 "mcp__memgraph-docs__report_docs_issue")

    def test_codex_only_ignores_startup_diagnostics(self):
        turn, call, done = events("codex")
        diagnostic = {"type": "item.completed", "item": {"type": "error"}}
        self.assertEqual(clients.source("codex", [diagnostic, turn, call, done], ARGS), URL)
        for bad in ([turn, diagnostic, call, done], [call, turn, call, done],
                    [turn, call, call, done], [turn, dict(diagnostic, item={"type": "command_execution"}), call, done]):
            with self.assertRaises(ValueError):
                clients.source("codex", bad, ARGS)

    def test_rejects_unverified_results(self):
        for client in clients.CLIENTS:
            good = events(client)
            failed = events(client)
            if client == "codex":
                failed[1]["item"]["status"] = "failed"
            else:
                failed[1]["message"]["content"][0]["is_error"] = True
            for bad in ([good[-1]], good[:-1], [good[0], *good], failed,
                        json.loads(json.dumps(good).replace("search_docs", "report_docs_issue")),
                        json.loads(json.dumps(good).replace(URL, "missing", 1))):
                with self.subTest(client=client), self.assertRaises(ValueError):
                    clients.source(client, bad, ARGS)


if __name__ == "__main__":
    unittest.main()
