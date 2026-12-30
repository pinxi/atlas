"""Guard one disposable preview while the launcher holds its worktree lock."""

import json
import re
import subprocess

from atlas_preview import OWNER, SERVER, output, owned


COMPONENTS = {"db", "build-db", "graph", "api", "web"}


def inventory(name):
    # "kubectl get all" omits PVCs, secrets and custom resources. Fail closed
    # when discovery or any list operation fails. Never print resource bodies.
    kinds = output("kubectl", "api-resources", "--namespaced", "--verbs=list", "-o", "name").split()
    if "persistentvolumeclaims" not in kinds:
        raise SystemExit("Incomplete resource discovery, refusing preview operation")
    return json.loads(output("kubectl", "-n", name, "get", ",".join(kinds), "-o", "json"))["items"]


def check_resources(name, items):
    ids = {(o["kind"], o["metadata"]["name"]): o["metadata"]["uid"] for o in items}
    for item in items:
        kind, meta = item["kind"], item["metadata"]
        key, labels = meta["name"], meta.get("labels", {})
        if kind == "Event" or (kind, key) in {("ConfigMap", "kube-root-ca.crt"), ("ServiceAccount", "default")}:
            continue
        spec = item.get("spec", {})
        pod = spec if kind == "Pod" else spec.get("template", {}).get("spec", {})
        if any(not {"emptyDir", "projected"}.intersection(volume) for volume in pod.get("volumes", [])):
            raise SystemExit(f"Refusing unexpected storage on {kind} {key} in {name}")
        if kind in {"Service", "Deployment"} and key in COMPONENTS:
            tracking = meta.get("annotations", {}).get("argocd.argoproj.io/tracking-id")
            group = "apps" if kind == "Deployment" else ""
            if tracking == f"{name}:{group}/{kind}:{name}/{key}":
                continue
            if not tracking and labels.get("app.kubernetes.io/instance") == name:
                continue
        if kind == "Endpoints" and ("Service", key) in ids:
            continue
        if kind == "Job" and re.fullmatch("atlas-check-[0-9a-f]{12}", key) and labels.get(OWNER) == name:
            status = item.get("status", {})
            if status.get("active") or not any(
                c["type"] in {"Complete", "Failed"} and c["status"] == "True"
                for c in status.get("conditions", [])
            ):
                raise SystemExit(f"Refusing preview operation during unfinished Job {key}")
            continue
        # Only accept generated children when their controller is present in
        # this same inventory. A matching name or label alone is insufficient.
        parent = next((r for r in meta.get("ownerReferences", []) if r.get("controller")), None)
        if parent and ids.get((parent["kind"], parent["name"])) == parent["uid"]:
            if (kind, parent["kind"]) in {("EndpointSlice", "Service"), ("ReplicaSet", "Deployment"),
                                           ("Pod", "ReplicaSet")}:
                continue
            if (kind, parent["kind"]) == ("Pod", "Job") and labels.get(OWNER) == name:
                if item["status"]["phase"] in {"Succeeded", "Failed"}:
                    continue
        raise SystemExit(f"Refusing unexpected {kind} {key} in {name}")


def inspect_preview(name):
    if not re.fullmatch("atlas-preview-[0-9a-f]{12}", name):
        raise SystemExit(f"Invalid preview name {name}")
    namespace = owned("Namespace", name)
    project = owned("AppProject", name)
    app = owned("Application", name)
    if project and project["spec"]["destinations"] != [{"namespace": name, "server": SERVER}]:
        raise SystemExit(f"Unexpected AppProject destinations for {name}")
    for other in json.loads(output("kubectl", "-n", "argocd", "get", "applications", "-o", "json"))["items"]:
        spec = other["spec"]
        if other["metadata"]["name"] != name and (
            spec.get("project") == name or spec["destination"].get("namespace") == name
        ):
            raise SystemExit(f"Another application uses {name}")
    if namespace:
        check_resources(name, inventory(name))
    return namespace, project, app


def validate(name):
    if not all(obj and not obj["metadata"].get("deletionTimestamp") for obj in inspect_preview(name)):
        raise SystemExit(f"Incomplete preview {name}")


def cleanup(name):
    namespace, project, app = inspect_preview(name)
    if app:
        # Stop reconciliation first. Recheck for late arrivals before deleting
        # the namespace. On interruption an absent Application is safe to retry.
        subprocess.run(["kubectl", "-n", "argocd", "delete", "application", name,
                        "--wait", "--timeout=120s"], check=True)
        namespace, project, app = inspect_preview(name)
        if app:
            raise SystemExit(f"Application {name} still present")
    if namespace:
        subprocess.run(["kubectl", "delete", "namespace", name, "--wait", "--timeout=120s"], check=True)
    if project:
        subprocess.run(["kubectl", "-n", "argocd", "delete", "appproject", name,
                        "--wait", "--timeout=120s"], check=True)
