"""Read-only Atlas Tasks and local Git evidence for planning. Python 3.11+."""

import argparse
from datetime import datetime, timezone
import itertools
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.request
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
TASK_ID = re.compile(r"\bT-[0-9]+\b")
CLASSES = ("Product", "Architecture", "Engineering", "Defect", "Agent",
           "Skill", "Orchestration", "Evaluation", "Memory")
CLOSED = {"Done", "Cancelled"}


def git(root, *args):
    return subprocess.check_output(
        ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", *args],
        cwd=root, stderr=subprocess.PIPE, timeout=15
    ).decode(errors="replace").rstrip("\n")


def inspect_tree(root, record, main):
    path = Path(record["worktree"])
    tip = record["HEAD"]
    tree = dict(path=str(path), branch=record.get("branch", "").removeprefix("refs/heads/") or None,
                tip=tip, locked="locked" in record, dirty=None, available=False,
                session=None, commits={}, overlaps={}, mainOverlap=None)
    try:
        if "prunable" in record or not path.is_dir():
            return tree, None
        if Path(git(path, "rev-parse", "--show-toplevel")).resolve() != path.resolve():
            return tree, None
        base = git(root, "merge-base", main, tip)
        behind, ahead = git(root, "rev-list", "--left-right", "--count",
                            f"{main}...{tip}").split()
        # Use NUL separators for paths. Count both sides of renames for conflicts.
        def names(*args):
            return set(git(path, *args).split("\0")) - {""}

        def diff(start, *end):
            return names("diff", "--no-ext-diff", "--no-renames", "--name-only", "-z",
                         start, *end, "--")

        dirty = names("ls-files", "--others", "--exclude-standard", "-z")
        dirty |= diff(tip) | diff("--cached", tip)
        files = diff(base, tip) | dirty
        for line in git(root, "log", "--format=%H %s", f"{main}..{tip}").splitlines():
            sha, _, subject = line.partition(" ")
            if ids := TASK_ID.findall(subject):
                tree["commits"][sha] = sorted(set(ids))
        if git(path, "rev-parse", "HEAD") != tip:
            return tree, None
        tree.update(available=True, base=base, behind=int(behind), ahead=int(ahead),
                    dirty=len(dirty), paths=sorted(files), mainOverlap=sorted(files & diff(base, main)))
        return tree, files
    except (OSError, subprocess.SubprocessError, ValueError):
        return tree, None


def repository(root):
    main = git(root, "rev-parse", "--verify", "refs/heads/main")
    records = git(root, "worktree", "list", "--porcelain", "-z")
    entries = []
    for block in records.split("\0\0"):
        fields = dict(line.partition(" ")[::2] for line in block.split("\0") if line)
        if "HEAD" in fields:
            entries.append(inspect_tree(root, fields, main))
    for (a, left), (b, right) in itertools.combinations(entries, 2):
        if left is not None and right is not None and left & right:
            a["overlaps"][b["path"]] = b["overlaps"][a["path"]] = sorted(left & right)
    if git(root, "rev-parse", "refs/heads/main") != main:
        raise ValueError("main moved during inspection")
    return dict(main=main, worktrees=[t for t, _ in entries])


def reconcile(data, repo, root):
    tasks = {t["id"]: t for t in data["tasks"]}
    objectives = data["objectives"]
    eligible = {o["id"] for o in objectives if not o.get("blocker")
                and o["status"] in ("Backlog", "Ready", "In progress")}
    pins = {key: {} for key in tasks}
    for obj in objectives:
        for link in obj["links"]:
            pins[link["taskId"]][obj["id"]] = link["version"]
    items = []
    for key, task in tasks.items():
        wait = [dep for dep in task.get("dependsOn", [])
                if tasks.get(dep, {}).get("status") != "Done"]
        status = task["status"]
        # Dependencies govern completion. A possible start still needs selection.
        state = status
        if status in ("Backlog", "Ready"):
            state = "Waiting" if wait else "Candidate"
            if pins[key] and eligible.isdisjoint(pins[key]):
                state = "Review objective"
        if task.get("blocker") and status not in CLOSED:
            state = "Blocked"
        links = []
        refs = task.get("refs", [])
        branches = [r[7:] for r in refs if r.startswith("branch:")]
        for tree in repo.get("worktrees", []):
            commits = [sha for sha, ids in tree["commits"].items() if key in ids]
            explicit = tree["branch"] in branches
            if commits or explicit:
                links.append(dict(path=tree["path"], explicit=explicit, subjectMatches=commits))
        integrated = {}
        if repo.get("main"):
            for ref in refs:
                if not re.fullmatch("[a-f0-9]{7,40}", ref):
                    continue
                try:
                    commit = git(root, "rev-parse", "--verify", ref + "^{commit}")
                    integrated[ref] = git(root, "merge-base", repo["main"], commit) == commit
                except (OSError, subprocess.SubprocessError):
                    integrated[ref] = None
        items.append(dict(summary(task), assessment=state, dependsOn=task.get("dependsOn", []),
                          waitingOn=wait, pins=pins[key], branches=branches,
                          classes=[name for name in CLASSES if "class:" + name in refs],
                          worktrees=links, referencedOnMain=integrated))
    return dict(objectives=[summary(o) for o in objectives], tasks=items)


