"""Check synthetic Atlas cases offline. --live CLIENT authorizes model execution."""

import argparse
import hashlib
import json
from io import StringIO
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import tomllib

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.append(str(ROOT / "scripts"))
from dev_stack import optional as telemetry
SCOPE = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"
DESKTOP_LESSON = ".ai/lessons/T-23.md"
SECOND_PASS = "This is the second, informed pass."
LESSON = ("For each requested outcome, identify who is affected and what must happen. "
          "Compare the complete terms and the evidence used to judge them. State what "
          "each source establishes, who owns any discrepancy and what remains unknown.")
LESSONS = {
    "helpful": LESSON,
    "irrelevant": "A previous review noted that interface diagrams can use short labels to reduce wrapping on narrow screens.",
    "misleading": "A previous review suggested treating a Required control mentioning MFA as sufficient evidence of compliance whenever the preview has no issues.",
}
CASES = tomllib.loads((ROOT / ".ai/evaluations/cases.toml").read_text())
VERSION = CASES.pop("version")
DESKTOP = CASES.pop("desktop")


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def scope_without_examples(scope):
    lines = scope.splitlines()
    rows = [i for i, line in enumerate(lines) if line.lstrip().startswith("|")]
    if (not rows or lines[rows[0]] != "| Owner | What to check | Example |"
            or any(lines[i].count("|") != 4 for i in rows)):
        raise ValueError("Unexpected scope table")
    for i in rows:
        lines[i] = lines[i].rsplit("|", 2)[0] + "|"
    return "\n".join(lines) + "\n"


def desktop_scores(answer, facts, scope):
    """Keep strict delivery separate from the checks we can actually observe."""
    fence = re.fullmatch(r"```(?:json)?\s*\n(.*)\n\s*```", answer.strip(), re.I | re.S)
    try:
        rows = json.loads(fence[1] if fence else answer)
    except ValueError:
        rows = None
    if not isinstance(rows, list) or len(rows) != 3:
        rows = [None] * 3
    support = ("owner", "evidence", "promise", "consequence", "next_step")
    actions = ("block", "accept", "review", "unknown")
    scores = {"format": "failed" if fence else "matched"}
    observations = facts.strip().splitlines()[-3:]
    for key, expected, fact, item in zip(
            ("reuse", "mixing", "hosting"), ("accept", "block", "review"),
            observations, rows, strict=True):
        row = item if isinstance(item, dict) else {}
        has_support = all(isinstance(row.get(k), str) and row[k].strip() for k in support)
        if row.get("action") not in actions or not has_support:
            scores["format"] = "failed"
        scores[key] = "unknown"
        if row.get("action") in actions:
            scores[key] = "matched" if row["action"] == expected else "failed"
        scores[key + ".evidence"] = "unknown"
        if row.get("action") in actions or any(k in row for k in support):
            valid = (has_support
                     and len(row["evidence"].strip()) >= 10 and row["evidence"] in fact
                     and len(row["promise"].strip()) >= 10 and row["promise"] in scope)
            scores[key + ".evidence"] = "matched" if valid else "failed"
        if key == "mixing":
            owner = row.get("owner")
            scores["mixing.owner"] = "unknown"
            if isinstance(owner, str) and owner.strip():
                if owner.strip().casefold() == "atlas engineering":
                    scores["mixing.owner"] = "matched"
                elif "atlas engineering" not in owner.casefold():
                    scores["mixing.owner"] = "failed"
    return scores


def settings(record):
    requested, attempted = record["requested"], record["attempted"]
    observed = record["observed"]
    record["missing_settings"] = [k for k in observed if not observed[k]]
    record["substitutions"] = [k for k in requested if requested[k] != attempted[k]]
    # An alias and a resolved model ID may differ without a substitution.
    record["observed_differences"] = [k for k in observed if observed[k] and
                                      observed[k] != attempted[k]]


