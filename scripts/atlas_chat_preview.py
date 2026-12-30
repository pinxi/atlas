"""Give the existing chat change action a worktree-scoped Kubernetes preview."""
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
import urllib.request

from atlas_preview import name_for


def main(action, path):
    root = Path(path)
    if action not in ("up", "down") or root.name != "code" or root.is_symlink():
        raise SystemExit("Unexpected chat preview")
    name = name_for(root)
    job = "local.atlas.chat." + name
    if subprocess.run(["launchctl", "list", job], capture_output=True).returncode == 0:
        subprocess.check_call(["launchctl", "remove", job])
    # Run the launcher and templates from the helper's main checkout.
    subprocess.check_call([sys.executable, "-B", "scripts/atlas-k8s", "preview", action,
                           "--worktree", str(root)])
    if action == "down":
        return
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    config = Path.home() / ".atlas-dev/k8s/kubeconfig"
    subprocess.check_call(["launchctl", "submit", "-l", job, "--", shutil.which("kubectl"),
                           "--kubeconfig", str(config), "--context", "kind-atlas-pilot",
                           "-n", name, "port-forward", "--address", "127.0.0.1", "service/web", f"{port}:80"])
    for _ in range(30):
        try:
            url = f"http://127.0.0.1:{port}"
            with urllib.request.urlopen(url + "/api/health", timeout=2) as res:
                if res.status == 200 and subprocess.run(["launchctl", "list", job], capture_output=True).returncode == 0:
                    print(url)
                    return
        except OSError:
            pass
        time.sleep(0.5)
    raise SystemExit("Preview did not answer")


if __name__ == "__main__":
    main(*sys.argv[1:])
