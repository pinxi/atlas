"""A single explicitly requested, read-only preview check outside Argo sync."""
import json
from pathlib import Path
import signal
import subprocess
import time
import uuid

from atlas_preview import OWNER, output


# The API applies its own embedded schemas and seeds on first health read.
# Check the resulting stores in order without racing the API with a second writer.
VERIFY = """
export PGCONNECT_TIMEOUT=5 PGOPTIONS='-c default_transaction_read_only=on'
query() { psql -XAtw -v ON_ERROR_STOP=1 -U postgres -h "$1" -c "$2"; }
echo 'Checking migration targets'
test "$(query db "select to_regclass('atlas_decisions') is not null and to_regclass('atlas_work') is null")" = t
test "$(query build-db "select to_regclass('atlas_decisions') is null and to_regclass('atlas_work') is not null and to_regclass('atlas_runs') is not null")" = t
echo 'Schemas verified. Checking catalog seed'
test "$(query db 'select exists(select from atlas_decisions where sequence > 0)')" = t
echo 'Catalog seeded'
"""
SMOKE = """
echo 'Checking web proxy'
wget -T 10 -qO /tmp/health http://web/api/health
grep -q '"ready":true' /tmp/health
wget -T 10 -qO /tmp/work http://web/api/work
grep -q '"tasks":' /tmp/work
wget -T 10 -qO /tmp/explorer http://web/api/explorer
grep -q 'Commercial Banking' /tmp/explorer
echo 'Health, Tasks and Explorer passed'
"""


def manifest(name, job, web):
    labels = {OWNER: name}
    pod = {"restartPolicy": "Never", "automountServiceAccountToken": False,
           "initContainers": [{"name": "stores", "image": "postgres:16.6-bookworm",
                               "env": [{"name": "PGPASSWORD", "value": "localdemo"}],
                               "command": ["sh", "-ec", VERIFY]}],
           "containers": [{"name": "smoke", "image": web, "imagePullPolicy": "Never",
                           "command": ["sh", "-ec", SMOKE]}]}
    return {"apiVersion": "batch/v1", "kind": "Job",
            "metadata": {"name": job, "namespace": name, "labels": labels},
            "spec": {"backoffLimit": 0, "activeDeadlineSeconds": 90,
                     "ttlSecondsAfterFinished": 600,
                     "template": {"metadata": {"labels": labels}, "spec": pod}}}


def wait(k, job):
    deadline = time.monotonic() + 110
    while time.monotonic() < deadline:
        data = json.loads(output(*k, "get", "job", job, "-o", "json"))
        for condition in data.get("status", {}).get("conditions", []):
            if condition["status"] == "True" and condition["type"] in ("Complete", "Failed"):
                return condition["type"]
        time.sleep(1)
    return "Timeout"


def interrupt(sig, frame):
    raise SystemExit(128 + sig)


def check(name, app):
    source = app["spec"]["source"]
    images = source["kustomize"]["images"]
    web = next(image for image in images if image.startswith("atlas-web:"))
    job = "atlas-check-" + uuid.uuid4().hex[:12]
    k = ["kubectl", "--request-timeout=15s", "-n", name]
    path = Path.home() / ".atlas-dev/k8s/runs" / (job + ".log")
    path.parent.mkdir(exist_ok=True, parents=True)
    print(f"{job} log {path}", flush=True)
    outcome = "Runner failed"
    with path.open("x") as log:
        print(name, source["targetRevision"], *images, file=log, flush=True)
        signals = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
        old = {sig: signal.signal(sig, interrupt) for sig in signals}
        try:
            subprocess.run([*k, "create", "-f", "-"], input=json.dumps(manifest(name, job, web)),
                           text=True, check=True)
            outcome = wait(k, job)
        except SystemExit as exc:
            outcome = f"Cancelled (exit {exc.code})"
            raise
        finally:
            for sig in signals:
                signal.signal(sig, signal.SIG_IGN)
            try:
                for step in ("stores", "smoke"):
                    result = subprocess.run([*k, "logs", "job/"+job, "-c", step,
                                             "--pod-running-timeout=2s"], capture_output=True, text=True)
                    message = result.stdout.strip() or f"{step} produced no logs"
                    print(message)
                    print(message, file=log)
                print(outcome, file=log, flush=True)
                subprocess.run([*k, "delete", "jobs", "-l", f"{OWNER}={name}",
                                "--field-selector", f"metadata.name={job}", "--cascade=foreground",
                                "--wait", "--timeout=45s"], check=True)
            finally:
                for sig, handler in old.items():
                    signal.signal(sig, handler)
    if outcome != "Complete":
        raise SystemExit(f"{job} {outcome}. See {path}")
    print(job, outcome)