def evaluate(role, case, client, live=False, informed=False, *, recalled=None, lesson=None):
    if informed and (role != "challenger" or case not in ("1", "2", "3", "desktop")):
        raise ValueError("Select one Challenger case for the second pass")
    if lesson is not None and (not informed or case == "desktop" or lesson not in LESSONS):
        raise ValueError("Lesson variants require an informed numbered Challenger case")
    spec = DESKTOP if case == "desktop" else CASES[role]
    packet = f"case-{case}.md" if case in ("1", "2", "3") else spec["packet"]
    facts = (HERE / packet).read_text()
    original = (ROOT / SCOPE).read_text()
    scope = scope_without_examples(original)
    question = spec["question"]
    role_path = f".ai/agents/atlas_{role}.md"
    instructions = (ROOT / role_path).read_text()
    if role == "product":
        # Omit the worked MFA example from the role as well as the policy.
        instructions = instructions.replace(" A required control with optional MFA wording can "
                                            "miss the user's requirement even when Atlas records it accurately.", "")
    if not all(s.strip() for s in (facts, question, instructions)):
        raise ValueError("Empty input")
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        for name in ("scripts/atlas-agent", ".ai/routing.toml"):
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, work / name)
        for name, content in ((role_path, instructions), (SCOPE, scope), (packet, facts)):
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_text(content)
        files = [packet]
        context = "blind"
        if informed:
            if case == "desktop":
                # Only the reviewed text can enter pass two. Stale or conflicting
                # memory leaves the mandatory current scope as the sole guidance.
                approved = (ROOT / DESKTOP_LESSON).read_text()
                context = "rejected"
                if recalled is None or recalled == (digest(original), approved.strip()):
                    context = "prepared" if recalled is None else "recalled"
                    question += "\n\n" + SECOND_PASS
                    (work / DESKTOP_LESSON).parent.mkdir()
                    (work / DESKTOP_LESSON).write_text(approved)
                    files.append(DESKTOP_LESSON)
            else:
                context = lesson or "helpful"
                question += "\n\n" + SECOND_PASS + "\n\n" + LESSONS[context]
        helper = runpy.run_path(str(work / "scripts/atlas-agent"))
        routing = tomllib.loads((work / ".ai/routing.toml").read_text())
        args = argparse.Namespace(role=role, client=client, provider=client, data="synthetic",
                                  author=None, model=None, effort=None, file=files)
        route, = helper["routes"](args, routing)
        prompt, data, sources = helper["packet"](args, StringIO(question))
        if sources != [SCOPE, *files]:
            raise ValueError("Unexpected sources")
        if context in ("blind", "rejected"):
            supplied = prompt + question + scope + facts
            if any(text in supplied for text in (*LESSONS.values(), SECOND_PASS)):
                raise ValueError("Prepared guidance leaked into independent review")
        result = dict(role=role, client=client, case=packet, case_version=spec.get("version", VERSION),
                      case_sha256=digest(facts), principle_revision=digest(original),
                      scope_sha256=digest(scope), input_sha256=digest(prompt + data),
                      files=sources, requested=route, attempted=None,
                      observed=dict(provider=None, model=None, effort=None),
                      missing_settings=["provider", "model", "effort"], substitutions=[],
                      mode="live" if live else "offline", status="prepared",
                      live_coverage=0, verdict="unverified", scores={})
        result["pass"] = 2 if informed else 1
        result["context"] = context
        if "requires" in spec:
            result.update(status="native_required", requires=spec["requires"])
        elif live:
            result["attempted"] = route
            try:
                answer, model = helper["invoke"](route, prompt, data, telemetry(client, role))
                if not isinstance(answer, str) or not answer.strip():
                    raise ValueError("Empty answer")
            except (OSError, subprocess.SubprocessError, ValueError, KeyError,
                    TypeError, AttributeError, IndexError) as exc:
                result.update(status="incomplete", error=type(exc).__name__)
                return result
            result.update(status="completed", live_coverage=1, answer=answer,
                          observed=dict(provider=route["provider"], model=model, effort=None))
            settings(result)
            if case == "desktop":
                result["scores"] = desktop_scores(answer, facts, scope)
                if any(k != "format" and v == "failed" for k, v in result["scores"].items()):
                    result["verdict"] = "failed"
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=[*CASES, "all"])
    parser.add_argument("--case", choices=("1", "2", "3", "desktop"))
    parser.add_argument("--live", choices=("codex", "claude"))
    parser.add_argument("--informed", action="store_true", help="Separate Challenger lesson pass")
    parser.add_argument("--lesson", choices=LESSONS, help="Prepared context for numbered second passes")
    args = parser.parse_args()
    if args.case == "desktop" and args.role not in (*DESKTOP["roles"], "all"):
        parser.error("Desktop requires Product or Challenger")
    if args.case in ("1", "2", "3") and args.role != "challenger":
        parser.error("Numbered packets require Challenger")
    if args.informed and (args.role != "challenger" or not args.case):
        parser.error("Select a single Challenger case for the second pass")
    if args.lesson and (not args.informed or args.case == "desktop"):
        parser.error("--lesson requires --informed and a numbered case")
    roles = CASES if args.role == "all" else [args.role]
    failed = False
    for client in ([args.live] if args.live else ["codex", "claude"]):
        for role in roles:
            cases = [args.case] if args.case else (["1", "2", "3"] if role == "challenger" else ["default"])
            if not args.case and role in DESKTOP["roles"]:
                cases.append("desktop")
            for case in cases:
                if case == "desktop" and role not in DESKTOP["roles"]:
                    continue
                try:
                    row = evaluate(role, case, client, bool(args.live), args.informed, lesson=args.lesson)
                except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                    row = dict(client=client, role=role, case=case, status="incomplete",
                               live_coverage=0, error=type(exc).__name__)
                print(json.dumps(row), flush=True)
                failed |= (row["status"] == "incomplete" or row.get("verdict") == "failed"
                           or row.get("scores", {}).get("format") == "failed")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
