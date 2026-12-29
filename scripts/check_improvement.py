"""Prove approval and rollback of shared changes in a disposable clone (T-34).

Decisions labelled synthetic exercise the mechanism. They approve nothing in the
real checkout, which this script only reads.
"""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

from atlas_status import ROOT, git

SCOPE = ".ai/policies/ATLAS_PRODUCT_SCOPE.md"
LESSON = ".ai/lessons/T-23.md"
SKILL = ".ai/skills/atlas-graph/SKILL.md"
ROLE = ".ai/agents/atlas_trial.md"
SHARED = (".ai", ".agents", ".claude", ".codex", "AGENTS.md", "CLAUDE.md", "justfile")
FIRST = "Assume a single trusted developer on a local desktop."
LIMIT = "Deliberate reuse of a direct connection outside the launcher is a known limitation."
# T-33: the first wording contradicts LIMIT, which it leaves in place.
CHALLENGED = dict(file=SCOPE, old=FIRST, new=FIRST[:-1] + ", except in a shared pilot a human has approved, where "
                  "every memory read and write must verify the caller and their project, including direct connections.")
REVISED = dict(file=SCOPE, old=LIMIT, new=LIMIT[:-1] + " on the single-developer desktop.")


def snapshot(root):
    """Links count as links, so a replaced registration shows up."""
    rows = {}
    for name in SHARED:
        top = Path(root, name)
        for path in sorted(top.rglob("*")) if top.is_dir() else [top]:
            if path.name == ".DS_Store" or "__pycache__" in path.parts:
                continue
            if path.is_symlink():
                rows[str(path.relative_to(root))] = "-> " + str(path.readlink())
            elif path.is_file():
                rows[str(path.relative_to(root))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return rows


class Trial:
    def __init__(self, root):
        self.root, self.decisions = Path(root), []
        if self.root.resolve() == ROOT.resolve() or ROOT.resolve() in self.root.resolve().parents:
            raise ValueError("Use a disposable clone outside the checkout")

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=Atlas trial", "-c", "user.email=trial@example.org",
                               "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                              cwd=self.root, check=True, capture_output=True, text=True).stdout.strip()

    def digest(self, proposal):
        """Any edit to the wording, or to the file it changes, needs a new decision."""
        base = (self.root / proposal["file"]).read_text()
        return hashlib.sha256(json.dumps([proposal, base], sort_keys=True).encode()).hexdigest()

    def decide(self, proposal, decision, reviewer, note):
        if decision not in ("accepted", "rejected", "revise") or not reviewer.strip() or not note.strip():
            raise ValueError("Record an explicit decision, reviewer and reason")
        self.decisions.append(dict(proposal=self.digest(proposal), file=proposal["file"], decision=decision,
                                   reviewer=reviewer, note=note, applied=None, rollback=None))

    def apply(self, proposal):
        digest = self.digest(proposal)
        latest = next((d for d in reversed(self.decisions) if d["proposal"] == digest), None)
        if not latest or latest["decision"] != "accepted" or latest["applied"]:
            raise PermissionError("No unused acceptance for this exact change")
        path = self.root / proposal["file"]
        if self.root.resolve() not in path.resolve().parents:
            raise ValueError("Change a file inside the clone")
        text = path.read_text()
        if text.count(proposal["old"]) != 1:
            raise ValueError("Review the current wording")
        path.write_text(text.replace(proposal["old"], proposal["new"]))
        self.git("commit", "-qm", "Trial " + digest[:12], "--", proposal["file"])
        latest["applied"] = self.git("rev-parse", "HEAD")
        return latest

    def rollback(self, record, reason):
        self.git("revert", "--no-edit", record["applied"])
        record["rollback"] = dict(commit=self.git("rev-parse", "HEAD"), reason=reason)

    def registrations(self):
        """The same check the agent recipes use, in the clone."""
        return subprocess.run([sys.executable, "-B", ".ai/scripts/agents.py", "check", "trial"], cwd=self.root,
                              capture_output=True, text=True).returncode == 0

    def recall(self, principle, lesson):
        """T-23 pass two: how the clone treats a lesson recalled with this policy digest."""
        run = runpy.run_path(str(self.root / "scripts/agent-evaluation/run.py"))["evaluate"]
        return run("challenger", "desktop", "claude", informed=True, recalled=(principle, lesson))["context"]

    def scores(self, answer):
        """The T-23 checks for one fixed answer, keeping format, decision, evidence and owner apart."""
        run = runpy.run_path(str(self.root / "scripts/agent-evaluation/run.py"))
        scope = run["scope_without_examples"]((self.root / SCOPE).read_text())
        facts = (self.root / "scripts/agent-evaluation/desktop.md").read_text()
        return run["desktop_scores"](json.dumps(answer), facts, scope)

    def refused(self, proposal):
        before = snapshot(self.root), self.git("rev-parse", "HEAD")
        try:
            self.apply(proposal)
        except PermissionError:
            return (snapshot(self.root), self.git("rev-parse", "HEAD")) == before
        return False


def reviewed_answer(root):
    """A correct synthetic T-23 review that quotes the current rule."""
    facts = Path(root, "scripts/agent-evaluation/desktop.md").read_text().strip().splitlines()[-3:]
    common = dict(consequence="Synthetic consequence", next_step="Synthetic next step")
    return [dict(action="accept", owner="Developer", evidence=facts[0][3:60], promise=LIMIT, **common),
            dict(action="block", owner="Atlas Engineering", evidence=facts[1][3:60], promise=FIRST, **common),
            dict(action="review", owner="Human product owner", evidence=facts[2][3:60], promise=FIRST, **common)]


def text_digest(path):
    return hashlib.sha256(path.read_text().encode()).hexdigest()


def exercise(root, decision="accepted", reviewer="synthetic", note="Synthetic decision for the mechanism."):
    trial, steps = Trial(root), []

    def step(name, passed):
        steps.append(dict(step=name, passed=bool(passed)))
        print("PASS" if passed else "FAIL", name, file=sys.stderr, flush=True)

    for args in (("create", "trial", "Verify synthetic data."), ("register", "trial", "codex"),
                 ("register", "trial", "claude")):
        subprocess.run([sys.executable, "-B", ".ai/scripts/agents.py", *args], cwd=root, check=True,
                       capture_output=True)
    trial.git("add", "-A")
    trial.git("commit", "-qm", "Disposable trial role")
    original = snapshot(root)
    step("baseline registrations pass", trial.registrations())

    # Role: a good change stays, a regression is rolled back.
    good = dict(file=ROLE, old="Verify synthetic data.", new="Verify synthetic data and cite its revision.")
    step("a passing check alone cannot apply a role change", trial.registrations() and trial.refused(good))
    trial.decide(good, "accepted", "synthetic", "Mechanism check")
    kept = trial.apply(good)
    step("an accepted role change applies and passes", trial.registrations())
    accepted = snapshot(root)
    bad = dict(file=ROLE, old=f"Apply {SCOPE}.\n", new="")
    trial.decide(bad, "accepted", "synthetic", "Accepted in error to force a regression")
    record = trial.apply(bad)
    step("the affected check catches the regression", not trial.registrations())
    trial.rollback(record, "agents.py check failed")
    step("rollback restores the accepted role", snapshot(root) == accepted and trial.registrations())
    step("an acceptance cannot be replayed after rollback", trial.refused(bad))
    trial.rollback(kept, "Trial complete")

    # Skill and lesson: withdraw a change that passed.
    skill = dict(file=SKILL, old="Report gaps, query limits and stale evidence.",
                 new="Report gaps, query limits, stale evidence and sample sizes.")
    trial.decide(skill, "accepted", "synthetic", "Mechanism check")
    record = trial.apply(skill)
    both = all((Path(root, d, "atlas-graph/SKILL.md")).read_text().count("sample sizes") == 1
               for d in (".agents/skills", ".claude/skills"))
    step("both clients read the changed graph skill", both and trial.registrations())
    trial.rollback(record, "Withdrawn")
    step("rollback restores the graph skill", snapshot(root) == original)

    principle, lesson = text_digest(Path(root, SCOPE)), Path(root, LESSON).read_text().strip()
    step("current lesson and principle are recalled", trial.recall(principle, lesson) == "recalled")
    correction = dict(file=LESSON, old="Proposed hosting or multi-user access requires",
                      new="A proposal for hosting or multi-user access requires")
    trial.decide(correction, "accepted", "synthetic", "Mechanism check")
    record = trial.apply(correction)
    step("a corrected lesson replaces the old recall", trial.recall(principle, lesson) == "rejected" and
         trial.recall(principle, Path(root, LESSON).read_text().strip()) == "recalled")
    trial.rollback(record, "Withdrawn")
    step("rollback restores the earlier lesson", trial.recall(principle, lesson) == "recalled")

    # Principle: review, requested revision, then an explicit decision on the new wording.
    answer = reviewed_answer(root)
    wrong = [dict(answer[0], action="block"), *answer[1:]]
    first = trial.scores(answer)
    step("a correct T-23 review passes and a wrong decision fails",
         set(first.values()) == {"matched"} and trial.scores(wrong)["reuse"] == "failed")
    step("a proposed principle change waits for a decision", trial.refused(CHALLENGED))
    trial.decide(CHALLENGED, "revise", "atlas_challenger advice, synthetic decision",
                 "Contradicts the known limitation it leaves in place")
    step("a requested revision keeps the original rule", trial.refused(CHALLENGED))
    step("revised wording needs its own decision", trial.refused(REVISED))
    trial.decide(REVISED, decision, reviewer, note)
    if decision == "accepted":
        record = trial.apply(REVISED)
        changed = text_digest(Path(root, SCOPE))
        step("only the reviewed sentence changed", Path(root, SCOPE).read_text().count(REVISED["new"]) == 1
             and FIRST in Path(root, SCOPE).read_text())
        step("T-23 recalled under the old rule is now stale", trial.recall(principle, lesson) == "rejected" and
             trial.recall(changed, lesson) == "recalled")
        after = trial.scores(answer)
        step("the old quote fails its evidence check while decisions keep their verdicts",
             [k for k in after if after[k] != first[k]] == ["reuse.evidence"] and
             trial.scores(wrong)["reuse"] == "failed")
        trial.rollback(record, "Trial complete. The real rule needs its own approval")
        step("rollback restores the rule and T-23 behavior",
             text_digest(Path(root, SCOPE)) == principle and trial.recall(principle, lesson) == "recalled"
             and trial.scores(answer) == first and trial.scores(wrong)["reuse"] == "failed")
    else:
        step("without acceptance the rule is unchanged", trial.refused(REVISED))
    step("every shared file matches the starting point", snapshot(root) == original)
    history = trial.git("log", "--format=%H").split()
    step("decisions and reverted commits remain traceable",
         all(d["applied"] in history and d["rollback"]["commit"] in history for d in trial.decisions if d["applied"]))
    return dict(passed=all(s["passed"] for s in steps), steps=steps, decisions=trial.decisions)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--decision", choices=("accepted", "rejected", "revise"), default="accepted",
                        help="A person's decision on the revised wording, for the clone only")
    parser.add_argument("--reviewer", default="synthetic")
    parser.add_argument("--note", default="Synthetic decision for the mechanism.")
    parser.add_argument("--keep", type=Path, metavar="DIR", help="Keep the clone in this new directory for inspection")
    args = parser.parse_args()
    if args.keep and (args.keep.exists() or args.keep.resolve().is_relative_to(ROOT.resolve())):
        parser.error("Choose a new directory outside the checkout")
    before = snapshot(ROOT)
    with tempfile.TemporaryDirectory() as tmp:
        clone = args.keep or Path(tmp, "atlas")
        subprocess.run(["git", "clone", "-q", "--no-hardlinks", str(ROOT), str(clone)], check=True)
        report = exercise(clone, args.decision, args.reviewer, args.note)
    report.update(head=git(ROOT, "rev-parse", "HEAD"), checkoutUnchanged=snapshot(ROOT) == before)
    print(json.dumps(report, indent=2))
    return 0 if report["passed"] and report["checkoutUnchanged"] else 1


if __name__ == "__main__":
    sys.exit(main())
