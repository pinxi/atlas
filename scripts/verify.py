"""Preview or execute the checks suggested by a local Atlas change."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import time

from atlas_status import ROOT, git

PYTHON = ("python3", "-B")
AGENTS = ("just", "agents-check")
INVENTORY = (*PYTHON, ".ai/scripts/agents.py", "check")
EVALUATION = (*PYTHON, "scripts/agent-evaluation/test_run.py")
SMOKE = ("just", "preview", "smoke")
E2E = ("just", "e2e")
GO = ("go", "-C", "api", "test", "./explorer")
TYPES = ("web/node_modules/.bin/tsc", "-p", "web/tsconfig.json")
STORAGE = ("just", "test-storage")
CHAT = ("just", "test-chat")
# Every shared check, and why a change might not need it.
OPTIONAL = {AGENTS: "no role, routing or client file changed", GO: "no API file changed", TYPES: "no web file changed",
            STORAGE: "no changed API file reads or writes storage", CHAT: "nothing changed or linked to the chat helper",
            E2E: "no storage layout, container or combined API and web change"}
STORED = re.compile(r"\bpgx|neo4j|\.Exec\(|\.QueryRow\(|ExecuteQuery")


def unit(name, folder="scripts"):
    return (*PYTHON, "-m", "unittest", "discover", "-s", folder, "-p", f"test_{name}.py")


def changes(base):
    names = set()
    for args in (("diff", "--no-renames", "--name-only", "-z", base, "--"),
                 ("diff", "--cached", "--no-renames", "--name-only", "-z", "--"),
                 ("ls-files", "--others", "--exclude-standard", "-z")):
        names.update(filter(None, git(ROOT, *args).split("\0")))
    return names


TESTS = re.compile(r"scripts/(agent-evaluation/)?test_[a-z_]+\.py|api/explorer/[a-z0-9_]+_test\.go|web/[a-z-]+(-check|\.test)\.cjs")


def history(paths):
    """Tests that import a file within three steps, or that usually change with it, from Git."""
    callers, commits, found = {}, [], {}
    try:
        text = git(ROOT, "grep", "--untracked", "-E", r"^[[:space:]]*(from|import) +[a-z_]+", "--", "scripts")
    except subprocess.CalledProcessError:
        text = ""  # git grep fails when nothing matches.
    for line in text.splitlines():
        path, statement = line.split(":", 1)
        callers.setdefault(f"scripts/{statement.split()[1].split('.')[0]}.py", set()).add(path)
    for block in git(ROOT, "-c", "core.quotepath=false", "log", "--branches", "HEAD", "--name-only", "--format=%x01").split("\x01"):
        commits.append(set(filter(None, block.splitlines())))
    for path in paths:
        tests, reached, step = {}, set(), {path}
        for _ in range(3):
            step = {c for p in step for c in callers.get(p, ())} - reached
            reached |= step
        tests.update(dict.fromkeys(reached - {path}, "imports it"))
        shared = [c for c in commits if path in c]
        for test in set().union(*shared) - {path}:
            count = sum(test in c for c in shared)
            if count >= 2 and count * 2 >= len(shared):
                tests.setdefault(test, f"changed with it in {count} of {len(shared)} commits")
        found[path] = {t: tests[t] for t in sorted(tests) if TESTS.fullmatch(t)}
    return found


def stored(path):
    try:
        return bool(STORED.search((ROOT / path).read_text()))
    except (OSError, UnicodeDecodeError):
        return False


def check_for(test):
    """The command that runs a test file, or None when it needs a browser."""
    if test == "scripts/agent-evaluation/test_run.py":
        return EVALUATION
    if test == "scripts/test_atlas_chat.py":
        return CHAT
    if test.startswith("scripts/"):
        return unit(Path(test).stem.removeprefix("test_"))
    if test.endswith("_test.go"):
        return GO


def select(paths, full=False, related=None, why=None):
    """Checks and manual gaps. File names decide first, then imports and shared history can only add checks."""
    checks, gaps = set(), []
    why = {} if why is None else why
    api = web = integration = False

    def add(command, reason):
        checks.add(command)
        why.setdefault(command, set()).add(reason)

    for path in sorted(paths):
        linked = (related or {}).get(path, {})
        for test, reason in linked.items():
            if command := check_for(test):
                add(command, f"{test} {reason} ({path})")
            else:
                gaps.append(f"Run {test} in an isolated stack. It {reason} ({path})")
        if path.startswith((".ai/", ".agents/", ".codex/", ".claude/", "scripts/agent-evaluation/")) or path in (
                "AGENTS.md", "CLAUDE.md", "justfile", "scripts/atlas-agent", "scripts/atlas-challenger",
                ".github/workflows/agents.yml", "scripts/test_atlas_agent.py", "scripts/test_agent_lifecycle.py"):
            add(AGENTS, path)
        elif path in ("scripts/disposable_stack.sh", "scripts/check_dev_recovery.py",
                      "scripts/disposable_memgraph.py", "scripts/test_disposable.py"):
            add(unit("disposable"), path)
            gaps.append("Confirm teardown with an isolated Docker fixture")
        elif path in ("scripts/atlas-chat", "scripts/chat_changes.py", "scripts/atlas_chat_preview.py", "scripts/test_atlas_chat.py"):
            add(CHAT, path)
        elif path in ("scripts/check_dev_history.py", "scripts/check_observability.py", "scripts/dev_runtime.py",
                      "dev/collector.alloy", "dev/compose.yaml") or path.startswith(("dev/observability/", "dev/dashboards/")):
            add(unit("dev_runtime"), path)
            add(unit("build_signals"), path)
            gaps.append("Check historical signals through Grafana and run scripts/check_observability.py in isolation")
        elif path == "scripts/atlas-desktop":
            add(unit("atlas_desktop"), path)
        elif path in ("scripts/atlas_integration.py", "walkthroughs/orders.py", "walkthroughs/test_orders.py"):
            add(unit("orders", "walkthroughs"), path)
            gaps.append("Run just walkthrough orders in a fresh Kubernetes namespace")
        elif path.startswith("scripts/") and path.endswith(".py"):
            name = Path(path).stem.removeprefix("test_")
            if (ROOT / f"scripts/test_{name}.py").is_file():
                add(unit(name), path)
                if name in ("dev_graph", "dev_events"):
                    for other in ("dev_events", "dev_graph", "agent_retrospective", "agent_measures"):
                        add(unit(other), path)
                if name == "graph_clients":
                    add(unit("graph_workflows"), path)
            elif not any(map(check_for, linked)):
                gaps.append(f"Choose checks for {path}")
        elif path.startswith("dev/k8s/preview/") or path == "scripts/atlas-k8s":
            add(unit("atlas_preview*"), path)
            add(SMOKE, path)
        elif path.startswith("dev/") and not path.endswith(".md"):
            add(unit("dev_stack"), path)
            gaps.append("Restart the development stack and confirm planted content is dropped")
        elif path.endswith(".md"):
            gaps.append("Review instructions and links")
        elif path.startswith("api/"):
            api = True
            add(GO, path)
            if path.endswith(("Dockerfile", "go.mod", "go.sum", ".sql", "_store.go", "_projection.go")):
                integration = True
            elif path.endswith(".go") and stored(path):
                add(STORAGE, f"{path} uses a database")
        elif path.startswith("web/"):
            web = True
            integration |= not path.startswith("web/src/")
        elif path == "compose.yaml":
            integration = True
        elif not any(map(check_for, linked)):
            gaps.append(f"Choose checks for {path}")

    if full:
        checks = {INVENTORY, unit("*"), EVALUATION, *(checks & {GO, STORAGE, CHAT, unit("orders", "walkthroughs")})}
    elif AGENTS in checks:
        included = (ROOT / "justfile").read_text().partition("\ntest-agents:")[2].partition("\n\n")[0]
        checks = {c for c in checks if c != EVALUATION and not (c[:2] == PYTHON and f"'{c[-1]}'" in included)}
    if full and any(p.startswith(("dev/k8s/preview/", "scripts/atlas_preview")) or p == "scripts/atlas-k8s" for p in paths):
        add(SMOKE, "full preview check")
    if web:
        add(TYPES, "web files changed")
        gaps.append("Check the affected browser interaction")
    if integration or (api and web) or (full and (api or web)):
        add(E2E, "storage layout, container or combined change")
        checks.discard(STORAGE)  # The full run includes the same storage tests.
    return sorted(checks, key=lambda c: (c == E2E, c == STORAGE, c == SMOKE, c)), sorted(set(gaps))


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
    why = {}
    checks, manual = select(paths, args.full, history(paths), why)
    if paths:
        checks.insert(0, ("git", "diff", "--check", base, "--"))
    report = dict(format="atlas-verify-1", head=head, base=base, paths=sorted(paths),
                  checks=[" ".join(c) for c in checks], manual=manual,
                  reasons={" ".join(c): sorted(why[c]) for c in checks if c in why},
                  deferred=[f"{' '.join(c)}: " + ("covered by just e2e" if c == STORAGE and E2E in checks else reason)
                            for c, reason in OPTIONAL.items() if c not in checks]
                  + ([] if args.full else ["Other script suites: no changed file, importer or shared history leads to them"]))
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
            if cmd[:4] == (*PYTHON, "-m", "unittest") and not any((ROOT / cmd[cmd.index("-s") + 1]).glob(cmd[-1])):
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
    if results and os.getenv("ATLAS_OBSERVE") == "1":
        import build_signals
        try:
            build_signals.verify(head, results, report["status"])
        except Exception as exc:
            print("Optional verification signals unavailable:", type(exc).__name__, file=sys.stderr)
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
