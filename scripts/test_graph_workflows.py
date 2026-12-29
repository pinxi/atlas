"""Offline guards for graph role exercises. Never launch native clients here."""
import json
import unittest
from unittest.mock import patch

import graph_workflows as checks


SHA = "12345678" + "a" * 32
ANSWER = "12345678 RUN-8 T-1 T-2"


class Workflows(unittest.TestCase):
    def test_profiles_restrict_access(self):
        for client, role, access in checks.policies(checks.ROOT):
            shell = access in ("Bash", "inherited shell")
            with self.subTest(role=role, client=client):
                cmd, prompt = checks.assignment(client, role, shell, {"sha": SHA})
                self.assertEqual(SHA in prompt, not shell)
                self.assertNotIn("mgagent", cmd)
                if client == "codex":
                    self.assertIn("read-only", cmd)
                    self.assertEqual("shell_tool" in cmd, not shell)
                    self.assertIn("memories", cmd)
                else:
                    self.assertEqual(cmd[cmd.index("--tools") + 1], "Bash" if shell else "")
                    self.assertIn("--strict-mcp-config", cmd)
                    self.assertIn("--no-session-persistence", cmd)

    @patch.object(checks, "trace")
    def test_packet_omits_verdict_and_outcomes(self, trace):
        trace.return_value = dict(anchors=[], dependentPaths=[], gaps=["EXCLUDED"], evidence=[dict(
            task="T-1", currentVersion=2, inputVersion=1, owner="atlas_engineer", run="RUN-8",
            checkId="test", verdict="EXCLUDED", outcome="EXCLUDED", observations=["EXCLUDED"])])
        self.assertNotIn("EXCLUDED", json.dumps(checks.fixture()))

    def test_codex_proof(self):
        def completed(**item):
            return dict(type="item.completed", item=item)
        read = completed(type="command_execution", command="sh -c 'cat evidence.json'",
                         exit_code=0, aggregated_output=SHA)
        reply = [completed(type="agent_message", text=ANSWER), {"type": "turn.completed"}]
        checks.verify("codex", True, [read, *reply], SHA)
        checks.verify("codex", False, reply, SHA)
        for shell, rows in [(False, [read, *reply]), (True, reply), (True, [read, read, *reply])]:
            with self.assertRaises(ValueError):
                checks.verify("codex", shell, rows, SHA)

    def test_claude_proof(self):
        call = dict(type="tool_use", id="read", name="Bash", input={"command": "cat evidence.json"})
        result = dict(type="tool_result", tool_use_id="read", content=SHA)
        rows = [dict(type="assistant", message=dict(content=[call])),
                dict(type="user", message=dict(content=[result])),
                dict(type="result", subtype="success", result=ANSWER)]
        checks.verify("claude", True, rows, SHA)
        checks.verify("claude", False, rows[-1:], SHA)
        with self.assertRaises(ValueError):
            checks.verify("claude", False, rows, SHA)
        result["is_error"] = True
        with self.assertRaises(ValueError):
            checks.verify("claude", True, rows, SHA)
        with self.assertRaises(ValueError):
            checks.verify("claude", False, [dict(rows[-1], result=ANSWER + "0")], SHA)
