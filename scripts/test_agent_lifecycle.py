"""Run lifecycle changes against disposable copies only."""
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for folder in (".ai", ".claude", ".agents", ".codex", "scripts"):
            shutil.copytree(ROOT / folder, self.root / folder, symlinks=True)
        for name in ("AGENTS.md", "CLAUDE.md", "justfile"):
            shutil.copy(ROOT / name, self.root)
        self.just("agent-create", "demo", "Verify synthetic data.")

    def just(self, *args, ok=True):
        p = subprocess.run(["just", *args], cwd=self.root, text=True, capture_output=True)
        self.assertEqual(p.returncode == 0, ok, p.stdout + p.stderr)
        return p.stdout

    def test_independent_clients(self):
        one = self.root / ".codex/agents/atlas-demo.toml"
        two = self.root / ".claude/agents/atlas-demo.md"
        self.just("agent-register", "demo", "codex")
        self.assertFalse(two.exists())
        text = one.read_text().replace("specialist.", "reviewer.")
        one.write_text(text)
        self.just("agent-register", "demo", "codex")
        self.assertEqual(one.read_text(), text)
        self.just("agent-register", "demo", "claude")
        self.assertIn("demo  Codex: atlas_demo  Claude: atlas-demo", self.just("agent-list"))
        self.just("agent-unregister", "demo", "codex")
        self.assertFalse(one.exists())
        self.assertIn("tools: Read, Grep, Glob\n", two.read_text())
        self.just("agent-register", "demo", "codex")
        self.assertEqual(one.read_text(), text)
        one.write_text(text.replace("atlas_demo.md", "missing.md"))
        self.just("agent-register", "demo", "codex", ok=False)
        self.assertIn("missing.md", one.read_text())

    def test_graph_links_and_challenger(self):
        for client, folder in (("claude", ".claude"), ("codex", ".agents")):
            self.just("agent-skill", "unregister", client, "atlas-graph", ok=False)
            link = self.root / folder / "skills/atlas-graph"
            link.unlink()
            self.just("agent-register", "demo", client, ok=False)
            self.just("agent-skill", "register", client, "atlas-graph")
            self.assertTrue(link.samefile(self.root / ".ai/skills/atlas-graph"))
            self.just("agent-register", "demo", client)
            self.just("agent-unregister", "challenger", client)
            self.just("agent-register", "challenger", client)
        self.assertTrue((self.root / ".claude/agents/atlas-challenger.md").is_symlink())
        self.assertIn("shell_tool = false", (self.root / ".codex/agents/atlas-challenger.toml").read_text())
