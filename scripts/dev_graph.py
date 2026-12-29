"""Trace a repository path to Tasks and recorded checks in a disposable graph."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request
from urllib.parse import urlsplit

from atlas_status import ROOT, TASK_ID, git
from disposable_memgraph import disposable


def history(path, root=ROOT):
    if (not path or Path(path).is_absolute() or ".." in Path(path).parts
            or (Path(root) / path).is_dir()):
        raise ValueError("Supply one repository-relative file path")
    head = git(root, "rev-parse", "HEAD")
    # Keep commit subjects out of the graph. A mention is a lead, not proof of impact.
    raw = git(root, "--literal-pathspecs", "log", "-z", "--format=%H%x00%s", head, "--", path)
    parts = raw.rstrip("\0").split("\0")
    return head, {sha: sorted(set(TASK_ID.findall(subject)))
                  for sha, subject in zip(parts[::2], parts[1::2])}


def sources(path, changes, work, runs):
    """Allowlist links and scalar evidence. Never import notes, logs or prompts."""
    live = {t["id"]: t for t in work["tasks"]}
    versions = {(t["id"], t["version"]) for t in live.values()}
    versions.update((a["item"]["id"], a["item"]["version"]) for a in work.get("activity", []))
    nodes, links, gaps = {}, set(), set()

    def node(kind, name, **fields):
        key = f"{kind}:{name}"
        row = dict(id=key, name=name, **fields)
        if nodes.setdefault(key, row) != row:
            raise ValueError(f"Conflicting evidence for {key}")
        return key

    def edge(a, rel, b):
        links.add((a, rel, b))

    file = node("File", path)
    if not changes:
        gaps.add("No committed history for this path at HEAD")
    tasks = {k: node("Task", k, version=t["version"], status=t["status"], owner=t.get("owner", ""))
             for k, t in live.items()}
    for k, t in live.items():
        for parent in t["dependsOn"]:
            if parent in tasks:
                edge(tasks[k], "DEPENDS_ON", tasks[parent])
            else:
                gaps.add(f"{k}: unknown prerequisite {parent}")
    for sha, mentions in changes.items():
        commit = node("Commit", sha)
        edge(commit, "CHANGED", file)
        if not mentions:
            gaps.add(f"{sha}: no task mentioned in subject")
        for task in mentions:
            if task in tasks:
                edge(commit, "MENTIONS", tasks[task])
            else:
                gaps.add(f"{sha}: unknown task {task}")

    seen = {}
    for row in runs:
        rid = row["id"]
        if not re.fullmatch(r"RUN-[0-9]+", rid):
            raise ValueError("Invalid run ID")
        if (row.get("client") not in ("codex", "claude", None, "")
                or row["status"] not in ("Running", "Finished", "Failed", "Stopped")
                or not re.fullmatch(r"(?:atlas_[a-z_]+)?", row.get("agent") or "")):
            raise ValueError("Expected a client name, role ID and execution status")
        if seen.setdefault(rid, row) != row:
            raise ValueError(f"Conflicting copies of {rid}")
        if row.get("commit") and not re.fullmatch(r"[a-f0-9]{40}", row["commit"]):
            raise ValueError("Run commit must be a full Git SHA")
        if not row.get("commit"):
            gaps.add(f"{rid}: missing Git revision")
        if not row["workedOn"]:
            gaps.add(f"{rid}: no attributed work")
        run = node("Run", rid, client=row.get("client"), agent=row.get("agent"),
                   status=row["status"], commit=row.get("commit"))
        for pin in row["workedOn"]:
            k, v = pin["id"], pin["version"]
            if type(v) is not int or v < 1 or not re.fullmatch(r"(?:T|OBJ)-[0-9]+", k):
                raise ValueError("Invalid work revision")
            if not k.startswith("T-"):
                gaps.add(f"{rid}: no task attribution from {k}")
                continue
            if k not in tasks or (k, v) not in versions:
                gaps.add(f"{rid}: unverified task revision {k}@{v}")
                continue
            revision = node("Revision", f"{k}@{v}", version=v)
            edge(run, "WORKED_ON", revision)
            edge(revision, "REVISION_OF", tasks[k])
            if row.get("commit") in changes:
                edge(node("Commit", row["commit"]), "RUN_AT", run)
        for check in row.get("checks", []):
            if not re.fullmatch(r"[A-Za-z0-9_./:-]{1,180}", check["id"]):
                raise ValueError("Use a test identifier, not a command or log")
            if check["outcome"] not in ("Passed", "Failed", "Skipped", "Unknown"):
                raise ValueError("Unknown check outcome")
            result = node("Check", f"{rid}/{check['id']}", outcome=check["outcome"])
            edge(run, "CHECKED", result)
    return nodes, links, sorted(gaps)


def project(db, evidence):
    nodes, links, _ = evidence
    for kind in sorted({key.split(":")[0] for key in nodes}):
        rows = [v for k, v in nodes.items() if k.startswith(kind + ":")]
        db.query(f"UNWIND $rows AS row MERGE (n:Dev:{kind} {{id:row.id}}) SET n += row", {"rows": rows})
    # The only interpolated tokens are the fixed labels and types in sources().
    for rel in sorted({link[1] for link in links}):
        rows = [{"src": a, "dst": b} for a, r, b in sorted(links) if r == rel]
        db.query("UNWIND $rows AS row MATCH (a:Dev {id:row.src}), (b:Dev {id:row.dst}) "
                 f"MERGE (a)-[:{rel}]->(b)", {"rows": rows})


def query(db, path, evidence):
    # Traverse current prerequisites backwards. Keep historical runs on their own pins.
    anchors = db.query("""
        MATCH (:File {name:$path})<-[:CHANGED]-(c:Commit)-[:MENTIONS]->(t:Task)
        RETURN c.name AS sha, t.name AS task, 'subject' AS source ORDER BY sha, task LIMIT 501
        UNION
        MATCH (:File {name:$path})<-[:CHANGED]-(c:Commit)-[:RUN_AT]->(r:Run)
              -[:WORKED_ON]->(:Revision)-[:REVISION_OF]->(t:Task)
        RETURN c.name AS sha, t.name AS task, r.name AS source ORDER BY sha, task, source LIMIT 501
    """, {"path": path})
    seeds = sorted({row["task"] for row in anchors})
    paths = db.query("""
        MATCH (origin:Task) WHERE origin.name IN $seeds
        WITH origin MATCH p=(origin)<-[:DEPENDS_ON *BFS 1..12]-(t:Task)
        RETURN [n IN nodes(p) | n.name] AS chain ORDER BY chain LIMIT 201
    """, {"seeds": seeds})
    gaps = list(evidence[2])
    if len(anchors) >= 501:
        gaps.append("Commit evidence may be truncated; verify against Git")
    if len(paths) > 200 or any(len(p["chain"]) == 13 for p in paths):
        gaps.append("Dependency search reached its limit (12 hops or 200 paths)")
    paths = paths[:200]
    affected = sorted(set(seeds) | {p["chain"][-1] for p in paths})
    rows = db.query("""
        MATCH (t:Task) WHERE t.name IN $tasks
        OPTIONAL MATCH (r:Run)-[:WORKED_ON]->(v:Revision)-[:REVISION_OF]->(t)
        OPTIONAL MATCH (r)-[:CHECKED]->(c:Check)
        RETURN t.name AS task, t.version AS currentVersion, t.owner AS owner,
               t.status AS taskStatus, v.version AS inputVersion, r.name AS run,
               r.agent AS agent, r.client AS client, r.commit AS sha, r.status AS runStatus,
               c.name AS checkId, c.outcome AS outcome
        ORDER BY task, run, checkId LIMIT 501
    """, {"tasks": affected})
    if len(rows) > 500:
        gaps.append("Showing first 500 task/run/check rows")
    for row in rows[:500]:
        if not row["run"]:
            gaps.append(row["task"] + ": no verified run")
        elif not row["checkId"]:
            gaps.append(row["run"] + ": no recorded check")
        if row["run"] and row["inputVersion"] != row["currentVersion"]:
            gaps.append(row["run"] + ": historical task revision")
    if not anchors:
        gaps.append("No verified task links; impact unknown")
    return dict(anchors=sorted(anchors, key=lambda x: (x["task"], x["sha"], x["source"])),
                dependentPaths=[p["chain"] for p in paths], evidence=rows[:500],
                gaps=sorted(set(gaps)))


def trace(path, data):
    from memgraph_toolbox.api.memgraph import Memgraph
    from neo4j.exceptions import DriverError, Neo4jError
    with disposable() as (url, _):
        try:
            db = Memgraph(url=url, username="", password="", database="")
            try:
                project(db, data)
                return query(db, path, data)
            finally:
                db.close()
        except (DriverError, Neo4jError) as exc:
            raise RuntimeError("Development graph unavailable") from exc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("--runs", type=Path, help="Reviewed JSON array of run evidence")
    parser.add_argument("--work", type=Path, help="Offline /api/work JSON snapshot")
    args = parser.parse_args()
    try:
        head, changes = history(args.file)
        if args.work:
            work = json.loads(args.work.read_text())
        else:
            url = os.getenv("ATLAS_URL", "http://127.0.0.1:18081").rstrip("/")
            target = urlsplit(url)
            if (target.scheme not in ("http", "https") or target.username is not None
                    or target.hostname not in ("localhost", "127.0.0.1", "::1")
                    or target.query or target.fragment):
                raise ValueError("Use a local Atlas URL")
            with urllib.request.urlopen(url + "/api/work", timeout=8) as response:
                work = json.load(response)
        runs = json.loads(args.runs.read_text()) if args.runs else []
        data = sources(args.file, changes, work, runs)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as exc:
        parser.error(f"Check Git path, Tasks and reviewed evidence ({type(exc).__name__}); impact unknown")
    try:
        result = trace(args.file, data)
    except (ImportError, OSError, subprocess.SubprocessError, RuntimeError) as exc:
        print(json.dumps(dict(head=head, file=args.file, mentions=changes,
                              gaps=[f"Graph unavailable ({type(exc).__name__}). Check Tasks and Git directly."])))
        return 1
    nodes, links, gaps = data
    digest = hashlib.sha256(json.dumps([nodes, sorted(links), gaps], sort_keys=True).encode()).hexdigest()
    print(json.dumps(dict(head=head, file=args.file, projectionInput=digest, **result), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
