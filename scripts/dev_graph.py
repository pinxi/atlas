"""Trace a repository path to Tasks and recorded checks in the development graph."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.request
from urllib.parse import urlsplit

from atlas_status import ROOT, TASK_ID, git
from disposable_memgraph import disposable
from dev_events import unique_runs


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
    """Allowlist links and scalar evidence. Never import notes, logs or prompts.

    Without a path, changes holds the verified commits of the runs themselves.
    """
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

    file = node("File", path) if path else None
    if path and not changes:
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
        if file:
            edge(commit, "CHANGED", file)
        if not mentions:
            gaps.add(f"{sha}: no task mentioned in subject")
        for task in mentions:
            if task in tasks:
                edge(commit, "MENTIONS", tasks[task])
            else:
                gaps.add(f"{sha}: unknown task {task}")

    runs = unique_runs(runs)
    for rid, row in runs.items():
        if not row.get("commit"):
            gaps.add(f"{rid}: missing Git revision")
        if not row["workedOn"]:
            gaps.add(f"{rid}: no attributed work")
        run = node("Run", rid, **{key: row.get(key) or None for key in (
            "client", "agent", "recorder", "agentRevision", "commit", "status",
            "requestedModel", "requestedEffort", "model", "effort")})
        for key, rel in (("parentRunId", "DISPATCHED_BY"), ("continuesRunId", "CONTINUES")):
            previous = row.get(key)
            if previous in runs:
                edge(run, rel, "Run:" + previous)
            elif previous:
                gaps.add(f"{rid}: missing run {previous}")
        for pin in row["workedOn"]:
            k, v = pin["id"], pin["version"]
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
            result = node("Check", f"{rid}/{check['id']}", outcome=check["outcome"], cause=check.get("cause"))
            edge(run, "CHECKED", result)
        if "evaluation" in row:
            edge(run, "EVALUATED", node("Evaluation", rid, **row["evaluation"]))
        for note in row.get("observations", []):
            # Preserve only references to the reviewed source text.
            edge(run, "OBSERVED", node("Observation", note["id"], corrects=note.get("corrects"),
                                           principle=note.get("principle")))
    for activity in work.get("activity", []):
        rid = activity.get("runId")
        item = activity["item"]
        k, v = item["id"], item["version"]
        if rid in runs and k in tasks:
            revision = node("Revision", f"{k}@{v}", version=v)
            edge("Run:" + rid, "SAVED", revision)
            edge(revision, "REVISION_OF", tasks[k])
    for row in runs.values():
        for note in row.get("observations", []):
            if note.get("corrects"):
                target = "Observation:" + note["corrects"]
                if target in nodes:
                    edge("Observation:" + note["id"], "CORRECTS", target)
                else:
                    gaps.add(f"{note['id']}: missing original observation")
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


def query(db, path, evidence, observation=None):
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
        OPTIONAL MATCH (r)-[:EVALUATED]->(e:Evaluation)
        OPTIONAL MATCH (r)-[:SAVED]->(saved:Revision)-[:REVISION_OF]->(t)
        OPTIONAL MATCH (r)-[:OBSERVED]->(o:Observation)
        RETURN t.name AS task, t.version AS currentVersion, t.owner AS owner,
               t.status AS taskStatus, v.version AS inputVersion, r.name AS run,
               r.agent AS agent, r.client AS client, r.commit AS sha, r.status AS runStatus,
               r.agentRevision AS agentRevision, r.recorder AS recorder,
               r.requestedModel AS requestedModel, r.requestedEffort AS requestedEffort,
               r.model AS model, r.effort AS effort, e.case AS evaluationCase,
               e.case_version AS caseVersion, e.case_sha256 AS caseHash,
               e.pass AS reviewPass, e.context AS reviewContext, e.input_sha256 AS inputHash,
               e.scope_sha256 AS scopeHash, e.principle_revision AS principleRevision,
               e.verdict AS verdict, c.name AS checkId, c.outcome AS outcome,
               collect(distinct saved.version) AS savedVersions, collect(distinct o.name) AS observations
        ORDER BY task, run, checkId LIMIT 501
    """, {"tasks": affected})
    if len(rows) > 500:
        gaps.append("Showing first 500 task/run/check rows")
    for row in rows[:500]:
        row["observations"].sort()
        row["savedVersions"].sort()
        if not row["run"]:
            gaps.append(row["task"] + ": no verified run")
        elif not row["checkId"]:
            gaps.append(row["run"] + ": no recorded check")
        if row["run"] and row["inputVersion"] != row["currentVersion"]:
            gaps.append(row["run"] + ": historical task revision")
    if not anchors:
        gaps.append("No verified task links; impact unknown")
    history = []
    if observation:
        history = db.query("""
            MATCH (:File {name:$path})<-[:CHANGED]-(:Commit)-[:RUN_AT]->(:Run)
                  -[:OBSERVED]->(note:Observation {name:$id})
            WITH DISTINCT note
            MATCH p=(note)-[:CORRECTS *0..12]->(o:Observation)
            MATCH (r:Run)-[:OBSERVED]->(o)
            OPTIONAL MATCH (r)-[:WORKED_ON]->(v:Revision)
            OPTIONAL MATCH (r)-[:CHECKED]->(c:Check)
            RETURN length(p) AS depth, o.name AS observation, o.corrects AS corrects,
                   r.name AS run, r.commit AS sha, v.name AS taskRevision,
                   c.name AS checkId, c.outcome AS outcome
            ORDER BY depth, run, taskRevision, checkId LIMIT 201
        """, {"path": path, "id": observation})
        if not history or len(history) > 200 or history[-1]["corrects"]:
            gaps.append("Observation history absent, incomplete or cyclic")
    return dict(observationHistory=history[:200], anchors=sorted(anchors, key=lambda x: (x["task"], x["sha"], x["source"])),
                dependentPaths=[p["chain"] for p in paths], evidence=rows[:500],
                gaps=sorted(set(gaps)))


