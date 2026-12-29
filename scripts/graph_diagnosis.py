"""Reproduce a synthetic projection fault. Only the orchestrator requests mgagent."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from disposable_memgraph import disposable

API = Path(__file__).resolve().parents[1] / "api"
SOURCE = API / "explorer/decision_projection.go"
CREATE = 'CREATE (a)-[r:` + rel + `]->(b)'
REVERSED = 'CREATE (b)-[r:` + rel + `]->(a)'
QUERY = "MATCH (a:AtlasDecision)-[r]->(b:AtlasDecision) RETURN a.id, type(r), b.id, r.details"

# Go's build overlay adds this test and (for the negative control only) swaps
# the CREATE endpoints in a private copy. No test flags or files in the app.
REGRESSION = r'''package main

import (
    "context"
    "os"
    "testing"

    "github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

func TestSyntheticDirection(t *testing.T) {
    const platform, app = "Platform/demo", "Application/shop"
    rev := decisionRevision{Sequence: 1, Current: architecture{Records: map[string]doc{
        platform: {"kind": "Platform", "id": "demo", "specification": doc{"includes": []any{app}}},
        app: {"kind": "Application", "id": "shop", "specification": doc{}},
    }}}
    edges := decisionEdges(rev.Current)
    if len(edges) != 1 || edges[0]["from"] != platform || edges[0]["to"] != app || edges[0]["type"] != "INCLUDES" {
        t.Fatalf("unexpected Go edges %v", edges)
    }
    response := explorerResponse([]decisionRevision{rev}, "2026-01-01")
    if response["sequence"] != rev.Sequence || string(raw(response["edges"])) != string(raw(edges)) {
        t.Fatalf("unexpected API edges %v", response["edges"])
    }
    ctx := context.Background()
    driver, err := neo4j.NewDriverWithContext(os.Getenv("ATLAS_TEST_BOLT"), neo4j.NoAuth())
    if err != nil { t.Fatal(err) }
    defer driver.Close(ctx)
    store := atlasStore{graph: driver}
    if err := store.projectDecision(ctx, rev); err != nil { t.Fatal(err) }
    session := driver.NewSession(ctx, neo4j.SessionConfig{})
    defer session.Close(ctx)
    result, err := session.Run(ctx, "@QUERY@", nil)
    if err != nil { t.Fatal(err) }
    row, err := result.Single(ctx)
    if err != nil { t.Fatal(err) }
    from, rel, to, details := row.Values[0], row.Values[1], row.Values[2], row.Values[3]
    if rel != "INCLUDES" || details != string(raw(edges[0])) {
        t.Fatalf("unexpected type or details %v", row.Values)
    }
    t.Logf("Go %s, Cypher %s -[%s]-> %s", details, from, rel, to)
    if from != platform || to != app {
        t.Fatalf("wrong direction: %s -> %s", from, to)
    }
}
'''.replace("@QUERY@", QUERY)


def regression(url, faulty):
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        test = tmp / "direction_test.go"
        test.write_text(REGRESSION)
        files = {str(SOURCE.with_name(test.name)): str(test)}
        if faulty:
            source = SOURCE.read_text()
            if source.count(CREATE) != 1:
                raise RuntimeError("Review the projection CREATE before injecting the fault")
            mutated = tmp / SOURCE.name
            mutated.write_text(source.replace(CREATE, REVERSED))
            files[str(SOURCE)] = str(mutated)
        overlay = tmp / "overlay.json"
        overlay.write_text(json.dumps({"Replace": files}))
        result = subprocess.run(
            ["go", "-C", API, "test", "-overlay", overlay, "-count=1", "-v",
             "-run", "^TestSyntheticDirection$", "./explorer"],
            env=dict(os.environ, ATLAS_TEST_BOLT=url), text=True, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, timeout=120)
        print(result.stdout, end="", flush=True)
        if faulty:
            if result.returncode != 1 or "wrong direction: Application/shop -> Platform/demo" not in result.stdout:
                raise RuntimeError("Expected only the seeded endpoint reversal")
        elif result.returncode or "--- PASS: TestSyntheticDirection" not in result.stdout:
            raise RuntimeError("Unmodified Atlas projection failed the regression")
        return next(line.split(": Go ", 1)[1] for line in result.stdout.splitlines()
                    if ": Go " in line and ", Cypher " in line)


def specialist(cid, mode, model, row):
    if mode == "diagnosis":
        prompt = ("Translate the authoritative Go edge into a single Cypher statement. "
                  "Use only this evidence. Do not call tools or execute queries.\n"
                  f"Observed Go {row}. The physical Cypher row is invalid.\n"
                  "Variable a is Platform/demo. Variable b is Application/shop.\n"
                  "Use this exact template: CREATE (SOURCE)-[r:INCLUDES]->(TARGET)\n"
                  "Replace SOURCE with the variable for Go from and TARGET with the "
                  "variable for Go to. Use a and b once each. Return only the statement "
                  "on one line without explanation, markdown or semicolon.")
    else:
        prompt = (f"Synthetic Atlas, sequence 1. Use only read queries. Query: {QUERY}. "
                  f"Observed Go {row}. Cite rows and uncertainties. "
                  "Use EXPLAIN on the lookup by a.id='Platform/demo'. Report observed "
                  "operators and suggest an optimization to benchmark. Do not change indexes.")
    args = ["docker", "exec", "-w", "/tmp", "-e", "MGAGENT_HOME=/tmp/diagnosis"]
    if model:
        # A literal dummy value selects the OpenAI transport for a keyless
        # local llama-server. Never import provider settings from the host.
        args += ["-e", "OPENAI_BASE_URL=http://host.docker.internal:18097/v1",
                 "-e", "OPENAI_API_KEY=local"]
    args += [cid, "mgagent", "--no-sync", "--telemetry-enabled", "false",
             "-c", "bolt://127.0.0.1:7687"]
    if model:
        args += ["-m", model]
    try:
        response = subprocess.run([*args, "-p", prompt], capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        print("mgagent timed out. Continuing with deterministic verification.")
        return False
    if response.returncode or not response.stdout.strip():
        print(f"mgagent unavailable or incomplete (exit {response.returncode}). "
              "Continuing with deterministic verification.")
        return False
    print("mgagent advisory output for orchestrator review:", response.stdout)
    if mode == "diagnosis" and response.stdout.strip() != CREATE.replace("` + rel + `", "INCLUDES"):
        print("Rejected mgagent response. Expected the exact corrected CREATE statement.")
        return False
    return True


def check(mode=None, model=None):
    completed = True
    print("api/explorer/decisions.go decisionEdges -> decision_projection.go projectDecision ->", QUERY)
    # The head check can reuse an equal sequence, count and fingerprint.
    # Never mistake re-reading the faulty graph for testing a clean rebuild.
    with disposable() as (url, cid):
        row = regression(url, faulty=True)
        if mode == "diagnosis":
            completed = specialist(cid, mode, model, row)
    with disposable() as (url, cid):
        row = regression(url, faulty=False)
        if mode == "optimization":
            completed = specialist(cid, mode, model, row)
    print("PASS seeded reversal detected and clean rebuild verified. Both fixtures removed.")
    if mode == "diagnosis" and completed:
        print("PASS mgagent correction matches Go CREATE and the verified physical direction.")
    return 0 if completed else 2


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orchestrator", choices=("diagnosis", "optimization"),
                        help="explicit specialist request for this disposable fixture only")
    parser.add_argument("--llama-model", help="approved keyless llama-server on Docker Desktop host port 18097")
    args = parser.parse_args()
    if args.llama_model and not args.orchestrator:
        parser.error("--llama-model requires --orchestrator")
    raise SystemExit(check(args.orchestrator, args.llama_model))