def summary(item):
    return {k: item.get(k, "") for k in ("id", "version", "title", "status", "owner",
                                         "priority", "blocker", "nextAction")}


def snapshot(url, root=ROOT):
    report = dict(observedAt=datetime.now(timezone.utc).isoformat(timespec="seconds"),
                  instance=None, warnings=[], main=None, worktrees=[], tasks=None, objectives=None)
    try:
        report.update(repository(root))
        if any(not t["available"] for t in report["worktrees"]):
            report["warnings"].append("Partial Git evidence. Some worktrees could not be checked.")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError):
        report["warnings"].append("Git unavailable or changed during inspection. Retry before planning.")
    try:
        parsed = urlsplit(url)
        if (parsed.scheme not in ("http", "https") or not parsed.hostname
                or parsed.username is not None or parsed.query or parsed.fragment):
            raise ValueError("Expected an Atlas base URL without credentials")
        report["instance"] = url.rstrip("/")
        with urllib.request.urlopen(report["instance"] + "/api/work", timeout=5) as response:
            data = json.load(response)
        report.update(reconcile(data, report, root))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        report["warnings"].append("Atlas Tasks unavailable or incomplete. Work and readiness unknown.")
    return report


def display(report):
    print("Observed", report["observedAt"], report["instance"] or "unknown instance", "| local main", (report["main"] or "unknown")[:10])
    for warning in report["warnings"]:
        print("WARNING", warning)
    print("Worktrees · session activity unknown · overlap compares paths only")
    for t in report["worktrees"]:
        print(" ", t["branch"] or t["path"], t["tip"][:10], "locked" if t["locked"] else "",
              f'{t["ahead"]} ahead, {t["behind"]} behind, {t["dirty"]} dirty paths'
              if t["available"] else "unavailable")
        if t["mainOverlap"]:
            print("    overlap with main", ", ".join(t["mainOverlap"]))
        for path, files in t["overlaps"].items():
            print("    overlap with", path, ", ".join(files))
    if report["tasks"] is None:
        return
    for o in report["objectives"]:
        if o["status"] not in CLOSED:
            print(o["id"], o["status"], o["title"], o["blocker"] or o["nextAction"])
    print("Tasks · candidates require review and selection · commit subjects are hints")
    order = ("In progress", "Verification", "Blocked", "Review objective", "Candidate", "Waiting")
    rank = {state: i for i, state in enumerate(order)}
    for t in sorted(report["tasks"], key=lambda item: rank.get(item["assessment"], len(order))):
        if t["status"] in CLOSED and not t["worktrees"]:
            continue
        ids = [k + (f"@v{v}" if v != t["version"] else "") for k, v in t["pins"].items()]
        label = t["assessment"]
        if label != t["status"]:
            label += f' ({t["status"]})'
        print(" ", t["id"], label, t["priority"], t["title"], t["owner"] or "unassigned",
              ", ".join(ids) or "unlinked")
        if t["classes"]:
            print("    classes", ", ".join(t["classes"]))
        if t["waitingOn"]:
            print("    unfinished dependencies", ", ".join(t["waitingOn"]))
        for note in (t["blocker"], t["nextAction"]):
            if note:
                print("   ", note)
        for link in t["worktrees"]:
            print("   ", "ref" if link["explicit"] else "subject hint", link["path"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--url", default=os.getenv("ATLAS_URL", "http://127.0.0.1:18081"))
    args = parser.parse_args()
    report = snapshot(args.url)
    if args.json:
        print(json.dumps(report, sort_keys=True))
    else:
        display(report)


if __name__ == "__main__":
    main()