def trace(path, data, observation=None):
    from memgraph_toolbox.api.memgraph import Memgraph
    from neo4j.exceptions import DriverError, Neo4jError
    with disposable() as (url, _):
        try:
            db = Memgraph(url=url, username="", password="", database="")
            try:
                project(db, data)
                return query(db, path, data, observation)
            finally:
                db.close()
        except (DriverError, Neo4jError) as exc:
            raise RuntimeError("Development graph unavailable") from exc


def summary(db, result, head):
    """A short answer for an agent. Closed downstream work is counted, open work is listed."""
    direct = sorted({a["task"] for a in result["anchors"]})
    chains = {}
    for chain in result["dependentPaths"]:
        if chain[-1] not in direct and len(chain) < len(chains.get(chain[-1], chain + [""])):
            chains[chain[-1]] = chain
    tasks = {r["task"]: r for r in db.query(
        "MATCH (t:Task) WHERE t.name IN $names RETURN t.name AS task, t.title AS title, t.status AS status, "
        "t.owner AS owner, t.version AS version", {"names": direct + list(chains)})}
    closed = [t for t in chains if tasks[t]["status"] in ("Done", "Cancelled")]
    runs = {}
    for row in result["evidence"]:
        if row["run"] and row["task"] in direct:
            run = runs.setdefault(row["run"], dict(run=row["run"], task=f"{row['task']}@{row['inputVersion']}",
                                                   agent=row["agent"], client=row["client"], status=row["runStatus"],
                                                   verdict=row["verdict"], failedChecks=[]))
            if row["outcome"] == "Failed":
                run["failedChecks"].append(row["checkId"].partition("/")[2])
    notable = [r for r in runs.values() if r["failedChecks"] or r["verdict"] == "failed"]
    grouped = {}
    for gap in result["gaps"]:
        name, split, reason = gap.partition(": ")
        grouped.setdefault(reason if split else gap, []).append(name[:12] if split else "")
    return dict(
        head=head, directTasks=[tasks[t] for t in direct],
        commits=sorted({(a["sha"][:12], a["task"]) for a in result["anchors"] if a["source"] == "subject"}),
        openDependents=[dict(tasks[t], chain=chains[t]) for t in sorted(chains) if t not in closed],
        closedDependents=len(closed), runs=len(runs), failedRuns=notable[:20],
        gaps=[reason if names == [""] else f"{len(names)} × {reason}: {', '.join(names[:4])}"
              + (" …" if len(names) > 4 else "") for reason, names in sorted(grouped.items())])


