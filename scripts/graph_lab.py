"""Open Memgraph Lab against one existing, healthy Atlas graph."""
import argparse
from pathlib import Path
import shutil
import subprocess
import time
import urllib.request
import webbrowser


TARGETS = {
    "atlas": ("Atlas Graph", "atlas-desktop", 13001, "local.atlas.lab"),
    "build": ("Atlas Build Graph", "atlas-dev", 13002, "local.atlas.build-lab"),
}


def lab(target, stop=False):
    # Quick Connect resolves graph in the selected namespace. Only forward the UI.
    title, namespace, port, job = TARGETS[target]
    config = Path.home() / ".atlas-dev/k8s/kubeconfig"
    k = ["kubectl", "--kubeconfig", str(config), "--context", "kind-atlas-pilot", "-n", namespace]
    running = subprocess.run(["launchctl", "list", job], capture_output=True).returncode == 0
    if stop:
        if running:
            subprocess.check_call(["launchctl", "remove", job])
        subprocess.check_call([*k, "delete", "pod", "-l", "atlas.local/client=lab", "--ignore-not-found"])
        return
    if not subprocess.check_output([*k, "get", "endpointslices", "-l", "kubernetes.io/service-name=graph",
                                    "-o", "jsonpath={.items[*].endpoints[?(@.conditions.ready==true)].addresses}"]):
        raise SystemExit(f"{title} unavailable in {namespace}. No fallback.")
    if not subprocess.check_output([*k, "get", "pod", "-l", "atlas.local/client=lab", "-o", "name"]):
        subprocess.check_call([*k, "run", "atlas-lab", "--labels=atlas.local/client=lab",
                               "--image=memgraph/lab:3.14.3", "--env=QUICK_CONNECT_MG_HOST=graph",
                               '--override-type=strategic', '--overrides={"spec":{"automountServiceAccountToken":false,"containers":[{"name":"atlas-lab","readinessProbe":{"tcpSocket":{"port":3000},"periodSeconds":2}}]}}'])
    subprocess.check_call([*k, "wait", "--for=condition=Ready", "pod/atlas-lab", "--timeout=90s"])
    if not running:
        subprocess.check_call(["launchctl", "submit", "-l", job, "--", shutil.which("kubectl"),
                               *k[1:], "port-forward", "--address", "127.0.0.1", "pod/atlas-lab", f"{port}:3000"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=["atlas", "build", "stop"])
    parser.add_argument("--no-open", action="store_true", help="Print the URL only")
    args = parser.parse_args()
    if args.target == "stop":
        for target in TARGETS:
            lab(target, stop=True)
        print("Lab stopped. Both graphs are untouched.")
        return

    title, namespace, port, _ = TARGETS[args.target]
    lab(args.target)
    url = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            with urllib.request.urlopen(url, timeout=1):
                break
        except OSError:
            time.sleep(0.2)
    else:
        raise SystemExit(f"{title} Lab failed to start. Run just lab stop before retrying.")
    print(f"{title} → {url} · Choose Connect now and confirm graph:7687 in {namespace}")
    if not args.no_open:
        webbrowser.open(url)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        raise SystemExit("Lab unavailable. Check the selected stack and graph. "
                         "Run just lab stop before reconnecting a recreated graph.") from exc
