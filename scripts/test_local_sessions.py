"""Local session files: counts are right, text never leaves them and other projects are ignored."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import local_sessions

AT = "2026-12-29T10:00:0{}.000Z"
SECRET = "SECRET token_usage_record tool_result assistant"


class LocalSessionsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.repo, self.store = self.root / "atlas", self.root / "store.json"
        for name, value in dict(CLAUDE=self.root / "claude", CODEX=self.root / "codex", CHATS=self.root / "chats").items():
            patch.object(local_sessions, name, value).start()
        patch.object(local_sessions, "folders", lambda _: [self.repo]).start()
        self.addCleanup(patch.stopall)

    def write(self, path, *rows):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("".join(json.dumps(r) + "\n" for r in rows))
        return path

    def claude(self, cwd, session, folder=None, part=""):
        name = "".join(c if c.isalnum() else "-" for c in str(folder or cwd))
        said = dict(type="assistant", cwd=str(cwd), timestamp=AT.format(1), effort="medium", message=dict(
            id="m1", model="claude-x", content=[dict(type="text", text=SECRET)],
            usage=dict(input_tokens=1, cache_read_input_tokens=20, cache_creation_input_tokens=300, output_tokens=4)))
        ran = dict(type="user", cwd=str(cwd), timestamp=AT.format(5), message=dict(content=[
            dict(type="tool_result", content=SECRET, is_error=True), dict(type="tool_result", content=SECRET)]))
        return self.write(local_sessions.CLAUDE / name / (part or f"{session}.jsonl"), said, said, ran,
                          dict(type="user", cwd=str(cwd), timestamp=AT.format(6), message=dict(content=SECRET)))

    def codex(self, cwd, thread, session, model="gpt-x"):
        usage = dict(input_tokens=100, cached_input_tokens=60, output_tokens=7)
        return self.write(
            local_sessions.CODEX / f"sessions/2026/12/29/rollout-1-{thread}.jsonl",
            dict(type="session_meta", timestamp=AT.format(0), payload=dict(id=thread, session_id=session, cwd=str(cwd))),
            dict(type="turn_context", timestamp=AT.format(1), payload=dict(model=model, effort="low", cwd=SECRET)),
            dict(type="token_usage_record", timestamp=AT.format(2), payload=dict(thread_id=thread, usage=usage)),
            dict(type="token_usage_record", timestamp=AT.format(2), payload=dict(thread_id="parent-history", usage=usage)),
            dict(type="event_msg", timestamp=AT.format(3), payload=dict(type="item_completed", item=dict(
                type="CommandExecution", status="failed", command=SECRET))),
            dict(type="event_msg", timestamp=AT.format(4), payload=dict(type="item_completed", item=dict(type="AgentMessage", text=SECRET))))

    def load(self, *chats):
        return local_sessions.load(self.repo, self.store, chats)

    def test_counts_each_response_once_and_adds_subagents(self):
        self.claude(self.repo, "c1")
        self.claude(self.repo, "c1", part="c1/subagents/agent-1.jsonl")
        self.codex(self.repo, "x1", "x1")
        self.codex(self.repo / "web", "x2", "x1", model="gpt-small")
        found = self.load()
        self.assertEqual(sorted(found), ["claude/c1", "codex/x1"])
        c, x = found["claude/c1"], found["codex/x1"]
        self.assertEqual([c[k] for k in local_sessions.COUNTS], [2, 642, 40, 8, 4, 2])
        self.assertEqual([x[k] for k in local_sessions.COUNTS], [2, 200, 120, 14, 2, 2])
        self.assertEqual((c["model"], c["effort"], x["model"], x["effort"]), ("claude-x", "medium", "gpt-x", "low"))
        self.assertTrue(c["startedAt"].startswith("2026-12-29T10:00:01") and c["endedAt"].startswith("2026-12-29T10:00:05"))

    def test_other_projects_and_text_are_never_recorded(self):
        self.claude(self.root / "atlas-other", "o1")
        self.claude(self.root / "atlas/../private", "o2", folder=self.repo)  # A colliding folder name.
        self.claude(self.root / "private", "o3", folder=self.repo)
        self.codex(self.root / "private", "o4", "o4")
        self.codex(self.repo, "x1", "x1")
        self.assertEqual(sorted(self.load()), ["codex/x1"])
        self.assertNotIn("SECRET", self.store.read_text())
        self.assertEqual([Path(p).stem for p in json.loads(self.store.read_text())["files"]], ["rollout-1-x1"])

    def test_chat_sessions_need_a_saved_run(self):
        for name in ("run-1", "run-2"):
            self.claude(local_sessions.CHATS / name, name)
        self.assertEqual(self.load(), {})
        self.assertEqual(sorted(self.load("run-1", "missing")), ["claude/run-1"])

    def test_rereads_only_changed_files_and_survives_bad_ones(self):
        path = self.codex(self.repo, "x1", "x1")
        self.write(path.with_name("rollout-1-bad.jsonl"), ["not a session"])
        before = self.load()
        with patch.object(local_sessions, "codex", side_effect=AssertionError("read again")):
            self.assertEqual(self.load(), before)
        with path.open("a") as out:
            out.write('{"type":"token_usage_record","payload":{"thread_id":"x1","usage":{"input_tokens":1,"cached_input_tokens":0,"output_tokens":1}},"timestamp":"%s"}\n{"type":"token_us' % AT.format(9))
        self.assertEqual(self.load()["codex/x1"]["requests"], 2)
        self.store.write_text("[]")
        self.assertEqual(self.load()["codex/x1"]["requests"], 2)


if __name__ == "__main__":
    unittest.main()
