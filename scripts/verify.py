"""Preview or execute the checks suggested by a local Atlas change."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import time

from atlas_status import ROOT, git

PYTHON = ("python3", "-B")
AGENTS = ("just", "agents-check")
INVENTORY = (*PYTHON, ".ai/scripts/agents.py", "check")
EVALUATION = (*PYTHON, "scripts/agent-evaluation/test_run.py")
E2E = ("just", "e2e")


def unit(name):
    return (*PYTHON, "-m", "unittest", "discover", "-s", "scripts", "-p", f"test_{name}.py")


def changes(base):
    names = set()
    for args in (("diff", "--no-renames", "--name-only", "-z", base, "--"),
                 ("diff", "--cached", "--no-renames", "--name-only", "-z", "--"),
                 ("ls-files", "--others", "--exclude-standard", "-z")):
        names.update(filter(None, git(ROOT, *args).split("\0")))
    return names


def select(paths, full=False):
    checks, gaps = set(), []
    api = web = integration = False
    for path in sorted(paths):
        if path.startswith((".ai/", ".agents/", ".codex/", ".claude/", "scripts/agent-evaluation/")) or path in (
                "AGENTS.md", "CLAUDE.md", "justfile", "scripts/atlas-agent", "scripts/atlas-challenger",
                ".github/workflows/agents.yml", "scripts/test_atlas_agent.py", "scripts/test_agent_lifecycle.py"):
            checks.add(AGENTS)
        elif path in ("scripts/disposable_stack.sh", "scripts/check_dev_recovery.py",
                      "scripts/disposable_memgraph.py", "scripts/test_disposable.py"):
            checks.add(unit("disposable"))
            gaps.append("Confirm teardown with an isolated Docker fixture")
        elif path.startswith("scripts/") and path.endswith(".py"):
            name = Path(path).stem.removeprefix("test_")
            if name in ("graph_clients", "graph_workflows", "atlas_status", "dev_graph",
                        "dev_events", "graph_diagnosis", "verify", "agent_retrospective", "agent_measures",
                        "check_improvement", "dev_stack"):
                checks.add(unit(name))
                if name in ("dev_graph", "dev_events"):
                    checks.update((unit("dev_events"), unit("dev_graph"), unit("agent_retrospective"),
                                   unit("agent_measures")))
                if name == "graph_clients":
                    checks.add(unit("graph_workflows"))
            else:
                gaps.append(f"Choose checks for {path}")
        elif path.startswith("dev/"):
            checks.add(unit("dev_stack"))
            gaps.append("Restart the development stack and confirm planted content is dropped")
        elif path.endswith(".md"):
            gaps.append("Review instructions and links")
        elif path.startswith("api/"):
            api = True
            integration |= path.endswith(("Dockerfile", "go.mod", "go.sum", ".sql", "_store.go", "_projection.go"))
        elif path.startswith("web/"):
            web = True
            integration |= not path.startswith("web/src/")
        elif path == "compose.yaml":
            integration = True
        else:
            gaps.append(f"Choose checks for {path}")

    if full:
        checks = {INVENTORY, unit("*"), EVALUATION}
    elif AGENTS in checks:
        checks.difference_update(unit(n) for n in ("graph_clients", "graph_workflows", "verify", "disposable"))
    if api:
        checks.add(("go", "-C", "api", "test", "./explorer"))
    if web:
        checks.add(("web/node_modules/.bin/tsc", "-p", "web/tsconfig.json"))
        gaps.append("Check the affected browser interaction")
    if integration or (api and web) or (full and (api or web)):
        checks.add(E2E)
    return sorted(checks, key=lambda c: (c == E2E, c)), sorted(set(gaps))


def fingerprint(report):
    # Only local offline checks are reusable. Include dirty and untracked inputs.
    digest = hashlib.sha256()
    for item in (ROOT, sys.executable, sys.version, platform.platform(), report,
                 git(ROOT, "--version"), subprocess.check_output(["just", "--version"]),
                 {k: os.getenv(k) for k in ("PATH", "PYTHONPATH", "LANG", "TZ", "ATLAS_GRAPH_TEST")}):
        digest.update(repr(item).encode())
    for name in report["paths"]:
        path = ROOT / name
        if path.is_symlink():
            digest.update(os.readlink(path).encode())
        elif path.is_file():
            digest.update(str(path.stat().st_mode).encode())
            digest.update(hashlib.sha256(path.read_bytes()).digest())
        else:
            digest.update(b"absent")
    return digest.hexdigest()


def run(args):
    base = git(ROOT, "rev-parse", "--verify", "--end-of-options", args.base + "^{commit}")
    head = git(ROOT, "rev-parse", "HEAD")
    paths = changes(base) | set(args.paths)
    checks, manual = select(paths, args.full)
    if paths:
        checks.insert(0, ("git", "diff", "--check", base, "--"))
    report = dict(format="atlas-verify-1", head=head, base=base, paths=sorted(paths),
                  checks=[" ".join(c) for c in checks], manual=manual,
                  deferred=[] if args.full else ["Unrelated offline suites unless risk grows or sampling is due"])
    if not args.run:
        return dict(report, status="preview"), 0
    if not checks:
        return dict(report, status="no changes", results=[]), 0
    if any(os.getenv(flag) for flag in ("ISOLATED_RECORD_TEST", "ISOLATED_BLUEPRINT_TEST", "EXPLORER_API")):
        raise ValueError("Clear inherited test targets and isolation flags before verification")

    file = args.evidence
    offline = os.getenv("ATLAS_GRAPH_TEST") != "1" and all(
        c[:2] == PYTHON or c == AGENTS or c[0] == "git" for c in checks)
    if file:
        if file.is_symlink() or file.resolve().is_relative_to(ROOT):
            raise ValueError("Choose a dedicated evidence file outside the checkout")
        key = fingerprint(report)
        if file.exists():
            old = json.loads(file.read_text())
            if not isinstance(old, dict) or old.get("format") != report["format"]:
                raise ValueError("Refusing to replace unrelated evidence")
            if (offline and not args.full and old.get("key") == key and old.get("status") == "passed"
                    and [r["command"] for r in old["results"] if r["exit"] == 0] == report["checks"]):
                return dict(old, status="reused"), 0
        # An interruption must never leave an older green result at this path.
        file.write_text(json.dumps(dict(report, status="running")))

    results = []
    for cmd in checks:
        start = time.monotonic()
        print("+", *cmd, file=sys.stderr, flush=True)
        try:
            if cmd[:4] == (*PYTHON, "-m", "unittest") and not any((ROOT / "scripts").glob(cmd[-1])):
                raise FileNotFoundError(f"No tests matched {cmd[-1]}")
            code = subprocess.run(cmd, cwd=ROOT, stdout=sys.stderr).returncode
        except OSError as error:
            print(error, file=sys.stderr)
            code = 127
        results.append(dict(command=" ".join(cmd), exit=code, seconds=round(time.monotonic()-start, 3)))
        if code:
            break
    passed = all(r["exit"] == 0 for r in results)
    if file and (head != git(ROOT, "rev-parse", "HEAD") or changes(base) | set(args.paths) != paths
                 or fingerprint(report) != key):
        passed = False
        manual.append("Inputs changed during execution. Recheck the final diff.")
    if not passed:
        report["deferred"].extend("Stopped after failure: " + c for c in report["checks"][len(results):])
        manual.append("Investigate failure and expand coverage before acceptance")
    if any(note.startswith("Choose checks") for note in manual) and passed:
        report.update(status="unmapped", results=results)
        passed = False
    else:
        report.update(status="passed" if passed else "failed", results=results)
    if file:
        report["key"] = key
        file.write_text(json.dumps(report, indent=2))
    return report, 0 if passed else 1


if __name__ == "__main__":
    # Some desktop shells retain Git's count after filtering out its key pairs.
    if "GIT_CONFIG_KEY_0" not in os.environ:
        os.environ.pop("GIT_CONFIG_COUNT", None)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="HEAD", help="revision before the change")
    parser.add_argument("--full", action="store_true", help="sample all offline suites and integrate app edits")
    parser.add_argument("--run", action="store_true", help="execute instead of preview")
    parser.add_argument("--evidence", type=Path, help="share offline results outside the checkout")
    parser.add_argument("paths", nargs="*", help="additional planned repository paths")
    args = parser.parse_args()
    if any(Path(p).is_absolute() or ".." in Path(p).parts for p in args.paths):
        parser.error("Expected repository-relative paths")
    try:
        report, code = run(args)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.error(str(error))
    print(json.dumps(report, indent=2))
    sys.exit(code)
