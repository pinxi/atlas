"""Exercise the real Alloy pipeline and Grafana proxies on a disposable Kubernetes namespace."""
from datetime import datetime, timezone
import json
import dev_runtime as runtime
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import dev_stack


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return str(s.getsockname()[1])


def eventually(read):
    for _ in range(30):
        try:
            if read():
                return
        except OSError:
            pass
        time.sleep(1)
    raise AssertionError(f"Timed out waiting for {read}")


def exercise(home):
    dev_stack.HOME = home
    telemetry = home / "telemetry"
    telemetry.mkdir()
    agent_file = telemetry / "agents.jsonl"
    runtime.NS = "atlas-obs-check-" + secrets.token_hex(6)
    cluster = [*runtime.K, "-n", runtime.NS]
    tunnels = {}

    def tunnel(name):
        if name in tunnels:
            tunnels[name].terminate()
            tunnels[name].wait()
        local = port()
        tunnels[name] = subprocess.Popen([*cluster, "port-forward", "--address", "127.0.0.1",
            "service/"+name, local+":"+str(runtime.SERVICES[name][3])], stdout=subprocess.DEVNULL)
        runtime.wait_port(int(local))
        return "http://127.0.0.1:" + local

    def events():
        return subprocess.check_output([*cluster, "exec", "deploy/collector", "--",
            "cat", "/telemetry/agents.jsonl"], text=True)

    def attrs(**items):
        return [{"key": k.replace("__", "."), "value": {"stringValue": v}} for k, v in items.items()]

    def send(signal, service, field, record, **extra):
        kind = "Spans" if signal == "traces" else signal.title()
        resource = dict(attributes=attrs(service__name=service, host__name="CANARY", **extra))
        group = {"resource": resource, "scope" + kind: [{field: [record]}]}
        body = json.dumps({"resource" + kind: [group]}).encode()
        with urlopen(Request(receiver + signal, body, {"Content-Type": "application/json"}), timeout=3) as response:
            return response.status == 200

    def query(path, *terms):
        with urlopen(proxy + path, timeout=4) as response:
            data = response.read().decode()
        assert "CANARY" not in data
        return all(term in data for term in terms)

    subprocess.run([*runtime.K, "create", "namespace", runtime.NS], check=True)
    try:
        for service in [*runtime.STORES, "collector"]:
            runtime.start(service)
        proxy = tunnel("grafana") + "/api/datasources/proxy/uid/"
        receiver = tunnel("collector") + "/v1/"
        now = str(time.time_ns())
        stamp = datetime.now(timezone.utc).isoformat()
        trace = secrets.token_hex(16)
        fields = dict(event__timestamp=stamp, prompt="CANARY", response="CANARY", credential="CANARY",
                      tool_arguments="CANARY", tool_output="CANARY")

        def agent(**values):
            return dict(timeUnixNano=now, body={"stringValue": "CANARY"}, attributes=attrs(**fields, **values))

        def request():
            return send("logs", "client", "logRecords", agent(session__id="c", event__name="api_request",
                        input_tokens="12"), atlas__role="atlas_test", atlas__work="T-1@1")

        eventually(request)
        send("logs", "client", "logRecords", agent(session__id="ignored", event__name="api_request"))
        send("logs", "client", "logRecords", agent(conversation__id="x", event__name="codex.sse_event",
             event__kind="response.completed", output_token_count="10"), atlas__role="atlas_test")
        send("logs", "atlas-api", "logRecords", dict(timeUnixNano=now, body={"stringValue": "HTTP request"},
             traceId=trace, attributes=attrs(status="200", secret="CANARY")))
        send("logs", "atlas-build", "logRecords", dict(timeUnixNano=now, body={"stringValue": "atlas.verify"},
             attributes=attrs(atlas__work="T-2@1", secret="CANARY")))
        preview = "atlas-preview-" + secrets.token_hex(6)
        api, web = secrets.token_hex(32), secrets.token_hex(32)
        send("logs", "atlas-preview-api", "logRecords", dict(timeUnixNano=now, body={"stringValue": "HTTP request"}),
             service__instance__id=preview, atlas__api_image=api, atlas__web_image=web)
        eventually(lambda: query("loki/loki/api/v1/query_range?" + urlencode(dict(
            query='{service_name="atlas-preview-api"} | service_instance_id="' + preview + '"')), api, web))
        send("traces", "atlas-api", "spans", dict(traceId=trace, spanId=secrets.token_hex(8),
             startTimeUnixNano=str(int(now)-1000000), endTimeUnixNano=now, name="GET /api/work",
             attributes=attrs(http__route="/api/work", raw="CANARY")))
        point = dict(timeUnixNano=now, asInt="123", attributes=attrs(http__route="/api/work", raw="CANARY"))
        send("metrics", "atlas-api", "metrics", dict(name="atlas.http.requests",
             sum=dict(aggregationTemporality=2, isMonotonic=True, dataPoints=[point])))
        eventually(lambda: query("prometheus/api/v1/query?query=atlas_http_requests_total", "/api/work", '"123"'))
        eventually(lambda: query("loki/loki/api/v1/query_range?" + urlencode(dict(query='{service_name=~"atlas-.+"}')),
                                 "HTTP request", trace, "atlas.verify", "api_request", "codex.sse_event"))
        eventually(lambda: query("tempo/api/traces/" + trace, "GET /api/work"))
        prior = events()
        assert "api_request" in prior and "codex.sse_event" in prior
        runtime.k("scale", "deploy/loki", "--replicas=0")
        runtime.k("rollout", "restart", "deploy/collector")
        runtime.k("rollout", "status", "deploy/collector", "--timeout=120s")
        receiver = tunnel("collector") + "/v1/"
        eventually(request)
        eventually(lambda: events().count("api_request") > prior.count("api_request"))
        agent_file.write_text(events())
        assert agent_file.read_text().startswith(prior)
        assert "CANARY" not in subprocess.check_output([*cluster, "exec", "deploy/collector",
            "--", "sh", "-c", "cat /telemetry/*.jsonl"], text=True)
        sessions = dev_stack.sessions()
        assert set(sessions) == {"claude/c", "codex/x"}
        assert sessions["claude/c"]["inputTokens"] == 12 and sessions["claude/c"]["work"] == {"T-1@1"}
        assert sessions["codex/x"]["costUsd"] is None and sessions["codex/x"]["outputTokens"] == 10
        print("Grafana queries, redaction, JSONL continuity, deduplication and offline collection passed.")
    finally:
        for proc in tunnels.values():
            proc.terminate()
            proc.wait()
        subprocess.run([*runtime.K, "delete", "namespace", runtime.NS], check=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(tmp))
