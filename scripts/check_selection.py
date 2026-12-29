"""Plant each saved fault in its own clone and see whether the selected checks catch it."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import inspect
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import tomllib
import types

from atlas_status import ROOT, git

CASES = ROOT / ".ai/evaluations/selection.toml"


def selector(revision=None):
    """The current selector, or the one from an earlier revision for comparison."""
    if not revision:
        import verify
        return verify
    module = types.ModuleType("verify_" + revision)
    exec(git(ROOT, "show", f"{revision}:scripts/verify.py"), module.__dict__)
    return module


def execute(command, clone):
    env = {k: v for k, v in os.environ.items() if k != "GIT_CONFIG_COUNT"}
    start = time.monotonic()
    result = subprocess.run(command, cwd=clone, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
    return result.returncode, round(time.monotonic() - start, 1), (result.stdout + result.stderr)[-1500:]


def clone_to(clone):
    subprocess.run(["git", "clone", "-q", "--shared", str(ROOT), str(clone)], check=True)
    modules = Path(git(ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir")).parent / "web/node_modules"
    if modules.is_dir():
        (clone / "web/node_modules").symlink_to(modules)
    return clone


def attempt(fault, verify, folder, clean):
    path = fault["file"]
    options = {"related": verify.history({path})} if "related" in inspect.signature(verify.select).parameters else {}
    checks, manual = verify.select({path}, **options)
    row = dict(id=fault["id"], expect=fault["expect"], checks=[" ".join(c) for c in checks], manual=manual)
    clone = Path(folder, fault["id"])
    clone_to(clone)
    target = clone / path
    text = target.read_text()
    if text.count(fault["find"]) != 1:
        raise ValueError(f"{fault['id']}: expected one place to plant the fault")
    target.write_text(text.replace(fault["find"], fault["replace"]))
    controls = {c: clean(c) for c in checks}
    results = [(c, *execute(c, clone)) for c in checks]
    # A check that already fails without the fault cannot show that it found it.
    broken = [" ".join(c) for c in checks if controls[c].result()[0]]
    results = [(" ".join(c), *rest) for c, *rest in results if " ".join(c) not in broken]
    failed = [r for r in results if r[1]]
    named = fault.get("names")
    row.update(caughtBy=[r[0] for r in failed], brokenBefore=broken, seconds=round(sum(r[2] for r in results), 1),
               outcome="unusable" if broken else "caught" if failed
               else "escalated" if named and any(named in note for note in manual) else "missed")
    if failed:
        row["detail"] = failed[0][3][-400:]
    row["met"] = row["outcome"] == fault["expect"]
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--selector", help="use verify.py from an earlier revision")
    parser.add_argument("--only", action="append", help="run one fault by ID")
    parser.add_argument("--detail", action="store_true")
    args = parser.parse_args()
    faults = [f for f in tomllib.loads(CASES.read_text())["fault"] if not args.only or f["id"] in args.only]
    verify = selector(args.selector)
    controls, lock = {}, threading.Lock()
    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(3) as pool, ThreadPoolExecutor(3) as spare:
        def clean(command):
            """Run each command once without a fault, in its own clone."""
            with lock:
                if command not in controls:
                    target = Path(folder, f"clean-{len(controls)}")
                    controls[command] = spare.submit(lambda: execute(command, clone_to(target)))
                return controls[command]
        rows = list(pool.map(lambda f: attempt(f, verify, folder, clean), faults))
    for row in rows:
        if not args.detail:
            row.pop("detail", None)
        print(json.dumps(row))
    print(f"{sum(r['met'] for r in rows)} of {len(rows)} met their saved expectation", file=sys.stderr)
    return 0 if all(r["met"] for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
