"""Session summaries, attribution and launcher settings offline. Opt in to a real Memgraph refresh."""
from contextlib import redirect_stdout
import copy
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import urllib.error
from unittest.mock import patch

import dev_graph
import dev_stack

WORK = {"tasks": [{"id": "T-1", "version": 2, "title": "One", "status": "Done", "dependsOn": []},
                  {"id": "T-2", "version": 1, "title": "Two", "status": "Ready", "dependsOn": ["T-1"]}],
        "objectives": [{"id": "OBJ-3", "version": 1, "title": "Goal", "status": "Ready",
                        "links": [{"taskId": "T-1", "version": 2}]}],
        "activity": [{"item": {"id": "T-1", "version": v}} for v in (1, 2)] + [{"item": {"id": "T-2", "version": 1}}]}


def event(work="T-1@2", **fields):
    kv = lambda d: [{"key": k.replace("__", "."), "value": {"stringValue": str(v)}} for k, v in d.items()]
    return json.dumps({"resourceLogs": [{"resource": {"attributes": kv({"atlas__role": "atlas_test", "atlas__work": work})},
                                         "scopeLogs": [{"logRecords": [{"attributes": kv(fields)}]}]}]})


class StackTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        (self.home / "telemetry").mkdir()
        self.enterContext(patch.object(dev_stack, "HOME", self.home))
        self.enterContext(patch.dict(os.environ, clear=False))
        for key in dev_stack.SESSION_KEYS.values():
            os.environ.pop(key, None)

    def write(self, *rows):
        (self.home / "telemetry/agents.jsonl").write_text("\n".join(rows) + "\n")

    def test_token_rules_differ_by_client(self):
        self.write(
            event(event__name="api_request", session__id="c", event__timestamp="2030-01-01T00:00:10Z", duration_ms=4000,
                  input_tokens=2, cache_read_tokens=30, cache_creation_tokens=5, output_tokens=7, cost_usd=0.5, model="m"),
            event(event__name="codex.sse_event", conversation__id="x", event__timestamp="2030-01-01T00:00:00Z",
                  input_token_count=11444, output_token_count=0),
            event(event__name="codex.sse_event", conversation__id="x", event__timestamp="2030-01-01T00:00:05Z",
                  input_token_count=100, cached_token_count=60, output_token_count=9),
            event(event__name="codex.tool_result", conversation__id="x", event__timestamp="2030-01-01T00:00:06Z", success="false"),
            '{"partial')
        rows = dev_stack.sessions()
        claude, codex = rows["claude/c"], rows["codex/x"]
        self.assertEqual((claude["inputTokens"], claude["cachedTokens"], claude["outputTokens"]), (37, 30, 7))
        self.assertEqual((claude["seconds"], claude["costUsd"]), (4.0, 0.5))
        self.assertEqual((codex["requests"], codex["inputTokens"], codex["outputTokens"]), (1, 100, 9))
        self.assertEqual((codex["toolCalls"], codex["toolFailures"], codex["costUsd"]), (1, 1, None))

    def test_repeated_delivery_counts_once(self):
        sent = [event(event__name="api_request", session__id="c", event__timestamp=f"2030-01-01T00:00:1{n}Z", input_tokens=5)
                for n in range(2)]
        self.write(*sent, sent[0])
        row = dev_stack.sessions()["claude/c"]
        self.assertEqual((row["requests"], row["inputTokens"]), (2, 10))

    def test_queries_and_declared_work_without_telemetry_stay_unknown(self):
        os.environ["CLAUDE_CODE_SESSION_ID"] = "abc"
        self.assertTrue(dev_stack.record("work", work="T-1@2", role="atlas_engineer"))
        self.assertTrue(dev_stack.record("query", path="justfile"))
        row = dev_stack.sessions()["claude/abc"]
        self.assertEqual((row["graphQueries"], row["work"], row["paths"]), (1, {"T-1@2"}, {"justfile"}))
        self.assertIsNone(row["inputTokens"])
        self.assertIsNone(row["toolCalls"])
        with patch.object(dev_stack, "use", side_effect=OSError), patch("sys.argv", ["x", "sessions"]), redirect_stdout(StringIO()) as out:
            dev_stack.main()  # The report works with the graph off.
        self.assertEqual(json.loads(out.getvalue())["result"][0]["work"], ["T-1@2"])

    def test_failed_query_is_not_recorded(self):
        os.environ["CLAUDE_CODE_SESSION_ID"] = "abc"
        with patch.object(dev_stack, "use", side_effect=OSError):
            with self.assertRaises(OSError):
                dev_graph.live("justfile", {}, {})
            with patch("sys.argv", ["x", "recall", "launcher"]), self.assertRaises(SystemExit):
                dev_stack.main()
        self.assertEqual(dev_stack.sessions(), {})

    def test_limits_enter_the_graph(self):
        row = dict(name="7-day", usedPercent=5, resetsAt=None)
        (self.home / "limits.json").write_text(json.dumps({"codex": {"readAt": "2030-01-01T00:00:00+00:00", "windows": [row]}}))
        nodes, _, _ = dev_stack.evidence(copy.deepcopy(WORK))
        self.assertEqual(nodes["Limit:codex/7-day"], dict(
            id="Limit:codex/7-day", name="codex/7-day", client="codex", window="7-day", order=0,
            usedPercent=5, resetsAt=None, readAt="2030-01-01T00:00:00+00:00"))

    def test_nested_clients_are_not_guessed(self):
        os.environ.update(CLAUDE_CODE_SESSION_ID="abc", CODEX_THREAD_ID="def")
        self.assertFalse(dev_stack.record("query", path="justfile"))
        self.assertEqual(dev_stack.sessions(), {})

    def test_launcher_keeps_content_logging_off(self):
        env, extra = dev_stack.telemetry("claude", "atlas_test", "T-1@2")
        self.assertEqual({v for k, v in env.items() if k.startswith("OTEL_LOG_")}, {"0"})
        self.assertEqual(extra, [])
        self.assertIn("otel.log_user_prompt=false", dev_stack.telemetry("codex", "atlas_test")[1])
        for bad in (("claude", "x,atlas.work=T-9@1"), ("claude", "atlas_test", "T-1")):
            with self.assertRaises(ValueError):
                dev_stack.telemetry(*bad)

    def test_unknown_pin_is_not_linked(self):
        self.write(event("T-1@9", event__name="api_request", session__id="c", event__timestamp="2030-01-01T00:00:00Z"),
                   event("T-1@1", event__name="api_request", session__id="d", event__timestamp="2030-01-01T00:00:00Z"))
        with (patch.object(dev_stack, "commits", return_value=({}, {})), patch.object(dev_stack, "lessons", return_value={})):
            _, links, _ = dev_stack.evidence(copy.deepcopy(WORK))
        self.assertIn(("Session:claude/d", "WORKED_ON", "Revision:T-1@1"), links)
        self.assertFalse([l for l in links if l[0] == "Session:claude/c"])

    def test_local_sessions_fill_gaps_and_join_chat_runs(self):
        self.write(event("T-1@1", event__name="api_request", session__id="both", event__timestamp="2030-01-01T00:00:00Z", cost_usd=2))
        counts = dict(dev_stack.local_sessions.summary(), requests=9, startedAt="2030-01-01T00:00:00+00:00", endedAt="2030-01-01T00:01:00+00:00")
        run = dict(recorder="helper", client="claude", sessionRef="chat", agent="atlas_orchestrator",
                   workedOn=[dict(id="T-1", version=1), dict(id="OBJ-1", version=1)])

        def answer(path):
            if path.endswith("RUN-1"):  # A skipped number does not end the list.
                raise urllib.error.HTTPError(path, 404, "missing", None, BytesIO())
            if path.endswith("RUN-2"):
                return dict(run=run)
            raise urllib.error.HTTPError(path, 404, "missing", None, BytesIO())
        with (patch.object(dev_stack.Path, "home", return_value=self.home.parent), patch.object(dev_stack, "HOME", self.home.parent / ".atlas-dev"),
              patch.object(dev_stack, "lines", side_effect=lambda pattern: map(json.loads, (self.home / "telemetry/agents.jsonl").read_text().splitlines()) if "agents" in pattern else []),
              patch.object(dev_stack, "atlas", side_effect=answer),
              patch.object(dev_stack.local_sessions, "load", return_value={"claude/both": dict(counts), "claude/chat": dict(counts)}) as load):
            rows = dev_stack.sessions()
        self.assertEqual(load.call_args.args[2], {"chat"})
        self.assertEqual((rows["claude/both"]["requests"], rows["claude/both"]["costUsd"]), (1, 2))
        self.assertEqual((rows["claude/chat"]["requests"], rows["claude/chat"]["costUsd"], rows["claude/chat"]["role"]), (9, None, "atlas_orchestrator"))
        self.assertEqual(rows["claude/chat"]["work"], {"T-1@1", "OBJ-1@1"})

    def test_agent_launches_without_collector_or_task_lookup(self):
        with (patch.object(dev_stack, "collecting", return_value=False), patch.object(dev_stack, "pinned") as pin,
              patch("sys.argv", ["x", "agent", "codex", "T-1", "--role", "atlas_test", "--", "exec", "hi"]),
              patch("sys.stderr", new_callable=StringIO), patch("os.execvpe") as start):
            dev_stack.main()
            pin.assert_not_called()
            self.assertEqual(start.call_args.args[1], ["codex", "exec", "hi"])

    def test_codex_options_follow_exec(self):
        with (patch.object(dev_stack, "collecting", return_value=True), patch.object(dev_stack, "pinned", return_value="T-1@2"),
              patch("sys.argv", ["x", "agent", "codex", "T-1", "--role", "atlas_test", "--", "exec", "hi"]),
              patch.dict(os.environ, CLAUDE_CODE_SESSION_ID="parent"), patch("os.execvpe") as start):
            dev_stack.main()
            command, env = start.call_args.args[1:]
        self.assertEqual((command[:3], command[-1]), (["codex", "exec", "-c"], "hi"))
        self.assertNotIn("CLAUDE_CODE_SESSION_ID", env)
        self.assertIn("atlas.role=atlas_test,atlas.work=T-1@2", env["OTEL_RESOURCE_ATTRIBUTES"])

    def test_only_committed_lessons(self):
        repo = self.home / "repo"
        (repo / ".ai/lessons").mkdir(parents=True)

        def git(*args):
            subprocess.run(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false",
                            "-c", "core.hooksPath=/dev/null", *args], cwd=repo, check=True, capture_output=True)
        git("init", "-b", "main")
        for text in ("First", "Corrected"):
            (repo / ".ai/lessons/T-1.md").write_text(text)
            git("add", "--all")
            git("commit", "-m", "T-1 lesson")
        (repo / ".ai/lessons/T-2.md").write_text("Unreviewed")
        with patch.object(dev_stack, "ROOT", repo):
            found = dev_stack.lessons()
        self.assertEqual({k: (v["text"], v["revisions"]) for k, v in found.items()}, {"T-1": ("Corrected", 2)})

    @unittest.skipUnless(os.getenv("ATLAS_GRAPH_TEST") == "1", "Opt in to disposable Memgraph")
    def test_refresh_rebuild_and_outage(self):
        from dev_graph import disposable
        count = lambda db: db.query("MATCH (n:Dev) RETURN count(n) AS n")[0]["n"]
        with disposable() as (url, _), patch.object(dev_stack, "BOLT", url):
            with patch.object(dev_stack, "tasks", side_effect=lambda: copy.deepcopy(WORK)):
                state = lambda db: (count(db), db.query("MATCH (s:Sync) RETURN s.digest AS d")[0]["d"])
                first, _ = dev_stack.use(state)
                self.assertEqual(dev_stack.use(state)[0], first)
                dev_stack.use(lambda db: db.query("CREATE (:AtlasDecision {id:'other'})"))
                dev_stack.use(lambda db: db.query("MATCH (n:Dev) DETACH DELETE n"))
                self.assertEqual(dev_stack.use(state)[0], first)
                self.assertEqual(dev_stack.use(lambda db: db.query("MATCH (n:AtlasDecision) RETURN count(n) AS n"))[0], [{"n": 1}])
                found, _ = dev_stack.use(lambda db: dev_stack.recall(db, "launcher"))
                self.assertEqual([r["lesson"] for r in found], ["T-23"])
                changes = {"a" * 40: ["T-1"]}
                with patch.object(dev_stack, "commits", return_value=(changes, {"a" * 40: ["demo.py"]})):
                    answer = dev_graph.live("demo.py", changes, dev_graph.sources("demo.py", changes, WORK, []))
                self.assertEqual([t["task"] for t in answer["directTasks"]], ["T-1"])
                self.assertEqual(answer["openDependents"][0]["chain"], ["T-1", "T-2"])
                dev_stack.use(state)
                other = self.home / "other"
                subprocess.run(["git", "init", "-q", str(other)], check=True)
                with patch.object(dev_stack, "ROOT", other), self.assertRaises(PermissionError):
                    dev_stack.use(state)
                self.assertEqual(dev_stack.use(state)[0], first)
            with patch.object(dev_stack, "tasks", side_effect=OSError):
                kept, gaps = dev_stack.use(state)
            self.assertEqual(kept, first)
            self.assertIn("Graph last refreshed", gaps[0])


if __name__ == "__main__":
    unittest.main()
