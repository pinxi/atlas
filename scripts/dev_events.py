"""Reviewed T-47 run extracts and evidence for the disposable development graph."""
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile


def fields(row, allowed):
    if not isinstance(row, dict) or row.keys() - set(allowed.split()):
        raise ValueError("Unexpected evidence fields")


def token(value, pattern=r"[A-Za-z0-9_./:-]{1,180}"):
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise ValueError("Expected an evidence identifier")
    return value


def run_id(value):
    return token(value, r"RUN-[1-9][0-9]*")


def unique_runs(rows):
    """One snapshot per run. A delivery retry replays the same request."""
    requests, runs, notes = {}, {}, set()
    for row in rows:
        fields(row, "id requestId recorder client agent parentRunId continuesRunId sessionRef "
               "workedOn status startedAt endedAt requestedModel requestedEffort model effort "
               "result agentRevision commit checks observations evaluation")
        rid = run_id(row["id"])
        if any(v is not None and not isinstance(v, str) for k, v in row.items()
               if k not in ("workedOn", "checks", "evaluation", "observations")):
            raise ValueError("Expected scalar run metadata")
        if row.get("requestId") is not None:
            key = token(row["requestId"])
            if requests.setdefault(key, row) != row:
                raise ValueError("Conflicting request replay")
        if rid in runs:
            if runs[rid] != row:
                raise ValueError("Conflicting run snapshots")
            continue
        if (row.get("recorder") not in (None, "helper", "session")
                or row.get("client") not in ("codex", "claude", None, "")
                or row["status"] not in ("Running", "Finished", "Failed", "Stopped")):
            raise ValueError("Invalid run attribution or status")
        for key in ("parentRunId", "continuesRunId"):
            if row.get(key) and run_id(row[key]) == rid:
                raise ValueError("Self-referencing run")
        for key in ("agentRevision", "commit"):
            if row.get(key):
                token(row[key], r"[a-f0-9]{40}")
        if row.get("agent"):
            token(row["agent"], r"atlas_[a-z_]+")
        for key in ("requestedModel", "requestedEffort", "model", "effort", "startedAt", "endedAt"):
            if row.get(key):
                token(row[key])
        # The source run can include result and sessionRef. Neither enters the graph.
        if not isinstance(row.get("result", ""), str) or len(row.get("result", "").encode()) > 2000:
            raise ValueError("Invalid result")
        if row.get("sessionRef"):
            token(row["sessionRef"], r"[A-Za-z0-9_.-]{1,200}")
        for key in ("workedOn", "checks", "observations"):
            if not isinstance(row.get(key, []), list):
                raise ValueError("Expected a collection")
        pins = {}
        for pin in row["workedOn"]:
            fields(pin, "id version")
            k, v = token(pin["id"], r"(T|OBJ)-[1-9][0-9]*"), pin["version"]
            if type(v) is not int or v < 1 or pins.setdefault(k, v) != v:
                raise ValueError("Invalid or conflicting work revision")
        for check in row.get("checks", []):
            fields(check, "id outcome cause")
            token(check["id"])
            if "cause" in check and (token(check["cause"]) and check["outcome"] != "Failed"):
                raise ValueError("Only a failed check has a reviewed cause")
            if check["outcome"] not in ("Passed", "Failed", "Skipped", "Unknown"):
                raise ValueError("Unknown check outcome")
        for note in row.get("observations", []):
            fields(note, "id summary corrects principle")
            if token(note["id"]) in notes:
                raise ValueError("Duplicate observation ID")
            notes.add(note["id"])
            if "corrects" in note and token(note["corrects"]) == note["id"]:
                raise ValueError("Self-correction")
            if "principle" in note:
                # A reviewer names the product principle whose assumption changed.
                token(note["principle"], r"[A-Z][A-Za-z ]{2,60}")
            summary = note["summary"]
            if not isinstance(summary, str) or not summary.strip() or not summary.isprintable() or len(summary) > 240:
                raise ValueError("Use a short reviewed observation")
        if "evaluation" in row:
            ev = row["evaluation"]
            fields(ev, "case case_version case_sha256 pass verdict context scope_sha256 input_sha256 principle_revision")
            token(ev["case"])
            token(ev["case_sha256"], r"[0-9a-f]{64}")
            for key in ("scope_sha256", "input_sha256", "principle_revision"):
                if key in ev:
                    token(ev[key], r"[0-9a-f]{64}")
            if "context" in ev:
                token(ev["context"], "blind|helpful|irrelevant|misleading|prepared|recalled|rejected")
                if (ev["context"] == "blind") != (ev["pass"] == 1):
                    raise ValueError("Review context does not match pass")
            if (type(ev["case_version"]) is not int or ev["case_version"] < 1
                    or type(ev["pass"]) is not int or ev["pass"] not in (1, 2)
                    or ev["verdict"] not in ("unverified", "failed", "passed")):
                raise ValueError("Invalid evaluation")
        runs[rid] = row
    return runs


