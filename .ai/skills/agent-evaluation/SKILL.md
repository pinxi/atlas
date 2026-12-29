---
name: agent-evaluation
description: Check synthetic Atlas role cases offline or run specifically authorized evidence reviews in Codex or Claude Code.
---

Use Python 3.11+ at the repository root. Read design/ATLAS_AGENT_EVALUATION.md as the evaluator. Keep it out of reviewer packets.

1. Run `just agent-evaluate ROLE` for one role or `just agents-evaluate` for both clients offline. Select `--case desktop` for the independent Product and Challenger desktop review. Use `just test-agents` for local controls.
2. Only with explicit authorization for the client and selected cases, append `--live codex` or `--live claude`. A suite runs nine evidence calls per client. Native operations require separate execution evidence. Leave them unverified.
3. Keep the first decisions separate. Only for a requested second Challenger comparison after recording all blind decisions, use `just agent-evaluate challenger --case desktop --informed --live CLIENT` or select packet 1, 2 or 3.
4. Compare input revisions and review the answer against the rubric. Report each decision, evidence and responsible owner. Distinguish missing settings, incomplete runs and incorrect answers. Count only completed authorized calls as live coverage. Keep sanitized findings and hashes, discard raw output. Never edit Tasks, lessons, principles or the catalog as part of evaluation.
