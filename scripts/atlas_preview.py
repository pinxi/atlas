"""One Argo CD Application per worktree. Invoke through scripts/atlas-k8s preview."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import time
import uuid


CLUSTER = "atlas-pilot"
SERVER = "https://kubernetes.default.svc"
OWNER = "atlas.local/preview"


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def name_for(root):
    return "atlas-preview-" + hashlib.sha256(os.fsencode(root.resolve())).hexdigest()[:12]


def worktree_pin(root):
    root = root.resolve()
    common = ("rev-parse", "--path-format=absolute", "--git-common-dir")
    if (Path(output("git", "-C", root, *common)).resolve() != Path(output("git", *common)).resolve()
            or Path(output("git", "-C", root, "rev-parse", "--show-toplevel")).resolve() != root):
        raise SystemExit("Select an Atlas worktree root")
    return output("git", "-C", root, "rev-parse", "HEAD")


def build(component, root, target=None):
    context = root.resolve() / component
    if not (context / "Dockerfile").is_file():
        raise SystemExit(f"Expected {component}/Dockerfile under {root}")
    # Tag the build result, so uncommitted edits and base image changes are included.
    temp = f"atlas-{component}:build-{uuid.uuid4().hex}"
    output("docker", "build", "--provenance=false", "--quiet", "-t", temp, *(["--target", target] if target else []), context)
    try:
        image = output("docker", "image", "inspect", "--format", "{{.Id}}", temp)
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
            raise SystemExit(f"No Docker image ID for {component}")
        tag = f"atlas-{component}:{image[7:]}"
        output("docker", "tag", temp, tag)
        return tag
    finally:
        output("docker", "image", "rm", temp)


def load_images(images):
    subprocess.run(["kind", "load", "docker-image", "--name", CLUSTER, *images],
                   check=True)


def preview_env(name, images):
    # Only the API exports signals. Keep revision identity on traces and logs.
    env = [{"name": "ATLAS_PREVIEW", "value": name},
           {"name": "ATLAS_PREVIEW_PORT", "value": os.getenv("ATLAS_DEV_OTLP") or "4318"}]
    for image in images:
        component, tag = image.split(":")
        env.append({"name": component.replace("-", "_").upper() + "_IMAGE", "value": tag})
    return env


def objects(name, url, revision, images):
    env = preview_env(name, images)
    patch = {"apiVersion": "apps/v1", "kind": "Deployment", "metadata": {"name": "api"},
             "spec": {"template": {"spec": {"containers": [{"name": "api", "env": env}]}}}}
    target = {"server": SERVER, "namespace": name}
    metadata = {"name": name, "labels": {OWNER: name}}
    argo = dict(apiVersion="argoproj.io/v1alpha1", metadata=dict(metadata, namespace="argocd"))
    return [
        dict(apiVersion="v1", kind="Namespace", metadata=metadata),
        dict(argo, kind="AppProject", spec={
            "sourceRepos": [url],
            "destinations": [target],
            "namespaceResourceWhitelist": [{"group": "", "kind": "Service"},
                                           {"group": "apps", "kind": "Deployment"}],
        }),
        dict(argo, kind="Application", spec={
            "project": name, "destination": target,
            "source": {"repoURL": url, "targetRevision": revision, "path": ".",
                       "kustomize": {"images": images, "patches": [{"patch": json.dumps(patch)}]}},
            "syncPolicy": {"automated": {"prune": True, "selfHeal": True}},
        }),
    ]


def owned(kind, name):
    scope = [] if kind == "Namespace" else ["-n", "argocd"]
    raw = output("kubectl", *scope, "get", kind, name, "--ignore-not-found", "-o", "json")
    if not raw:
        return None
    obj = json.loads(raw)
    if obj["metadata"].get("labels", {}).get(OWNER) != name:
        raise SystemExit(f"Refusing unrelated {kind} {name}")
    if kind == "Application" and (obj["spec"]["project"] != name or
                                  obj["spec"]["destination"] != dict(server=SERVER, namespace=name)):
        raise SystemExit(f"Unexpected Application destination or project for {name}")
    return obj


def ready(name, state, revision, images, *, deploying=False):
    sync = state.get("sync", {})
    if (sync.get("revision") != revision or sync.get("status") != "Synced"
            or state.get("health", {}).get("status") != "Healthy"):
        return False
    # Argo may still report a prior Healthy result when only image overrides changed.
    pods = json.loads(output("kubectl", "-n", name, "get", "pods",
                             "-l", "app in (web,api)", "-o", "json"))["items"]
    running = [pod["spec"]["containers"][0] for pod in pods
               if not pod["metadata"].get("deletionTimestamp")
               and any(c.get("ready") for c in pod["status"].get("containerStatuses", []))]
    if sorted(c["image"] for c in running) != sorted(images):
        return False
    if deploying:
        # A port-only change or a new UI can leave the previous API briefly ready.
        api = next(c for c in running if c["image"].startswith("atlas-api:"))
        return all(entry in api.get("env", []) for entry in preview_env(name, images))
    return True


def proxy_ready(name):
    # Endpoint updates can lag pod readiness during API replacement.
    result = subprocess.run(["kubectl", "-n", name, "exec", "deployment/web", "--",
                             "wget", "-T", "5", "-qO-", "http://127.0.0.1/api/health"],
                            text=True, capture_output=True)
    if result.returncode:
        return False
    try:
        return json.loads(result.stdout).get("ready") is True
    except (ValueError, AttributeError):
        return False


def up(args, name):
    url, revision = os.environ["ATLAS_GIT_URL"], os.environ["ATLAS_GIT_REV"]
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise SystemExit("Expected an immutable preview Git revision")
    for kind in ("Namespace", "AppProject", "Application"):
        owned(kind, name)
    images = [build("web", args.ui or args.worktree), build("api", args.api or args.worktree)]
    load_images(images)
    deploy(name, url, revision, images)


def deploy(name, url, revision, images):
    for obj in objects(name, url, revision, images):
        subprocess.run(["kubectl", "apply", "-f", "-"], text=True, input=json.dumps(obj), check=True)
    for _ in range(120):
        if ready(name, owned("Application", name).get("status", {}), revision, images, deploying=True) and proxy_ready(name):
            return
        time.sleep(2)
    raise SystemExit(f"Preview did not become healthy. Inspect kubectl -n argocd describe application {name}")


def status(name, app):
    state = app.get("status", {})
    sync = state.get("sync", {})
    print(name, sync.get("status"), state.get("health", {}).get("status"), sync.get("revision"))
    print(f"Loopback via preview open → web.{name}:80 → api.{name}:8000")
    print(f"Disposable stores: db.{name}:5432, build-db.{name}:5432, graph.{name}:7687")
    subprocess.run(["kubectl", "-n", name, "get", "pods", "-o",
                    "custom-columns=POD:.metadata.name,READY:.status.containerStatuses[*].ready,"
                    "IMAGE:.spec.containers[*].image,ID:.status.containerStatuses[*].imageID"], check=True)


def operate(args, name):
    from atlas_preview_cleanup import cleanup, validate
    from atlas_preview_job import check

    if args.command == "down":
        cleanup(name)
        return
    if args.command == "up":
        up(args, name)
        status(name, owned("Application", name))
        return
    validate(name)
    app = owned("Application", name)
    source = app["spec"]["source"]
    images = source["kustomize"]["images"]
    revision = source["targetRevision"]
    if not ready(name, app.get("status", {}), revision, images):
        raise SystemExit("Wait for the selected preview to be synced and healthy")
    if args.command == "reset":
        # Recreate from the same pins, preserving mixed builds and the other previews.
        cleanup(name)
        deploy(name, source["repoURL"], revision, images)
        validate(name)
        app = owned("Application", name)
    check(name, app)


def smoke(args):
    from atlas_preview_cleanup import cleanup
    from atlas_preview_job import interrupt
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, interrupt)
    identity = Path.home() / ".atlas-dev/k8s" / ("smoke-" + uuid.uuid4().hex)
    name = name_for(identity)
    if any(owned(kind, name) for kind in ("Namespace", "Application", "AppProject")):
        raise SystemExit("Temporary preview name already occupied")
    print("Temporary verification", name, "recovery path", identity, flush=True)
    try:
        up(args, name)
        args.command = "check"
        operate(args, name)
    finally:
        cleanup(name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("up", "smoke", "status", "open", "check", "reset", "down"):
        sub = commands.add_parser(command)
        sub.add_argument("--worktree", type=Path, default=Path.cwd())
        if command in ("up", "smoke"):
            sub.add_argument("--ui", type=Path)
            sub.add_argument("--api", type=Path)
        if command == "open":
            sub.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    if (os.environ.get("ATLAS_CLUSTER") != CLUSTER or not os.environ.get("KUBECONFIG")
            or output("kubectl", "config", "current-context") != f"kind-{CLUSTER}"):
        parser.error("Run through scripts/atlas-k8s preview on the isolated pilot")
    if args.command in ("up", "smoke"):
        for root in dict.fromkeys([args.worktree, args.api, args.ui]):
            if root:
                print(root.resolve(), worktree_pin(root), flush=True)
    if args.command == "smoke":
        return smoke(args)
    name = name_for(args.worktree)
    if args.command in ("up", "check", "reset", "down"):
        with Path(os.environ["KUBECONFIG"]).with_name(name + ".lock").open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                parser.error(f"Another operation is running for {name}")
            operate(args, name)
        return
    app = owned("Application", name)
    if not app or not owned("Namespace", name):
        parser.error(f"No preview for {args.worktree}")
    if args.command == "open":
        if not 0 <= args.port <= 65535:
            parser.error("Choose a local port from 0 through 65535")
        os.execlp("kubectl", "kubectl", "-n", name, "port-forward", "--address", "127.0.0.1",
                  "service/web", f"{args.port or ''}:80")
    else:
        status(name, app)


if __name__ == "__main__":
    main()