def live(path, changes, data, full=False):
    """Read the persistent graph. Its commits cover every local branch."""
    import dev_stack

    def read(db):
        result = query(db, path, data)
        direct = sorted({a["task"] for a in result["anchors"]})
        away = sorted({a["sha"][:12] for a in result["anchors"] if a["sha"] not in changes})
        if away:
            result["gaps"].append("On another local branch, not in HEAD: " + ", ".join(away))
        return dict(result if full else summary(db, result, git(ROOT, "rev-parse", "--short=12", "HEAD")),
                    lessons=[r["path"] for r in dev_stack.recall(db, path)],
                    sessions=db.query("""
            MATCH (s:Session)-[:WORKED_ON]->(v:Revision)-[:REVISION_OF]->(t:Task) WHERE t.name IN $tasks
            RETURN s.name AS session, s.role AS role, v.name AS work, s.seconds AS seconds,
                   s.inputTokens AS inputTokens, s.outputTokens AS outputTokens, s.costUsd AS costUsd
            ORDER BY session, work LIMIT 50""", {"tasks": direct}))

    import time
    start = time.monotonic()
    result, gaps = dev_stack.use(read)
    if os.getenv("ATLAS_OBSERVE") == "1":
        import build_signals
        try:
            elapsed = time.monotonic() - start
            tags = build_signals.context(git(ROOT, "rev-parse", "HEAD"), os.getenv("ATLAS_WORK"), os.getenv("ATLAS_RUN"))
            build_signals.emit("atlas.graph", elapsed, tags, [("graph.seconds", elapsed, {})])
        except Exception as exc:
            gaps.append("Optional graph signals unavailable: " + type(exc).__name__)
    if not dev_stack.record("query", path=path):  # Count only queries that worked.
        gaps.append("This query is not attributed to a client session")
    return dict(result, gaps=gaps + result["gaps"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("--observation", help="Trace a reviewed observation back to its original checks")
    parser.add_argument("--runs", type=Path, help="Reviewed JSON array of run evidence")
    parser.add_argument("--work", type=Path, help="Offline /api/work JSON snapshot")
    parser.add_argument("--full", action="store_true", help="Show every row instead of a summary")
    parser.add_argument("--disposable", action="store_true", help="Build a throwaway graph instead of using the running one")
    args = parser.parse_args()
    # Replayed or synthetic evidence never enters the running graph.
    replay = args.disposable or args.work or args.runs or args.observation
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
            try:
                with urllib.request.urlopen(url + "/api/work", timeout=8) as response:
                    work = json.load(response)
            except OSError:
                if replay:
                    raise
                work = None  # The running graph still holds the last refresh.
        runs = json.loads(args.runs.read_text()) if args.runs else []
        data = sources(args.file, changes, work, runs) if work else ({}, set(), [])
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as exc:
        parser.error(f"Check Git path, Tasks and reviewed evidence ({type(exc).__name__}); impact unknown")
    try:
        result = trace(args.file, data, args.observation) if replay else live(args.file, changes, data, args.full)
    except Exception as exc:
        if not isinstance(exc, (ImportError, OSError, subprocess.SubprocessError, RuntimeError)) and (
                type(exc).__module__.split(".")[0] != "neo4j"):
            raise
        print(json.dumps(dict(head=head, file=args.file, mentions=changes,
                              gaps=[f"Graph unavailable ({type(exc).__name__}). Check Tasks and Git directly."])))
        return 1
    nodes, links, gaps = data
    digest = hashlib.sha256(json.dumps([nodes, sorted(links), gaps], sort_keys=True).encode()).hexdigest()
    print(json.dumps(dict(dict(head=head, file=args.file, projectionInput=digest) if replay or args.full
                          else dict(file=args.file), **result), indent=2 if replay or args.full else None))
    return 0


if __name__ == "__main__":
    sys.exit(main())