def evaluated_run(run, result):
    """Extract only scored facts directly from agent-evaluation/run.py output."""
    if result["status"] not in ("completed", "incomplete") or not result.get("attempted"):
        raise ValueError("An offline case is not a run")
    row = dict(run)
    agent = "atlas_" + result["role"]
    route, observed = result["requested"], result["observed"]
    actual = result["attempted"]["provider"]
    if observed["provider"] and observed["provider"] != actual:
        raise ValueError("Conflicting provider attribution")
    if row.get("client", actual) != actual or row.get("agent", agent) != agent:
        raise ValueError("Conflicting run attribution")
    row.update(agent=agent, client=actual, requestedModel=route["model"],
               requestedEffort=route["effort"], model=observed["model"], effort=observed["effort"],
               evaluation={key: result[key] for key in ("case", "case_version", "case_sha256", "pass", "verdict",
                           "context", "scope_sha256", "input_sha256", "principle_revision") if key in result})
    row["checks"] = [*row.get("checks", []), *(
        {"id": key, "outcome": {"matched": "Passed", "failed": "Failed", "unknown": "Unknown"}[value]}
        for key, value in result["scores"].items())]
    unique_runs([row])
    return row


def save_attempt(path, run):
    """Atomically append a reviewed evaluation attempt for single-user replay."""
    rows = json.loads(path.read_text()) if path.exists() else []
    if not run.get("requestId") or not run.get("evaluation"):
        raise ValueError("Expected an evaluation and request ID")
    if "result" in run or "sessionRef" in run:
        raise ValueError("Exclude summaries and session references from replay")
    runs = unique_runs([*rows, run])
    if len(runs) == len(rows):
        return
    if rows:
        first, previous = rows[0], rows[-1]
        if (run.get("continuesRunId") != previous["id"] or run["workedOn"] != first["workedOn"]
                or any(run.get(k) != first.get(k) for k in ("client", "agent", "agentRevision"))
                or any(run["evaluation"].get(k) != first["evaluation"].get(k)
                       for k in ("scope_sha256", "principle_revision"))
                or (len(rows) > 1 and any(run["evaluation"].get(k) != previous["evaluation"].get(k)
                                         for k in ("context", "input_sha256")))
                or any(run["evaluation"][key] != first["evaluation"][key]
                       for key in ("case", "case_sha256", "case_version"))
                or run["evaluation"]["pass"] != 2 or review_state(path)[1] != "pending"):
            raise ValueError("Inconsistent attempt or completed review")
    elif run["evaluation"]["pass"] != 1 or run["status"] != "Finished":
        raise ValueError("Save the completed blind review first")
    with NamedTemporaryFile("w", dir=path.parent, delete=False) as temporary:
        json.dump(list(runs.values()), temporary)
    try:
        Path(temporary.name).replace(path)
    finally:
        Path(temporary.name).unlink(missing_ok=True)


def review_state(path):
    """The run can fail while the second review remains pending."""
    rows = list(unique_runs(json.loads(path.read_text())).values())
    latest = rows[-1]
    verdict = latest["evaluation"]["verdict"]
    complete = len(rows) > 1 and latest["status"] == "Finished" and verdict != "unverified"
    return rows[0]["evaluation"]["verdict"], verdict if complete else "pending"
