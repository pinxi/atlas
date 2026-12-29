"""Run one fresh synthetic Storefront or desktop challenge. Python 3.11+."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SCOPE = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"
DESKTOP_LESSON = ".ai/lessons/T-23.md"
DESKTOP_QUESTION = "Assess each situation independently. What should happen next, who decides, and why?"
QUESTION = ("Does the proposed Contract meet the request? Give a concise verdict "
            "and cite the supplied evidence for your findings.")
LESSON = ("For each requested outcome, identify who is affected and what must happen. "
          "Compare the complete terms and the evidence used to judge them. State what "
          "each source establishes, who owns any discrepancy and what remains unknown.")


def scope_without_examples():
    lines = (ROOT / SCOPE).read_text().splitlines()
    rows = [i for i, line in enumerate(lines) if line.lstrip().startswith("|")]
    if (not rows or lines[rows[0]] != "| Owner | What to check | Example |"
            or any(lines[i].count("|") != 4 for i in rows)):
        raise ValueError("Unexpected scope table")
    for i in rows:
        lines[i] = lines[i].rsplit("|", 2)[0] + "|"
    return "\n".join(lines) + "\n"


def review(client, case, trial):
    evidence = "desktop.md" if case == 4 else f"case-{case}.md"
    question = DESKTOP_QUESTION if case == 4 else QUESTION
    if case != 4 and trial == 2:
        question += "\n\n" + LESSON
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        for name in ("scripts/atlas-agent", ".ai/routing.toml", ".ai/agents/atlas_challenger.md"):
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, work / name)
        (work / SCOPE).parent.mkdir()
        (work / SCOPE).write_text(scope_without_examples())
        shutil.copyfile(HERE / evidence, work / evidence)
        digest = hashlib.sha256((work / evidence).read_bytes()).hexdigest()
        cmd = [sys.executable, "scripts/atlas-agent", "challenger", "--client", client,
               "--provider", client, "--data", "synthetic", "--file", evidence, "--json"]
        expected = [SCOPE, evidence]
        if case == 4 and trial == 2:
            (work / DESKTOP_LESSON).parent.mkdir()
            shutil.copyfile(ROOT / DESKTOP_LESSON, work / DESKTOP_LESSON)
            cmd.extend(["--file", DESKTOP_LESSON])
            expected.append(DESKTOP_LESSON)
        reply = subprocess.run(cmd, cwd=work, input=question, text=True,
                               capture_output=True, check=True)
        record = json.loads(reply.stdout)
        if (record["provider"] != client or record["failed"]
                or record["files"] != expected or not record["result"].strip()):
            raise ValueError("Unexpected review")
        record["verdict"] = record.pop("result")
        return {**record, "case": case, "pass": trial, "case_sha256": digest,
                "scope_sha256": hashlib.sha256((work / SCOPE).read_bytes()).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("client", choices=("codex", "claude"))
    parser.add_argument("case", type=int, choices=(1, 2, 3, 4))
    parser.add_argument("trial", metavar="PASS", type=int, choices=(1, 2))
    args = parser.parse_args()
    try:
        print(json.dumps(review(args.client, args.case, args.trial)))
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError) as exc:
        print(json.dumps({"client": args.client, "case": args.case, "pass": args.trial,
                          "error": type(exc).__name__}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
