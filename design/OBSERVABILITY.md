# Investigating Atlas development performance

Run `just obs-up`, `just dev-graph-up`, then `just obs-sample`. Open [API health](http://127.0.0.1:13000/d/atlas-health), [agents](http://127.0.0.1:13000/d/atlas-agents), [graph](http://127.0.0.1:13000/d/atlas-graph) or [verification](http://127.0.0.1:13000/d/atlas-verification). [Stack settings and retention](DEVELOPMENT_STACK.md) cover ports and shutdown.

- In Docker Desktop set `OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318` and optionally `ATLAS_PYROSCOPE=http://host.docker.internal:14040` for the API. Supply `ATLAS_COMMIT=$(git rev-parse HEAD)` when building from a clean checkout. Missing build identity appears as unknown. Keep local port overrides aligned with the desktop deployment.
- For a development check use `ATLAS_WORK=T-127@4 ATLAS_OBSERVE=1 just verify --run scripts/verify.py` with the actual task revision. The same variables enable timing on `just trace FILE`. Supply `ATLAS_RUN=RUN-9` only with a known run. API requests can carry `X-Atlas-Work` with the same pinned form. IDs stay on traces and logs.
- Locate a latency change by route. Expand an HTTP log for its trace ID, task and commit. Inspect the trace phases in Tempo. Compare Pyroscope CPU for service `atlas-api` over that window, which samples the whole process. Check `just trace FILE` and Tasks before attributing cause or reusing a lesson.
- API metrics export about every minute. Build gauges are point-in-time summaries of retained sessions and Kubernetes deployment readiness. Refresh after activity. Missing data is unknown. Client tool outcomes are events, not reconstructed spans. Only explicitly reported retry counts and costs count. Use Tasks for decisions.

## Local agent access

Codex and Claude development sessions with authorized shell access can run `python3 -B scripts/grafana_mcp.py atlas_test --view health --minutes 15`. Use the assigned role. The same adapter serves MCP on stdio without `--view`. Supply the absolute script path and role in per-session settings only. No global registration. The role argument is a routing check on a trusted desktop.

For a dedicated development session with one eligible role, use one of these commands.

```sh
codex -c "$(python3 -B scripts/grafana_mcp.py atlas_test --config codex)"
claude --strict-mcp-config --mcp-config "$(python3 -B scripts/grafana_mcp.py atlas_test --config claude)"
```

Allowed roles are Engineer, Test, Orchestrator, Frontend and development Walkthrough. Never attach to Challenger or catalog chat. The single tool `atlas_signals` takes view (health, agents, graph or verification) and 1–60 minutes. It reads fixed dashboard queries as Viewer on loopback, returns last finite samples, identifiers and source links, and omits message bodies. Health returns up to ten tagged requests taking at least 50 ms. Check timestamps. Use Build and Tasks if unavailable.

## Escalation

Use focused Python and Go tests first. For collector changes run `python3 -B scripts/check_observability.py`. For latency or OTLP integration install OATs 0.11.0 on PATH (or under ~/.atlas-dev/oats-0.11.0) and run `just obs-check`. Allow a few minutes for first downloads, startup and export. The runner starts temporary PostgreSQL, API and LGTM 0.29.1, drives the local fixture in OATs remote mode and runs k6 1.6.1 against catalog, Contract Impact and Build. Five samples per endpoint with a 1.5 s P95 ceiling are a smoke check. Add `--faults` to verify the threshold and absent-metric detectors.

Run only through the wrapper. Upstream OATs Compose mode globally prunes unused networks. The wrapper removes its UUID project in a finally block. After a hard kill inspect the printed project name and use `docker compose -f dev/oats/compose.yaml -p EXACT_PROJECT down --volumes --rmi local` only for that fixture.
