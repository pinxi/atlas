"""Compare reviewed runs with the measures in design/ATLAS_AGENT_MEASURES.md.

Read-only and offline. Missing values stay unknown and are counted as such.
"""
import argparse
from datetime import datetime
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import sys

from dev_events import fields, run_id, token, unique_runs


def seconds(run):
    if not run.get("startedAt") or not run.get("endedAt"):
        return None
    value = (datetime.fromisoformat(run["endedAt"]) - datetime.fromisoformat(run["startedAt"])).total_seconds()
    if value < 0:
        raise ValueError(f"{run['id']} ends before it starts")
    return value


def usage_rows(rows, runs):
    """Provider-reported usage per run. Omit a value that was not reported."""
    usage = {}
    for row in rows:
        fields(row, "run tokens cost currency source")
        rid = run_id(row["run"])
        if rid not in runs or rid in usage:
            raise ValueError(f"Unknown or repeated usage for {rid}")
        token(row["source"])
        if "tokens" in row and (type(row["tokens"]) is not int or row["tokens"] < 0):
            raise ValueError("Expected a token count")
        if ("cost" in row) != ("currency" in row):
            raise ValueError("Give a cost with its currency")
        if "cost" in row:
            token(row["currency"], r"[A-Z]{3}")
            # Strings keep charges exact.
            if not isinstance(row["cost"], str) or not Decimal(row["cost"]).is_finite() or Decimal(row["cost"]) < 0:
                raise ValueError("Expected a decimal charge")
        usage[rid] = row
    return usage


def resource(values, digits=2):
    known = [v for v in values if v is not None]
    if not known:
        return dict(total="unknown", mean="unknown", measured=f"0/{len(values)}")
    return dict(total=round(sum(known), digits), mean=round(sum(known) / len(known), digits),
                measured=f"{len(known)}/{len(values)}", partial=len(known) < len(values))


def rate(passed, scored, total):
    """Numerator over the known denominator, with the unknowns beside it."""
    return dict(rate=f"{passed}/{scored}" if scored else "unknown", unknown=total - scored)


def measure(runs, usage):
    checks = [c for r in runs for c in r.get("checks", [])]
    scored = [c for c in checks if c["outcome"] in ("Passed", "Failed")]
    verdicts = [r.get("evaluation", {}).get("verdict", "unverified") for r in runs]
    causes = {}
    for run in runs:
        for cause in {c["cause"] for c in run.get("checks", []) if c.get("cause")}:
            causes[cause] = causes.get(cause, 0) + 1
    costs = {}
    for run in runs:
        row = usage.get(run["id"], {})
        if "cost" in row:
            costs.setdefault(row["currency"], []).append(Decimal(row["cost"]))
    charged = sum(map(len, costs.values()))
    return dict(
        runs=len(runs), returned=sum(r["status"] == "Finished" for r in runs),
        incomplete=sum(r["status"] != "Finished" for r in runs),
        verdictsPassed=rate(verdicts.count("passed"), len(runs) - verdicts.count("unverified"), len(runs)),
        checksPassed=rate(sum(c["outcome"] == "Passed" for c in scored), len(scored), len(checks)),
        failureCauses=dict(sorted(causes.items())),
        seconds=resource([seconds(r) for r in runs]),
        secondsWhenReturned=resource([seconds(r) for r in runs if r["status"] == "Finished"]),
        tokens=resource([usage.get(r["id"], {}).get("tokens") for r in runs]),
        cost=dict(measured=f"{charged}/{len(runs)}", partial=0 < charged < len(runs),
                  totals={k: str(sum(v)) for k, v in sorted(costs.items())} or "unknown"))


GROUP = ("agent", "client", "requestedModel", "requestedEffort", "model", "effort", "agentRevision", "commit")


def compare(runs, usage):
    """Like with like: same role, settings, definition, scorer revision, case and lesson condition.

    The run commit identifies the scorer. Checks changed meaning in f828dc9.
    """
    groups, chains = {}, 0
    for run in runs.values():
        ev = run.get("evaluation", {})
        # An unobserved model stays unknown. It is never filled in from the request.
        key = (*(run.get(k) or "unknown" for k in GROUP), ev.get("case", "none"),
               (ev.get("case_sha256") or "unknown")[:12], ev.get("context", "unknown"))
        groups.setdefault(key, []).append(run)
        chains += bool(run.get("continuesRunId"))
    conditions = {}
    for run in runs.values():
        conditions.setdefault(run.get("evaluation", {}).get("context", "unknown"), []).append(run)
    clients = {}
    for run in runs.values():
        clients.setdefault(run.get("client") or "unknown", []).append(run)
    recall = {k: len(conditions.get(k, [])) for k in ("recalled", "rejected")}
    return dict(
        groups=[dict(zip((*GROUP, "case", "caseHash", "condition"), key), **measure(rows, usage))
                for key, rows in sorted(groups.items())],
        byClient={k: measure(v, usage) for k, v in sorted(clients.items())},
        byCondition={k: measure(v, usage) for k, v in sorted(conditions.items())},
        retries=chains, liveRecallRuns=recall, overall=measure(list(runs.values()), usage),
        note="Groups are not pooled samples. Overlapping durations do not measure elapsed time.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", type=Path, help="Reviewed JSON array of run evidence")
    parser.add_argument("--usage", type=Path, help="Reviewed JSON array of provider usage by run")
    args = parser.parse_args()
    try:
        raw = args.runs.read_bytes()
        runs = unique_runs(json.loads(raw))
        usage = usage_rows(json.loads(args.usage.read_text()) if args.usage else [], runs)
        report = compare(runs, usage)
    except (OSError, ValueError, KeyError, TypeError, InvalidOperation) as exc:
        parser.error(f"{type(exc).__name__}: {exc}")
    print(json.dumps(dict(input=hashlib.sha256(raw).hexdigest(), **report), indent=2))


if __name__ == "__main__":
    sys.exit(main())
