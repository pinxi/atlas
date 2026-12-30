"""Open Memgraph Lab against one existing, healthy Atlas Compose graph."""
import argparse
import json
from pathlib import Path
import subprocess
import time
import urllib.request
import webbrowser


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=["atlas", "build", "stop"])
    parser.add_argument("--no-open", action="store_true", help="Print the URL only")
    args = parser.parse_args()
    root = Path(subprocess.check_output(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent
    label = f"atlas.lab={root}"
    if args.target == "stop":
        labs = docker("ps", "-q", "--filter", f"label={label}").split()
        if labs:
            docker("stop", *labs)
        print("Lab stopped. Both graphs are untouched.")
        return

    # Distinct browser origins keep Quick Connect and recent queries separate.
    build = args.target == "build"
    title, port = ("Atlas Build Graph", 13002) if build else ("Atlas Graph", 13001)
    directory = root / "dev" if build else root
    project = "atlas-dev" if build else root.name.lower()
    ids = docker("ps", "-q", "--filter", f"label=com.docker.compose.project={project}",
                 "--filter", "label=com.docker.compose.service=graph",
                 "--filter", f"label=com.docker.compose.project.working_dir={directory}",
                 "--filter", "health=healthy").split()
    if len(ids) != 1:
        raise SystemExit(f"{title} unavailable. Expected one healthy graph in {directory}. No fallback.")
    graph = json.loads(docker("inspect", ids[0]))[0]
    host = graph["Name"].lstrip("/")
    network = f"{project}_default"
    if network not in graph["NetworkSettings"]["Networks"]:
        raise SystemExit(f"{title} unavailable on {network}.")
    name = f"atlas-lab-{args.target}"
    existing = docker("ps", "-q", "--filter", f"label={label}", "--filter", f"name=^/{name}$",
                      "--filter", f"label=atlas.lab.graph={graph['Id']}")
    if not existing:
        docker("run", "-d", "--rm", "--name", name, "--label", label,
               "--label", f"atlas.lab.graph={graph['Id']}", "--network", network,
               "-p", f"127.0.0.1:{port}:3000", "-e", f"QUICK_CONNECT_MG_HOST={host}",
               "memgraph/lab:3.14.3")
    url = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            with urllib.request.urlopen(url, timeout=1):
                break
        except OSError:
            time.sleep(0.2)
    else:
        raise SystemExit(f"{title} Lab failed to start. Run just lab stop before retrying.")
    print(f"{title} → {url} · Choose Connect now and confirm {host}:7687")
    if not args.no_open:
        webbrowser.open(url)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        raise SystemExit("Lab unavailable. Check Docker and the selected graph. "
                         "Run just lab stop before reconnecting a recreated graph.") from exc
