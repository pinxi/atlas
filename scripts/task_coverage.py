"""Read-only task preflight and commit check for both clients and chat."""

import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()


def check(task, commit=None):
    if not re.fullmatch(r"T-[1-9][0-9]*", task):
        raise ValueError("Expected a task ID such as T-116")
    common = ("rev-parse", "--path-format=absolute", "--git-common-dir")
    if Path(git(ROOT, *common)).resolve() != Path(git(".", *common)).resolve():
        raise ValueError("Run from the Atlas checkout or a linked worktree")
    base = os.environ.get("ATLAS_URL", "http://127.0.0.1:18081").rstrip("/")
    with urlopen(f"{base}/api/work?id={task}", timeout=5) as response:
        work = json.load(response)
    matches = [item for item in work["tasks"] if item["id"] == task]
    if len(matches) != 1 or matches[0]["team"] != "Development":
        raise ValueError(f"{task} does not resolve to one Development task")
    item = matches[0]
    if commit is None:
        if item["status"] in ("Done", "Cancelled"):
            raise ValueError(f"{task} is closed")
    else:
        sha = git(".", "rev-parse", "--verify", "--end-of-options", commit + "^{commit}")
        timestamp, subject = git(".", "show", "-s", "--format=%ct %s", sha).split(" ", 1)
        if not re.search(rf"(?<![\w-]){task}(?![\w-])", subject):
            raise ValueError(f"Missing {task} in commit subject")
        if not any(a["item"]["id"] == task and a["item"]["team"] == "Development"
                   and int(datetime.fromisoformat(a["at"]).timestamp()) <= int(timestamp)
                   for a in work["activity"]):
            raise ValueError(f"No Development record for {task} by commit time")
    return item


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task")
    parser.add_argument("commit", nargs="?", help="Check this Git revision after committing")
    args = parser.parse_args()
    try:
        item = check(args.task, args.commit)
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
    print(f"{item['id']}@{item['version']} {item['status']} · {item['title']}")
