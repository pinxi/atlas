"""Own the entire lifetime of one disposable Orders walkthrough."""
import json
import os
from pathlib import Path
import signal
import subprocess
import uuid


def verify(project, services, volumes):
    """Fail closed before giving the browser permission to submit the agreement."""
    network = project + "_default"
    for name in ("web", "api", "db", "graph"):
        service = services[name]
        if (service["project"] != project or service["service"] != name
                or list(service["networks"]) != [network]):
            raise RuntimeError(f"Unexpected {name} container or network")
    for name, key, path in [
        ("db", "architecture_data", "/var/lib/postgresql/data"),
        ("graph", "architecture_graph", "/var/lib/memgraph"),
    ]:
        expected = project + "_" + key
        # Memgraph also creates anonymous log and configuration volumes.
        mounts = [m for m in services[name]["mounts"]
                  if m["Destination"] == path or m["Destination"].startswith(path + "/")]
        if (len(mounts) != 1 or mounts[0].get("Type") != "volume"
                or mounts[0].get("Name") != expected or mounts[0]["Destination"] != path
                or volumes[expected]["com.docker.compose.project"] != project
                or volumes[expected]["com.docker.compose.volume"] != key):
            raise RuntimeError(f"Unexpected {name} volume")
    ip = services["web"]["networks"][network]["IPAddress"]
    if not ip:
        raise RuntimeError("Missing isolated web address")
    return ip


def output(*cmd):
    return subprocess.check_output(cmd, text=True).strip()


def interrupt(*_):
    raise KeyboardInterrupt


def main():
    os.chdir(Path(__file__).resolve().parents[1])
    project = "atlas-walk-" + uuid.uuid4().hex
    os.environ["PORT"] = "0"
    compose = ["docker", "compose", "-p", project, "-f", "compose.yaml"]
    print("Disposable project", project, flush=True)
    signal.signal(signal.SIGTERM, interrupt)
    signal.signal(signal.SIGHUP, interrupt)
    try:
        subprocess.run([*compose, "up", "-d", "--build", "--wait", "web"], check=True)
        services = {}
        for name in ("web", "api", "db", "graph"):
            cid = output(*compose, "ps", "-q", name)
            info, = json.loads(output("docker", "inspect", cid))
            labels = info["Config"]["Labels"]
            services[name] = {
                "project": labels["com.docker.compose.project"],
                "service": labels["com.docker.compose.service"],
                "networks": info["NetworkSettings"]["Networks"],
                "mounts": info["Mounts"],
            }
        volumes = {v["Name"]: v["Labels"] for v in json.loads(output(
            "docker", "volume", "inspect", project + "_architecture_data",
            project + "_architecture_graph"))}
        ip = verify(project, services, volumes)
        print("Verified isolated services and volumes", list(volumes), flush=True)
        subprocess.run([*compose, "run", "--rm", "-T", "--no-deps",
                        "-e", "ATLAS_ISOLATED_WEB=" + ip, "-e", "ATLAS_RUN=" + project,
                        "browser", "sh", "-ec",
                        "npm ci --no-fund --no-audit && node walkthrough.cjs orders"], check=True)
    finally:
        for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
            signal.signal(sig, signal.SIG_IGN)
        # The browser package volume belongs to the tools profile.
        subprocess.run([*compose, "--profile", "tools", "down", "--volumes",
                        "--remove-orphans", "--rmi", "local"], check=True)
        for kind in ("container", "network", "volume", "image"):
            args = ["docker", kind, "ls", "-q", "--filter",
                    "label=com.docker.compose.project=" + project]
            if kind == "container":
                args.append("--all")
            if output(*args):
                raise RuntimeError(f"Walkthrough {kind} cleanup incomplete for {project}")
        print("Verified teardown of containers, network, volumes and images for", project)


if __name__ == "__main__":
    main()
