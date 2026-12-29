"""Run lifecycle changes against disposable copies only."""
import contextlib
import io
import json
import tomllib
from pathlib import Path
import re
import runpy
from unittest.mock import patch
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        # The operator may already have registered our example names.
        omit = shutil.ignore_patterns("atlas_demo.md*", "atlas-demo.*", "atlas_trial.md*", "atlas-trial.*")
        for folder in (".ai", ".claude", ".agents", ".codex", "scripts"):
            shutil.copytree(ROOT / folder, self.root / folder, symlinks=True, ignore=omit)
        routes = self.root / ".ai/routing.toml"
        routes.write_text(re.sub(r"(?m)^(demo|trial)\s*=.*\n?", "", routes.read_text()))
        for name in ("AGENTS.md", "CLAUDE.md", "justfile"):
            shutil.copy(ROOT / name, self.root)
        self.baseline = self.state()
        self.initial_roles = len(tomllib.loads((self.root / ".ai/routing.toml").read_text())["roles"])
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

    def register_both(self):
        for client in ("codex", "claude"):
            self.just("agent-register", "demo", client)

    def state(self):
        return {p.relative_to(self.root): p.read_bytes() for folder in (".ai", ".codex", ".claude")
                for p in (self.root / folder).rglob("*") if p.is_file()}

    def test_rename_retire_and_delete(self):
        self.register_both()
        lesson = self.root / ".ai/lessons/version.md"
        lesson.write_text("Historical source atlas_demo at a prior commit.")
        before = self.state()
        self.just("agent-rename", "demo", "engineer", ok=False)
        self.just("agent-delete", "demo", "--approve-delete", ok=False)
        self.assertIn("atlas_trial.md", self.just("agent-rename", "demo", "trial", "--dry-run"))
        self.assertEqual(before, self.state())
        self.just("agent-rename", "demo", "trial")
        self.assertIn("trial  Codex: atlas_trial  Claude: atlas-trial", self.just("agent-list"))
        self.assertIn("atlas_trial.md", (self.root / ".claude/agents/atlas-trial.md").read_text())
        self.assertIn("atlas_demo", lesson.read_text())
        self.just("agent-retire", "trial")
        self.assertNotIn("trial", self.just("agent-list"))
        self.just("agent-create", "trial", ok=False)
        self.just("agent-delete", "trial", ok=False)
        self.assertIn("atlas_trial.md.retired", self.just("agent-delete", "trial", "--dry-run"))
        self.just("agent-delete", "trial", "--approve-delete")
        self.assertFalse(list(self.root.rglob("atlas?trial.*")))

    def test_dangling_references(self):
        self.register_both()
        agent = self.root / ".ai/agents/atlas_engineer.md"
        agent.write_text(agent.read_text() + "Send to atlas_demo.")
        self.just("agent-retire", "demo", ok=False)
        agent.write_text(agent.read_text().removesuffix("Send to atlas_demo."))
        (self.root / ".agents/skills/atlas-graph").unlink()
        self.just("agent-rename", "demo", "new", ok=False)
        self.assertTrue((self.root / ".ai/agents/atlas_demo.md").exists())

    def test_interruption_restores_only_affected_paths(self):
        self.register_both()
        unrelated = self.root / ".ai/lessons/untracked.md"
        unrelated.write_text("Unrelated edit")
        initial = self.state()
        with contextlib.chdir(self.root):
            lifecycle = runpy.run_path(".ai/scripts/agents.py")
            original = Path.unlink
            def interrupt(path, *args, **kwargs):
                original(path, *args, **kwargs)
                if path.name == "atlas_demo.md":
                    raise KeyboardInterrupt
            for action, new in (("rename", "trial"), ("retire", None)):
                with (self.assertRaises(KeyboardInterrupt), patch.object(Path, "unlink", interrupt),
                      contextlib.redirect_stdout(io.StringIO())):
                    lifecycle["transition"]("demo", action, new)
                self.assertEqual(initial, self.state())

    def test_approved_deletion_retains_git_history(self):
        self.register_both()
        def git(*args):
            return subprocess.check_output(
                ["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.org",
                 "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                cwd=self.root, text=True)
        git("init", "-q")
        git("add", ".ai", ".codex", ".claude")
        git("commit", "-qm", "Pin agent for synthetic run")
        revision = git("rev-parse", "HEAD").strip()
        subject = ".ai/agents/atlas_demo.md"
        original = (self.root / subject).read_text()
        self.just("agent-retire", "demo")
        self.just("agent-delete", "demo", "--approve-delete")
        git("commit", "-qam", "Remove the retired fixture")
        self.assertEqual(git("show", f"{revision}:{subject}"), original)
        unrelated = self.root / ".ai/lessons/T-23.md"
        unrelated.write_text("Preserve local edit")
        git("restore", "--source", revision, "--", subject, ".ai/routing.toml",
            ".codex/agents/atlas-demo.toml", ".claude/agents/atlas-demo.md")
        self.assertIn("demo  Codex: atlas_demo", self.just("agent-list"))
        self.assertEqual(unrelated.read_text(), "Preserve local edit")

    def test_access_checks(self):
        self.register_both()
        self.assertIn(f"Validated {self.initial_roles + 1} roles", self.run_check())
        for path, before, after in (
            (".codex/agents/atlas-demo.toml", "atlas_demo.md", "missing.md"),
            (".claude/agents/atlas-demo.md", "Glob", "Glob, Bash"),
            (".claude/agents/atlas-challenger.md", "tools: []", "tools: Bash"),
            (".ai/agents/atlas_challenger.md", "# Challenger", "# Challenger\nRun dev_graph.py"),
            (".ai/routing.toml", "demo =", "other ="),
            (".codex/config.toml", "max_depth = 2", "max_depth = 2\n[capture]\nconnectors='all'"),
        ):
            file = self.root / path
            content = file.read_text()
            self.assertIn(before, content)
            file.write_text(content.replace(before, after))
            with self.subTest(path=path):
                self.run_check(ok=False)
            file.write_text(content)
        duplicate = self.root / ".codex/agents/other.toml"
        shutil.copy(self.root / ".codex/agents/atlas-product.toml", duplicate)
        self.run_check(ok=False)
        duplicate.unlink()
        self.assertIn(f"Validated {self.initial_roles + 1} roles", self.run_check())
        (self.root / ".agents/skills/atlas-graph").unlink()
        self.run_check(ok=False)

    def run_check(self, ok=True):
        p = subprocess.run(["python3", "-B", ".ai/scripts/agents.py", "check"],
                           cwd=self.root, text=True, capture_output=True)
        self.assertEqual(p.returncode == 0, ok, p.stdout + p.stderr)
        return p.stdout

    def test_capture_settings(self):
        codex = self.root / ".codex/config.toml"
        for value in ("capture = false", "[capture]\nconnectors = ''",
                      "[capture]\nenabled = false\nconnectors = 'all'", "# capture = true"):
            codex.write_text(value)
            self.run_check()
        for value in ("capture = true", "[capture]\nenabled = true", "auto_capture = true"):
            codex.write_text(value)
            self.run_check(ok=False)
        codex.write_text("capture = false")
        claude = self.root / ".claude/settings.json"
        claude.write_text('{"hooks":[{"enabled": false, "command":"memgraph-context-graph capture"}]}')
        self.run_check()
        claude.write_text('{"hooks":[{"command":"memgraph-context-graph capture"}]}')
        self.run_check(ok=False)

    def test_both_clients_through_retirement(self):
        def routes(role):
            for client in ("codex", "claude"):
                result = subprocess.check_output(
                    ["scripts/atlas-agent", role, "--client", client, "--data", "synthetic", "--plan"],
                    cwd=self.root, text=True)
                self.assertEqual(json.loads(result)["eligible"][0]["provider"], client)
        update = self.root / "revision.md"
        update.write_text(self.just("agent-show", "demo") + "Check both endpoints.\n")
        self.just("agent-update", "demo", str(update))
        self.register_both()
        routes("demo")
        self.run_check()
        self.just("agent-rename", "demo", "trial")
        routes("trial")
        self.run_check()
        self.just("agent-retire", "trial")
        self.just("agent-delete", "trial", "--approve-delete")
        self.run_check()
        for role in tomllib.loads((self.root / ".ai/routing.toml").read_text())["roles"]:
            routes(role)
        self.assertEqual(self.baseline, self.state())
        for name in (".agents", ".claude"):
            self.assertTrue((self.root / name / "skills/atlas-graph").samefile(
                self.root / ".ai/skills/atlas-graph"))
