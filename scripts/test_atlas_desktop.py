"""Check desktop command boundaries without stopping the active writer."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class Desktop(unittest.TestCase):
    def test_desktop_lifecycle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for tool in ("kubectl", "launchctl", "curl"):
                stub = root / tool
                stub.write_text("""#!/bin/sh
echo "${0##*/} $*" >> "$HOME/commands"
case "$*" in
  *health) echo '{"ready":true}' ;;
  *explorer) echo 'Commercial Banking' ;;
  print*) test -f "$HOME/loaded" ;;
  bootstrap*) touch "$HOME/loaded" ;;
esac
""")
                stub.chmod(0o700)
            env = {**os.environ, "HOME": tmp, "PATH": tmp + ":/usr/bin:/bin"}
            for action in ("up", "check", "logs", "down"):
                subprocess.run(["scripts/atlas-desktop", action], env=env, check=True,
                               cwd=Path(__file__).resolve().parents[1])
            cmds = (root / "commands").read_text()
            self.assertIn("launchctl bootstrap", cmds)
            self.assertIn("launchctl bootout", cmds)
            self.assertIn("logs -f deployment/api", cmds)
            self.assertIn("scale deployment/api deployment/web --replicas=1", cmds)
            self.assertIn("scale deployment/web deployment/api --replicas=0", cmds)
            for line in cmds.splitlines():
                if line.startswith("kubectl"):
                    self.assertIn("--context kind-atlas-pilot -n atlas-desktop", line)
                    self.assertNotIn("delete", line)
            for port in (18081, 18082, 18085):
                self.assertEqual(cmds.count(f"127.0.0.1:{port}/api/health"), 2)
