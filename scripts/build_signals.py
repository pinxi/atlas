"""Best-effort OTLP summaries of the existing Build sources. Never export commands or results."""
import json
import os
import re
import secrets
import subprocess
import time
import urllib.request

from atlas_status import ROOT, git


def attributes(values):
    return [{"key": key, "value": {"stringValue": str(value)}} for key, value in values.items()]


def send(signal, entries):
    endpoint = int(os.environ.get("ATLAS_DEV_OTLP") or 4318)
    group = "Spans" if signal == "Traces" else signal
    data = {f"resource{group}": [{
        "resource": {"attributes": attributes({"service.name": "atlas-build"})},
        f"scope{group}": [entries]}]}
    req = urllib.request.Request(f"http://127.0.0.1:{endpoint}/v1/{signal.lower()}",
        json.dumps(data).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=1) as reply:
        if any(json.load(reply).get("partialSuccess", {}).values()):
            raise ValueError("partial export")


def context(commit, work="", run=""):
    tags = {}
    for key, value, pattern in [
        ("commit", commit, "[a-f0-9]{40}"), ("work", work, "T-[1-9][0-9]*@[1-9][0-9]*"),
        ("run", run, "RUN-[1-9][0-9]*"),
        ("session", os.getenv("CODEX_THREAD_ID") or os.getenv("CLAUDE_CODE_SESSION_ID"), "[a-fA-F0-9-]{32,36}")]:
        if value and re.fullmatch(pattern, value):
            tags["atlas." + key] = value
    return tags


def emit(name, seconds, tags, metrics):
    end = time.time_ns()
    trace, span = secrets.token_hex(16), secrets.token_hex(8)
    common = dict(traceId=trace, spanId=span, attributes=attributes(
        {**tags, "atlas.seconds": round(seconds, 3), "atlas.trace": trace}))
    send("Traces", {"spans": [dict(common, name=name, kind=1,
        startTimeUnixNano=str(end - int(seconds * 1e9)), endTimeUnixNano=str(end))]})
    send("Logs", {"logRecords": [dict(common, timeUnixNano=str(end), body={"stringValue": name})]})
    gauges = {}
    for metric, number, labels in metrics:
        if number is not None:
            gauges.setdefault("atlas.build." + metric, []).append(
                dict(timeUnixNano=str(end), asDouble=number, attributes=attributes(labels)))
    send("Metrics", {"metrics": [dict(name=k, gauge={"dataPoints": points}) for k, points in gauges.items()]})
    return trace


def verify(commit, results, status):
    seconds = sum(r["seconds"] for r in results)
    emit("atlas.verify", seconds, {**context(commit, os.getenv("ATLAS_WORK"), os.getenv("ATLAS_RUN")),
         "atlas.check": status}, [("verify.seconds", seconds, {"outcome": status}),
                                 ("verify.checks", len(results), {"outcome": status})])


def summary(rows, nodes, health):
    points = [("snapshot.timestamp", time.time(), {})]
    for client in ("codex", "claude"):
        sessions = [r for r in rows if r["client"] == client]
        points.append(("sessions", len(sessions), {"client": client}))
        for key in ("requests", "toolCalls", "toolFailures", "errors", "graphQueries",
                    "inputTokens", "outputTokens", "costUsd", "retries"):
            reported = [r[key] for r in sessions if r.get(key) is not None]
            tags = {"client": client, "signal": key}
            points.append(("reporting", len(reported), tags))
            points.append(("reported", sum(reported) if reported else None, tags))
    for name in ("Session", "Task", "Run", "Lesson", "Commit", "File"):
        points.append(("nodes", nodes.get(name), {"component": name}))
    for name, value in health.items():
        points.append(("healthy", value, {"component": name}))
    return points


def deployment_health():
    from dev_runtime import K, NS, SERVICES
    health = {}
    for namespace, names in (("atlas-desktop", ("api", "web", "db", "build-db", "graph")), (NS, SERVICES)):
        try:
            response = subprocess.check_output([*K, "-n", namespace, "get", "deployments", "-o", "json"],
                                               timeout=5, stderr=subprocess.DEVNULL)
            ready = {d["metadata"]["name"]: d.get("status", {}).get("readyReplicas", 0)
                     for d in json.loads(response)["items"]}
        except (OSError, subprocess.SubprocessError):
            continue  # Unreachable is unknown, not a failed deployment.
        for name in names:
            health[f"{namespace}/{name}"] = int(ready.get(name, 0) > 0)
    return health


def snapshot(nodes):
    import dev_stack
    start = time.monotonic()
    health = deployment_health()
    metrics = summary(dev_stack.sessions().values(), nodes, health)
    return emit("atlas.snapshot", time.monotonic()-start, context(git(ROOT, "rev-parse", "HEAD"),
                os.getenv("ATLAS_WORK"), os.getenv("ATLAS_RUN")), metrics)
