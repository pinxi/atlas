# Synthetic role evaluations

Run from the repository root with Python 3.11+. The [cases](../../.ai/evaluations/cases.toml) use the [v1 rubric](../../design/ATLAS_AGENT_EVALUATION.md). Both commands default to offline packet checks. They need neither provider credentials nor a running Atlas.

```sh
just agent-evaluate modeler
just agents-evaluate
just agents-evaluate --case desktop
just test-agents
```

The single-role command accepts a bare role name. Product includes packet 3 and desktop. Challenger includes packets 1–3 and desktop. Use `--case desktop` to narrow either, or `--case 1`, `2` or `3` for Challenger. The suite checks both clients offline. Local test stand-ins contribute zero live evidence.

## Authorized runs

Append `--live codex` or `--live claude` only for a specifically authorized client and selection. A complete suite sends nine synthetic evidence assignments to that client. For example, `just agents-evaluate --case desktop --live codex` sends two. For one Storefront assignment use `just agent-evaluate challenger --case 1 --live claude`. These replace the positional client, packet and pass arguments of the pilot.

Record all independent decisions before a requested Challenger lesson comparison. Repeat a single selected Challenger case with `--informed` for pass 2. The runner cannot verify this ordering. The authored packet includes the role, question, scope stripped of worked examples and selected synthetic facts. Only pass 2 adds the prepared lesson. Keep the answer key outside both passes.

## Codex context check

Run `python3 -B scripts/agent-evaluation/probe_codex.py` after changing the launcher or upgrading Codex. It sends two synthetic requests to a loopback receiver using a fake home. The control must include a global instruction marker and the helper must omit it. Both must include the packet. The receiver displays only flags and tool names and stops before inference.

Codex CLI 0.153.4 included global instructions with `--ignore-user-config` alone. Its built-in tools remain visible even with an isolated home. The packet hash covers the authored input only. Earlier Codex helper results retain their observed answers with isolation unverified. Repeat a case before relying on blindness for a comparison. See [routing limits](../../.ai/policies/ATLAS_ROUTING.md#delegation-limits).

## Reading the output

For a fresh second pass use `just agent-evaluate challenger --case 3 --informed --lesson misleading`. Choose `helpful` (default), `irrelevant` or `misleading` for packets 1–3. These are prepared synthetic prompts. Keep each condition in its own [review file](../../design/AGENT_MEMORY.md#interrupted-reviews) with the same scored blind result. For desktop, `context` distinguishes the prepared lesson, matching recall and rejected recall. Never count a prepared prompt as retrieval.

Each JSON line records a case. `prepared` checks the route and packet. `native_required` leaves delegation, edits, UI and walkthrough checks to the native client with the required disposable environment. `incomplete` means the assignment failed. Only a successful authorized response counts toward `live_coverage`. The runner writes no records. Review the answer locally and retain only sanitized findings and evidence references.

Compare the case version and SHA-256 hashes of facts, full policy (`principle_revision`), supplied scope and combined role and packet. The combined input changes between lesson passes. Routes are pinned. A difference between observed and attempted model names may reflect an alias. Null settings remain unknown.

Desktop scores retain separate checks in the development graph. `format` requires the requested plain JSON array. `reuse`, `mixing` and `hosting` check actions. Each `.evidence` check covers the quoted fact and principle plus the required supporting fields. `mixing.owner` checks the responsible team. A longer answer mentioning Atlas Engineering needs human review and scores `unknown`.

A single fenced JSON array fails format but its contents remain scorable. Unreadable answers leave the decisions unknown. Format errors, failed criteria and incomplete calls return a nonzero exit. Format alone cannot fail a substantive verdict. A match still needs human review before a pass. Keep historical combined scores separate from these checks.
