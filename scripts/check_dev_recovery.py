"""Exercise T-27 against an isolated Tasks API and a separate disposable Context Graph."""
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import runpy
import socket
import tempfile
from urllib.error import URLError
from urllib.request import urlopen
from urllib.parse import urlsplit
import uuid

from dev_events import save_attempt, review_state
from dev_graph import ROOT, history, sources, trace
from disposable_memgraph import cleanup_on_exit, docker


@contextmanager
def isolated_api(tmp):
    project = "atlas-recovery-" + uuid.uuid4().hex
    override = tmp / "port.yaml"
    override.write_text('services:\n  api:\n    ports: ["127.0.0.1::8000"]\n')
    args = ("compose", "-p", project, "-f", str(ROOT / "compose.yaml"), "-f", str(override))

    def api(path, request=None):
        address = docker(*args, "port", "api", "8000")
        host, port = address.split(":")
        if host != "127.0.0.1":
            raise RuntimeError("Expected a disposable loopback binding")
        return call(f"http://{host}:{int(port)}/api/{path}", request)

    def cleanup():
        docker(*args, "down", "--volumes", "--rmi", "local")
        remaining = docker("volume", "ls", "-q", "--filter", "label=com.docker.compose.project=" + project)
        if remaining:
            raise RuntimeError(f"Recovery {project} left volumes {remaining}")

    with cleanup_on_exit(cleanup):
        docker(*args, "up", "--build", "--wait", "-d", "api")
        for service, volume in (("api", None), ("graph", "architecture_graph"), ("db", "architecture_data")):
            info, = json.loads(docker("inspect", docker(*args, "ps", "-q", service)))
            if info["Config"]["Labels"]["com.docker.compose.project"] != project:
                raise RuntimeError("Unexpected project")
            if volume and project + "_" + volume not in [m.get("Name") for m in info["Mounts"]]:
                raise RuntimeError("Unexpected volume")
        yield args, api


def call(url, request=None):
    body = json.dumps(request).encode() if request else None
    with urlopen(url, data=body, timeout=5) as response:
        return json.load(response)


def verify(tmp):
    memory = runpy.run_path(str(ROOT / "scripts/check-agent-memory.py"))
    workfile = tmp / "runs.json"
    path = "scripts/check-agent-memory.py"
    _, changes = history(path)
    sha = next(iter(changes))
    case = ROOT / "scripts/agent-evaluation/desktop.md"
    case_hash = hashlib.sha256(case.read_bytes()).hexdigest()
    with isolated_api(tmp) as (args, api):
        before = api("decisions")
        task = dict(requestId="create", actor="atlas_walkthrough", kind="task", expected=0,
                    item=dict(title="Review desktop scope"))
        snapshot = api("work", task)
        key = next(a["item"]["id"] for a in snapshot["activity"] if a["requestId"] == "create")

        def attempt(n, status, verdict):
            row = dict(id=f"RUN-{n}", requestId=f"request-{n}", status=status, commit=sha,
                       agent="atlas_challenger", workedOn=[dict(id=key, version=1)],
                       evaluation={"case":case.name, "case_sha256":case_hash, "case_version":1,
                                   "pass":1 if n == 1 else 2, "verdict":verdict},
                       checks=[dict(id="scope", outcome="Passed" if verdict == "passed" else "Unknown")])
            if n > 1:
                row["continuesRunId"] = f"RUN-{n - 1}"
            save_attempt(workfile, row)

        def replay():
            for i, row in enumerate(json.loads(workfile.read_text()), 1):
                api("work", dict(actor="atlas_walkthrough", kind="task", expected=i,
                                 requestId=row["requestId"], item=dict(id=key, evidence=row["id"])))

        attempt(1, "Finished", "failed")
        replay()
        offline = "http://" + docker(*args, "port", "api", "8000") + "/api/work"
        docker(*args, "stop", "api")
        try:
            call(offline)
        except (URLError, ConnectionError):
            pass
        else:
            raise RuntimeError("Tasks still available")
        attempt(2, "Failed", "unverified")
        attempt(3, "Stopped", "unverified")
        if review_state(workfile) != ("failed", "pending"):
            raise RuntimeError("Lost original verdict or completed interrupted review")
        local = trace(path, sources(path, changes, snapshot, json.loads(workfile.read_text())))
        if len([r for r in local["evidence"] if r["task"] == key]) != 3:
            raise RuntimeError("Offline repair lost evidence")
        docker(*args, "up", "--wait", "-d", "api")
        replay()
        print("PASS Tasks outage, local graph repair and interrupted second review", flush=True)

        note = (ROOT / ".ai/lessons/T-23.md").read_text().strip()
        with memory["instance"]() as (graph, url, _, cid):
            graph.setup()
            graph.record_session_start("retry", user_id=memory["USER"], project_key="atlas")
            graph.memory_store(memory["USER"], session_id="retry").create(memory["NOTE"], note)
            docker("stop", cid)
            addr = urlsplit(url)
            try:
                with socket.create_connection((addr.hostname, addr.port), timeout=2) as conn:
                    conn.sendall(bytes.fromhex("6060b01700000004000000000000000000000000"))
                    if conn.recv(4):
                        raise RuntimeError("Memory still available")
            except OSError:
                pass
            if len(api("work")["activity"]) != 4:
                raise RuntimeError("Tasks unavailable or duplicate retry")
            attempt(4, "Finished", "passed")
            attempt(4, "Finished", "passed")
            replay()
            replay()  # Simulate lost acknowledgement after successful send.
        with memory["instance"]() as (graph, url, db, _):
            graph.setup()
            graph.record_session_start("repair", user_id=memory["USER"], project_key="atlas")
            store = graph.memory_store(memory["USER"], session_id="repair")
            for _ in range(2):
                if not db.query("MATCH (m:Memory) RETURN m LIMIT 1"):
                    store.create(memory["NOTE"], note)
            if db.query("MATCH (m:Memory) RETURN m.content AS text") != [{"text": note}]:
                raise RuntimeError("Duplicate or changed lesson")
        rows = json.loads(workfile.read_text())
        restored = api("work")
        if len(restored["activity"]) != 5 or review_state(workfile) != ("failed", "passed"):
            raise RuntimeError("Recovery failed")
        result = trace(path, sources(path, changes, restored, rows))
        if (len([r for r in result["evidence"] if r["task"] == key and r["sha"] == sha]) != 4
                or "RUN-1: historical task revision" not in result["gaps"]):
            raise RuntimeError("Missing attempt or stale source")
        after = api("decisions")
        if any(before[k] != after[k] for k in ("sequence", "current", "edges")):
            raise RuntimeError("Architecture catalog changed")
        print("PASS memory outage, replayed tasks, four attempts, original verdict, one lesson and unchanged catalog")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        verify(Path(tmp))
