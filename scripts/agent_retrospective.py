"""Group repeat failures from reviewed runs and link each to one Development task.

Preview by default. --record KEY writes a single task. It never edits roles,
skills, routing, principles or lessons, and never starts work.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from atlas_status import CLOSED, ROOT, TASK_ID, git
from dev_events import unique_runs
from dev_graph import project, sources
from disposable_memgraph import disposable

SCOPE = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"


def verified_commits(runs, root=ROOT):
    """Subjects of the run commits that exist in Git. An unknown commit stays a gap."""
    found = {}
    for sha in {r["commit"] for r in runs.values() if r.get("commit")}:
        try:
            found[sha] = sorted(set(TASK_ID.findall(git(root, "log", "-1", "--format=%s", sha, "--"))))
        except subprocess.SubprocessError:
            pass
    return found


def rows(db):
    """Failed checks and flagged assumptions with their verified source links."""
    failed = db.query("""
        MATCH (r:Run)-[:CHECKED]->(c:Check {outcome:'Failed'})
        OPTIONAL MATCH (r)-[:EVALUATED]->(e:Evaluation)
        OPTIONAL MATCH (r)-[:WORKED_ON]->(v:Revision)
        OPTIONAL MATCH (g:Commit)-[:RUN_AT]->(r)
        RETURN r.name AS run, r.agent AS agent, r.client AS client, c.name AS checkId, c.cause AS cause,
               e.case AS evaluationCase, e.case_sha256 AS caseHash, e.context AS context,
               collect(DISTINCT v.name) AS tasks, collect(DISTINCT g.name) AS commits
        ORDER BY run, checkId
    """)
    noted = db.query("""
        MATCH (r:Run)-[:OBSERVED]->(o:Observation) WHERE o.principle IS NOT NULL
        OPTIONAL MATCH (later:Observation)-[:CORRECTS]->(o)
        OPTIONAL MATCH (r)-[:WORKED_ON]->(v:Revision)
        OPTIONAL MATCH (g:Commit)-[:RUN_AT]->(r)
        RETURN o.name AS observation, o.principle AS principle, r.name AS run,
               collect(DISTINCT later.name) AS correctedBy,
               collect(DISTINCT v.name) AS tasks, collect(DISTINCT g.name) AS commits
        ORDER BY observation
    """)
    return failed, noted


def invocation(run):
    """Identify the call itself, whatever ID, role or time format it was filed under.

    Without a start time a run cannot be told apart from a copy, so it returns None.
    """
    if not run.get("startedAt"):
        return None
    started = datetime.fromisoformat(run["startedAt"])
    if not started.tzinfo:
        started = started.replace(tzinfo=timezone.utc)
    return run.get("client"), started.timestamp(), run.get("evaluation", {}).get("input_sha256")


def clusters(failed, runs):
    """One cluster per client, case and reviewed cause. A run counts once."""
    groups = {}
    for row in failed:
        check = row["checkId"].split("/", 1)[1]
        # Without a reviewed cause, failures of the same check may be unrelated.
        cause = row["cause"] or "unreviewed:" + check
        subject = row["evaluationCase"] or check
        groups.setdefault((row["client"] or "unknown", subject, row["caseHash"], cause), []).append(row)
    result = []
    for (client, subject, case_hash, cause), found in sorted(groups.items(), key=lambda g: str(g[0])):
        evidence = {}
        for row in found:
            run = runs[row["run"]]
            item = evidence.setdefault(row["run"], dict(
                source=run.get("requestId") or row["run"], role=row["agent"], context=row["context"],
                tasks=sorted(row["tasks"]), commits=sorted(row["commits"]), checks=[]))
            item["checks"].append(row["checkId"].split("/", 1)[1])
        missing = sorted(f"{rid}: no verified {name[:-1]}" for rid, item in evidence.items()
                         for name in ("tasks", "commits") if not item[name])
        missing += [f"{rid}: no start time, so it may be a copy" for rid in sorted(evidence)
                    if not runs[rid].get("startedAt")]
        calls = {invocation(runs[rid]) for rid, i in evidence.items() if i["tasks"] and i["commits"]} - {None}
        # A copy that lost its input hash still matches the call it came from.
        traced = sum(call[2] is not None or not any(c[:2] == call[:2] and c[2] for c in calls) for call in calls)
        reviewed = not cause.startswith("unreviewed:")
        key = hashlib.sha256(json.dumps([client, subject, case_hash, cause]).encode()).hexdigest()[:12]
        result.append(dict(
            key=key, client=client, case=subject, cause=cause, runs=evidence, missingLinks=missing,
            finding=("repeat failure" if reviewed and traced > 1 else
                     "possible repeat, review the cause and links" if len(evidence) > 1 else
                     "single observation")))
    return result


def principle_text(name, scope):
    match = re.search(rf"(?m)^\d+\. \*\*{re.escape(name)}\.\*\* (.+)$", scope)
    if not match:
        raise ValueError(f"No current principle named {name}")
    return match[1]


def assumptions(noted, runs, scope):
    """A changed assumption goes to a human on its first occurrence."""
    result = []
    for row in noted:
        note = next(n for n in runs[row["run"]]["observations"] if n["id"] == row["observation"])
        result.append(dict(observation=row["observation"], change=note["summary"],
                           principle=row["principle"], currentWording=principle_text(row["principle"], scope),
                           source=runs[row["run"]].get("requestId") or row["run"],
                           tasks=sorted(row["tasks"]), commits=sorted(row["commits"]),
                           owner="Human product owner, with atlas_product preparing the review",
                           # A later note is context for the reviewer. It cannot close the review.
                           correctedBy=sorted(row["correctedBy"]),
                           recommendation="Human review. Keep the current rule until explicit approval."))
    return result


def linked_task(cluster, tasks):
    ref = "retro:" + cluster["key"]
    found = [t for t in tasks if ref in t.get("refs", [])]
    if len(found) > 1:
        raise ValueError(f"{ref} is on several tasks. Reconcile {', '.join(t['id'] for t in found)}")
    return found[0] if found else None


def regression(cluster):
    roles = ", ".join(sorted({i["role"] or "unknown" for i in cluster["runs"].values()}))
    checks = ", ".join(sorted({c for i in cluster["runs"].values() for c in i["checks"]}))
    return (f"Replay {cluster['case']} for {cluster['client']} ({roles}) with the same case hash. "
            f"Require {checks} to pass and {cluster['cause']} to be absent. "
            "Include a wrong answer that must still fail.")


def proposal(cluster, tasks, attach=None):
    """The one write that would link this cluster, or None when nothing is new."""
    if cluster["finding"] != "repeat failure":
        raise ValueError(f"{cluster['key']} is a {cluster['finding']}")
    ref = "retro:" + cluster["key"]
    task = linked_task(cluster, tasks)
    if attach and task and task["id"] != attach:
        raise ValueError(f"{ref} already belongs to {task['id']}")
    if attach and not task:
        task = next((t for t in tasks if t["id"] == attach), None)
        if not task or task["team"] != "Development":
            raise ValueError("Attach to an existing Development task")
    old = task.get("evidence", "") if task else ""
    new = {rid: i for rid, i in cluster["runs"].items() if i["source"] not in old.split()}
    if task and ref in task["refs"] and not new:
        return None
    if task and task["status"] in CLOSED:
        raise ValueError(f"{task['id']} is {task['status']}. Decide whether to reopen it")
    lines = "\n".join(f"{i['source']} {'/'.join(i['tasks'])} {' '.join(c[:12] for c in i['commits'])} "
                      f"{i['context'] or ''} failed {','.join(i['checks'])}" for i in new.values())
    evidence = f"Retrospective {ref}. {len(new)} source runs.\n{lines}"
    if task:
        item = dict(id=task["id"], refs=list(dict.fromkeys([*task["refs"], ref])),
                    evidence=(old + "\n" + evidence).strip())
        version = task["version"]
    else:
        item = dict(title=f"Address repeated {cluster['cause']} on {cluster['case']} in {cluster['client']}",
                    team="Development", status="Backlog", refs=[ref, "class:Evaluation"],
                    description="A reviewed retrospective found the same cause in separate runs. "
                                "Selecting this task does not approve a change to shared behavior.",
                    criteria=regression(cluster), evidence=evidence,
                    nextAction="Challenge the smallest correction and get user approval before changing shared behavior.")
        version = 0
    digest = hashlib.sha256(json.dumps([version, item], sort_keys=True).encode()).hexdigest()[:12]
    return dict(requestId=f"{ref}:{digest}", actor="atlas_orchestrator", kind="task", expected=version,
                summary="Linked retrospective evidence", item=item)


def analyze(runs, work, scope, commits):
    from memgraph_toolbox.api.memgraph import Memgraph
    evidence = sources(None, commits, work, list(runs.values()))
    with disposable() as (url, _):
        db = Memgraph(url=url, username="", password="", database="")
        try:
            project(db, evidence)
            failed, noted = rows(db)
        finally:
            db.close()
    # A run that never answered says nothing about the criterion.
    incomplete, unreviewed, unexplained = [], [], []
    for rid, row in runs.items():
        outcomes = {c["outcome"] for c in row.get("checks", [])}
        verdict = row.get("evaluation", {}).get("verdict", "unverified")
        if row["status"] != "Finished":
            incomplete.append(rid)
        elif verdict == "failed" and "Failed" not in outcomes:
            unexplained.append(rid)
        elif verdict == "unverified" and not outcomes & {"Passed", "Failed"}:
            unreviewed.append(rid)
    gaps = [g for g in evidence[2] if g.split(":")[0] in runs]
    gaps += [f"{rid}: commit not in Git" for rid, row in runs.items()
             if row.get("commit") and row["commit"] not in commits]
    return dict(runs=len(runs), clusters=clusters(failed, runs), humanReview=assumptions(noted, runs, scope),
                incompleteRuns=incomplete, unreviewedRuns=unreviewed, failedWithoutChecks=unexplained,
                missingLinks=sorted(gaps))


def request(url, body=None):
    data = json.dumps(body).encode() if body else None
    with urllib.request.urlopen(urllib.request.Request(
            url + "/api/work", data, {"Content-Type": "application/json"}), timeout=8) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", type=Path, help="Reviewed JSON array of run evidence")
    parser.add_argument("--work", type=Path, help="Offline /api/work snapshot (preview only)")
    parser.add_argument("--record", metavar="KEY", help="Save one repeat failure to Tasks")
    parser.add_argument("--task", metavar="T-N", help="With --record, attach to this Development task")
    args = parser.parse_args()
    if args.task and not args.record:
        parser.error("--task needs --record")
    if args.work and args.record:
        parser.error("Record against live Tasks, not a snapshot")
    try:
        url = os.getenv("ATLAS_URL", "http://127.0.0.1:18081").rstrip("/")
        target = urlsplit(url)
        if (target.scheme not in ("http", "https") or target.username is not None
                or target.hostname not in ("localhost", "127.0.0.1", "::1") or target.query or target.fragment):
            raise ValueError("Use a local Atlas URL")
        runs = unique_runs(json.loads(args.runs.read_text()))
        work = json.loads(args.work.read_text()) if args.work else request(url)
        report = analyze(runs, work, (ROOT / SCOPE).read_text(), verified_commits(runs))
        for cluster in report["clusters"]:
            task = linked_task(cluster, work["tasks"])
            cluster["task"] = task and task["id"]
            if cluster["finding"] == "repeat failure":
                cluster["regressionCase"] = regression(cluster)
        if args.record:
            cluster = next((c for c in report["clusters"] if c["key"] == args.record), None)
            if not cluster:
                raise ValueError(f"No cluster {args.record}")
            body = proposal(cluster, work["tasks"], args.task)
            if body:
                work = request(url, body)
                cluster["task"] = linked_task(cluster, work["tasks"])["id"]
            report["recorded"] = dict(task=cluster["task"], changed=bool(body))
    except urllib.error.HTTPError as exc:
        # 409 means Tasks moved. Rerun against the current version instead of forcing.
        parser.error(f"Tasks refused the write ({exc.code}). Rerun to reread it")
    except (OSError, subprocess.SubprocessError, ImportError, RuntimeError, ValueError, KeyError, TypeError) as exc:
        parser.error(f"{type(exc).__name__}: {exc}")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    sys.exit(main())
