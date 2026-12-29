# Storefront and desktop Challenger pilots

For T-23 use case `4` with the same commands below. The first pass gets
only the current scope and [observations](desktop.md). The second adds the
reviewed lesson as evidence. Compare results using the
[review criteria](../../design/ATLAS_AGENT_EVALUATION.md#desktop-review).

From the repository root with Python 3.11+, run the offline checks with
`python3 -B scripts/agent-evaluation/test_run.py`. These use local stand-ins for both CLIs.

Each command below makes one live, pinned synthetic assignment. Choose a fresh
output directory and record pass 1 for each client (`codex`, `claude`) and case
(1–3) before running pass 2. For example, for one pair use

```sh
out=$(mktemp -d)
python3 scripts/agent-evaluation/run.py codex 1 1 > "$out/codex-1-1.json"
python3 scripts/agent-evaluation/run.py codex 1 2 > "$out/codex-1-2.json"
```

Compare verdicts only for successful runs with matching case and scope hashes.
The scope hash covers the packet text after removing the example column. Keep
requested settings separate from observed values. A null value means unverified.
A nonzero exit leaves the review incomplete. The runner reads no prior output
and relies on the caller for ordering. Each fresh helper receives the same
question, selected case and product scope with its example column removed.
Pass 2 adds only the prepared lesson.

All previews are synthetic. Case 1 uses the terms from [okta.cjs](../../web/okta.cjs).
Cases 2 and 3 use a mutation rejected by [okta.test.cjs](../../web/okta.test.cjs).
Only case 3 adds a fictional verifier. No case establishes live enforcement.
