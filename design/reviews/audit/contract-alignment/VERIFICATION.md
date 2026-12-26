# Atlas alignment verification

## 1. Commercial Banking

The focused Go checks passed for Banking, Ledger obligations and provider validation. The isolated browser run passed Banking Impact, Map and provider journeys. Map comparisons covered all three scenarios at 1440, 1024 and 390 pixels. The isolated production test rejected missing providers, designated Integration and Messaging separately, then verified that P2 became eligible while P3 still required acceptance. No development selections changed.

The original [review](README.md) records the before state. Transaction Processing 1.1.0 adds explicit read and write requirements to the synthetic Banking and Transaction examples. Both sides use that pin. The P2 → P3 gate confirms four decisions and 13 unique paths, 12 → 14 implementations and technical bindings, 8 → 9 connections and 5 → 6 locations. The comparison test matched the field paths and declaring Contracts across all 20 original pairs.

[Logical requirements](after-bank-logical.png) · [Production prerequisites](after-bank-prerequisites.png) · [Decision review](after/decisions-1440.png) · [Topic impact](after/impact-390.png)

Recovery ingress, alternate recovery reads and successful failover still need independent evidence.

## 2. Contract authoring

The Go suite, focused concise-authoring and coverage tests, TypeScript and isolated Agreement browser checks passed. The latter exercised three widths and verified candidate evidence isolation. The Banking equivalence test round-tripped YAML, recomposed twice and matched all field paths, values and decision memberships. The independent Settlement Subscription Cutover draft adds a sixth Banking scenario with the same effective change as historical P4. One subscription property changes. The P3 baseline stays on settlement-v1.

Additional checks exercised a greenfield baseline, partial Ledger coverage, two local db IDs, renamed successors, stale predecessors, overlapping claims, missing recovery coverage, included requirements and scoped approvals. The original P3/P4 evidence split is tested on a copy of the published record. No external tests were executed.

## 3. Offerings and providers

The Go suite passed, followed by focused checks for managed recovery, fixed encryption, disabled readers, shared requirements, provider placement, alternate hosting and Banking. The [Orders candidate](../../../../api/explorer/orders-database.yaml) adds two comparisons. All 23 pairs matched the Architecture paths and declaring Contracts in the isolated stack. The proposals browser journey passed for both new choices at three widths, the original S3-based RDS proposal, the gateway, Batch and Fargate. Workflow branches and scope isolation passed.

The new Blueprint family defers Product selection to its two concrete children. [Hosting checks](HOSTING.md) record the external evidence still needed. All data remains synthetic.

## 4. Workbench

Start at Commercial Banking → Transaction Processing and follow the Ledger requirement. Turn off Connectivity while leaving resources visible. Open Roadmap → Changes → P2 → P3. Expand the four decisions to see their individual field paths and declaring Contracts. Follow the incorporated decision to S2 → S3. Return to Impact to distinguish direct clients from the possible Settlement consequence. Open Agreement to see which criteria still need evidence.

| Question | Design decision | Evidence |
|---|---|---|
| What changed? | Architecture, Roadmap and Impact share comparison fields. Open a decision for the source and before/after values. | [Desktop](after/decisions-1440.png) · [Mobile](after/decisions-390.png) |
| What depends on it? | Keep direct clients apart from downstream consequences and supporting infrastructure. | [Topic impact](after/impact-1024.png) · [Network evidence](after-network-1440.png) |
| Where did this value come from? | Definition contains the authored specification. Effective shows resolution and origins. Record includes identity and governance. Relationships exposes graph evidence. | [Private API](after/blueprint-1440.png) · [Provider](after/provider-390.png) |
| Can we select this design for production? | Preview exact provider pins and missing requirements independently from architecture validity. | [Production preview](after/production-1024.png) |

The comparison replay checked field paths and authorship across all 23 transitions, including Impact and the keyboard drill-down for Banking. Responsive checks covered 1,117 routes per width at 1440, 1024 and 390 pixels. The first integration pass caught stale assertions for Blueprint identity and incorporated state labels. The revised checks verify record identity separately from the authored specification and match each dependency's owner, revision and state.

### Fixture boundaries

Use a fresh Compose project to reproduce the review. The synthetic Banking fixture now points to Transaction Processing 1.1.0 on both sides of the comparison. Some existing synthetic definitions received interface metadata and updated pins under their existing keys. Historical selection URLs are retained. Existing development databases have not been migrated. Contract acceptance, failure recovery, measured database lag, replay and restricted-data controls still require external evidence. The tests verify Atlas interpretation and validation only.

### Final gate

| Check | Observed result |
|---|---|
| `just test` | Passed Go vet and TypeScript |
| `just test-blueprints` | Passed review writes, stale edits, revision isolation, restart and persisted graph checks |
| `just e2e` | Passed the full isolated Go and browser suites followed by concurrent production promotion checks. All 3,351 responsive route checks reported zero layout issues. |
| Banking scenarios | Five platform map options include the independent Settlement cutover and the historical group change. The sixth comparison is the incorporated Application transition. The map test now checks the exact additional option pin. |

The disposable integration projects were torn down. A separate local preview uses `COMPOSE_PROJECT_NAME=atlas-alignment-preview PORT=18082 just up`. Open [Banking P2 → P3](http://localhost:18082/#entities/Contracts/banking/2.0.0/Architecture/Difference/p3/from:p2) or [Orders alternatives](http://localhost:18082/#entities/Contracts/orders-database/0.1.0/Architecture/Difference/aurora/from:S2). Stop the preview with `COMPOSE_PROJECT_NAME=atlas-alignment-preview PORT=18082 just down`.
