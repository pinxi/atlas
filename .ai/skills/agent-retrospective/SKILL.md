---
name: agent-retrospective
description: Group repeat failures from reviewed Atlas agent runs, propose a regression case and link the evidence to one Development task. Use for retrospectives and to compare recorded runs.
---

# Run a retrospective

Apply `.ai/policies/ATLAS_PRODUCT_SCOPE.md`. Work from the Atlas root with reviewed synthetic [run extracts](../../../design/DEVELOPMENT_GRAPH.md#trace-a-file). Use the prepared Python environment as `VENV`. The graph is disposable. Nothing here edits roles, skills, routing, principles or lessons.

1. Review each failed check against its source before giving it a `cause`. Leave the cause out when it is uncertain. Give an observation a `principle` only when it changes that principle's assumption, such as proposed hosting or multiple users.
2. Preview with `just agents-retrospective RUNS.json`. Set `ATLAS_PYTHON=VENV/bin/python`.
3. Read the findings.
   - **Repeat failure** means the same client, case and reviewed cause in two or more separate calls, each traced to a task revision and a commit. A replayed or refiled call counts once, and a run without a start time cannot prove a repeat. T-23 v6 is one observation however often it is cited.
   - **Possible repeat** needs a cause or a missing link first. A missing link is unknown, not a pass.
   - **Incomplete runs** never answered. **Unreviewed runs** answered but have no verdict. Neither is a failure or a pass.
   - **Failed without checks** needs a reviewed check before it can join a cluster.
   - **Human review** lists a changed assumption, even the first time and even if a later note corrects it. Take the current wording, the change and the evidence to Product, then to the user. Keep the current rule.
4. Check open Development tasks for the same need. To save one repeat failure, rerun with `--record KEY`, or `--record KEY --task T-N` to use an existing task. Rerunning finds the task by its `retro:KEY` reference and writes only new evidence. A closed task needs a decision to reopen it.
5. Hand the task to Challenger and Product before any change. Recording a task approves nothing.

Compare runs with `just agents-measure RUNS.json`, adding `--usage USAGE.json` for provider-reported tokens and charges. Apply the [measure definitions](../../../design/ATLAS_AGENT_MEASURES.md). Report sample sizes and unknowns with every rate, and use the duration of returned calls to compare latency.
