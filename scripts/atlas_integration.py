"""Run destructive checks only in a new, disposable kind namespace."""
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import threading
import subprocess
import time
import urllib.request
import uuid

from atlas_persistence import STORES, command, desktop_web, ready, resource, workloads
from atlas_preview import build, load_images

LABEL = "atlas.local/integration"
ROOT = Path(__file__).resolve().parents[1]


def stores(image):
    for obj in workloads(image, dict.fromkeys(STORES, "localdemo")):
        if obj["kind"] == "PersistentVolumeClaim":
            continue
        if obj["kind"] == "Deployment":
            pod = obj["spec"]["template"]["spec"]
            for volume in pod.get("volumes", []):
                del volume["persistentVolumeClaim"]
                volume["emptyDir"] = {}
        yield obj


def create(k, items):
    command([*k, "create", "-f", "-"], json.dumps(dict(apiVersion="v1", kind="List", items=items)).encode())


@contextmanager
def exclusive(name):
    if not re.fullmatch(r"atlas-test-[0-9a-f]{32}", name):
        raise SystemExit("Expected the printed atlas-test namespace")
    with (Path.home() / ".atlas-dev/k8s" / (name + ".lock")).open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Test still active")
        yield


def cleanup(name):
    raw = command(["kubectl", "get", "namespace", name, "--ignore-not-found", "-o", "json"])
    if not raw:
        return
    if json.loads(raw)["metadata"]["labels"].get(LABEL) != name:
        raise SystemExit("Refusing unrelated namespace")
    if command(["kubectl", "-n", name, "get", "pvc", "-o", "name"]).strip():
        raise SystemExit("Refusing persistent storage")
    command(["kubectl", "delete", "namespace", "-l", LABEL+"="+name,
             "--field-selector", "metadata.name="+name, "--timeout=120s"])
    print("Removed", name, flush=True)


@contextmanager
def isolated():
    name = "atlas-test-" + uuid.uuid4().hex
    ns = resource("Namespace", name)
    ns["metadata"]["labels"] = {LABEL: name}
    with exclusive(name):
        print("Isolated tests", name, flush=True)
        command(["kubectl", "create", "-f", "-"], json.dumps(ns).encode())
        try:
            yield ["kubectl", "-n", name]
        finally:
            cleanup(name)


def drain(pipe):
    for _ in pipe:
        pass


@contextmanager
def forward(k):
    with subprocess.Popen([*k, "port-forward", "--address", "127.0.0.1", "service/web", ":80"],
                          text=True, stdout=subprocess.PIPE) as proc:
        try:
            port = re.fullmatch(r"Forwarding from 127\.0\.0\.1:(\d+) -> 80", proc.stdout.readline().strip())
            if not port:
                raise SystemExit("Missing isolated web forward")
            # kubectl writes a line per connection. Keep the pipe drained during browser suites.
            threading.Thread(target=drain, args=(proc.stdout,), daemon=True).start()
            url = "http://127.0.0.1:" + port[1]
            for _ in range(30):
                try:
                    with urllib.request.urlopen(url + "/api/health", timeout=3) as res:
                        if res.headers.get("X-Atlas-Run") != k[-1]:
                            raise SystemExit("Unexpected verification target")
                        if json.load(res)["ready"]:
                            break
                except OSError:
                    time.sleep(1)
            else:
                raise SystemExit("No isolated API")
            yield url
        finally:
            proc.terminate()


def run(case):
    if case not in ("orders", "storage", "blueprints", "e2e", "benchmark"):
        raise SystemExit("Unknown integration test")
    images = {}
    if case != "orders":
        images["runner"] = build("api", ROOT, target="runner")
    if case not in ("storage", "benchmark"):
        images.update(web=build("web", ROOT), api=build("api", ROOT))
    load_images(list(images.values()))
    with isolated() as k:
        items = list(stores(images.get("api")))
        create(k, items[:-2])
        ready(k, *STORES, "graph")
        if "runner" in images:
            runner = resource("Pod", "runner", spec=dict(automountServiceAccountToken=False, terminationGracePeriodSeconds=1,
                containers=[dict(name="runner", image=images["runner"], imagePullPolicy="Never",
                                 command=["sleep", "7200"])]))
            create(k, [runner])
            command([*k, "wait", "--for=condition=Ready", "pod/runner", "--timeout=90s"])

        def go(*args, api=False):
            env = ["ISOLATED_BLUEPRINT_TEST=1" if case == "blueprints" else "ISOLATED_RECORD_TEST=1"]
            if api:
                env.append("EXPLORER_API=http://api:8000")
            subprocess.run([*k, "exec", "runner", "--", "env", *env, "/tests", "-test.timeout=10m", *args], check=True)

        if case == "storage":
            return go()
        if case == "benchmark":
            go("-test.run=^$", "-test.bench=^BenchmarkDecision$", "-test.benchmem", "-test.count=3")
            return go("-test.run=^TestDecisionHTTPRegression$", "-test.bench=^BenchmarkExplorerHTTP$",
                      "-test.benchtime=80x", "-test.v")
        if case == "e2e":
            go("-test.run=^(TestDecision(Storage|HTTPRegression|ConcurrentRelease)|TestTelemetry(CollectorOutage|DecisionCommit))$")
        web = desktop_web(images["web"])
        nginx = web[-1]["spec"]["template"]["spec"]["containers"][0]
        nginx["args"][0] = ("sed -i '/listen 80;/a add_header X-Atlas-Run " + k[-1] +
                            " always;' /etc/nginx/conf.d/default.conf\n" + nginx["args"][0])
        create(k, items[-2:] + web)
        ready(k, "api", "web")
        with forward(k) as url:
            env = dict(os.environ, BASE_URL=url, ATLAS_RUN=k[-1])
            def browser(*args):
                subprocess.run(args, cwd=ROOT / "web", env=env, check=True)
            if case == "orders":
                return browser("node", "walkthrough.cjs", "orders")
            if case == "e2e":
                go("-test.skip=^(TestDecision(Storage|HTTPRegression)|TestProductionPromotionsHTTP)$", api=True)
                env["ISOLATED_RECORD_TEST"] = "1"
                browser("node", "tasks-check.cjs")
                browser("node", "overview-check.cjs")
                browser("node", "chat-check.cjs")
                browser("node", "--test", "okta.test.cjs")
                browser("npm", "test")
                return go("-test.run=^TestProductionPromotionsHTTP$", api=True)
            env["ISOLATED_BLUEPRINT_TEST"] = "1"
            browser("node", "unified-blueprint-check.cjs")
        command([*k, "rollout", "restart", "deployment/api"])
        ready(k, "api")
        with forward(k):
            go("-test.run=^TestPersistedGraph$", "-test.v")
