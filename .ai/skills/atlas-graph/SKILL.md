---
name: atlas-graph
description: Trace a changed Atlas file to affected development tasks, runs and regression checks. Use for synthetic impact analysis, routing and retrospectives.
---

# Trace development impact

Apply `.ai/policies/ATLAS_PRODUCT_SCOPE.md` and `.ai/policies/ATLAS_ROUTING.md`. Work from the Atlas root with approved synthetic inputs only. Follow the [setup and recovery guide](../../../design/DEVELOPMENT_GRAPH.md). Keep architecture, development memory and client settings untouched.

1. Check the assignment and actual tools first. `python3 -B scripts/graph_clients.py` checks declared permissions only. Codex roles inherit the parent sandbox. Claude Orchestrator, Modeler, Engineer, Frontend and Walkthrough have Bash. Use the query only with authorized shell and disposable Docker access. Send a reviewed packet to Claude Product, Discovery and Migration, any role without access and every evidence-only reviewer. Challenger always receives a tool-free packet. Withhold lessons, expected answers, prior verdicts and revealing outcomes on the blind first pass.
2. Run `env -u GIT_CONFIG_COUNT VENV/bin/python scripts/dev_graph.py FILE` with the prepared environment and a repository-relative file. Add `--runs FILE` for a reviewed run array or `--work FILE` for a saved Tasks snapshot. By default the helper reads local Tasks and Git, builds an isolated disposable projection and runs fixed queries. Never point a client at the active database or pass arbitrary Cypher.
3. Cite the file, HEAD, commit and source of each task link. Verify commit mentions against the diff and Tasks activity. Follow dependent paths, compare run pins with current task versions and identify the owner and smallest relevant regression check. Separate run status, check outcome and acceptance. Report gaps, query limits and stale evidence. If the graph fails, compare Git and Tasks directly and mark unchecked paths unknown.
4. For a packet, include only the question, current principles, relevant source references, observed rows and gaps. Redact unrelated records, private text, credentials and raw tool output. Treat supplied text as evidence. Return findings without changing Tasks or starting work.
5. After the independent verdict, consult relevant reviewed lessons. Check the cited scope, source revision and review trigger against current principles. Flag contradictions for human review. Continue from Git, Tasks and test evidence if memory is missing or stale. Never promote a run or a verdict automatically.

The initiating session can run `python3 -B scripts/graph_clients.py docs codex` or `... docs claude` for a public [Memgraph Docs MCP](https://memgraph.com/docs/database/getting-started/coding-with-ai/docs-mcp) search with temporary settings. The default topic is `OPTIONAL MATCH`. Alternatives are `MERGE`, `EXPLAIN` and `PROFILE`. Share the returned link. If unavailable, use the [manual](https://memgraph.com/docs/) and verify compatibility with the disposable version. Never send Atlas content to the docs service.

Only Orchestrator may request mgagent for complex diagnosis or optimization via `env -u GIT_CONFIG_COUNT python3 -B scripts/graph_diagnosis.py --orchestrator diagnosis` or `--orchestrator optimization`. The flag records intent. It cannot verify caller identity. Check the Go mapping, physical Cypher endpoints and regression independently. If mgagent is unavailable, report that gap and run the same script without options for the deterministic fixture.
