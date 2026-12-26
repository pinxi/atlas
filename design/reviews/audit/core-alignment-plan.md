# Atlas core alignment implementation plan

**Status — Implemented.** See [verification](#verification). This is the follow-up to the [core model review](core-alignment.md). Work through the phases in order. Reproduce each defect with a focused check, make the smallest correction, then record the result before advancing.

| Phase | Question a reviewer should be able to answer | Exit condition |
|---|---|---|
| 1. Architectural consistency | What exists, what changed and who is affected? | The same pinned state yields the same facts in the API, graph, preview and workbench. |
| 2. Contract completeness | What are we agreeing to change or preserve, and how will we know? | Every active transition example has a traceable outcome. Baselines stay lightweight and history stays readable. |
| 3. Interface simplification | Can I follow a decision to its evidence and back? | The selected revision, state, change and evidence survive navigation with fewer controls and requests. |

Keep the [eight managed kinds](../../../EIGHT_ENTITY_PLAN.md) and existing relationships. Applications describe logical responsibilities. Products provide technical capabilities. Blueprints implement a reusable subset and define interfaces and allowed settings. Only a Contract selects implementations and values for a particular state. PostgreSQL records remain authoritative and the graph remains rebuildable. Reuse the existing resolvers, perspectives and tests.

| Review section | Work items |
|---|---|
| [Fix first](core-alignment.md#fix-first) | A1 connectivity, A4–A5 differences and impact, A3 direct exchanges, I1–I2 selection and evidence |
| [Clarify the records](core-alignment.md#clarify-the-records) | C4 agreements, C2 logical roles, A6 capability evidence, C3 payment decisions, C1 historical revisions |
| [Reduce duplication](core-alignment.md#reduce-duplication) | I3 Blueprint coverage, I1 and I4 navigation, I5 requests, A2 Contract identity |

## 1. Architectural consistency

**Start with A1 as a small, independently verifiable change.** Compare [Commercial Banking P2](http://localhost:18081/api/entities/Contract/banking/1.0.0/states/p2/effective) with its [production preview](http://localhost:18081/api/entities/Contract/banking/1.0.0/production?state=p2). Filter the preview to Banking because it also retains Orders pins. The review found five connections where the state had eight. Use Operations Portal S1 as the inverse case.

| ID | Implementation | Proof |
|---|---|---|
| A1 | Resolve connectivity after composing selected responsibilities, including partial overlays. Pass bindings and connections separately through the Explorer adapter. Render protocol, port, authentication and origin from the resolved facts. | P2 restores both Transaction Ledger paths and the Settlement Ledger path. Both MSK clients show IAM, TLS and port 9098. P3 adds the recovery writer path, giving nine connections. A P3-only port override leaves P2 intact. Operations S1 shows Staff Console → Customer Lookup as **Binding only**, with zero network connections. |
| A2 | Resolve application membership from each included Contract revision and state's application pins. Keep the defining Contract identity separate from its subjects. | A differently named Contract and a Contract covering two applications open the correct records. Banking P3 replaces Transaction S2 with S3 once. Unchanged applications keep their pins. |
| A3 | Include `direct` exchanges in comparison and scoped relationships, keyed by performer, verb and exact Information Object revision. Use the declaring state for scope even when both endpoints are external. | Ecommerce P3 adds Billing API `CONSUMES` Order Created. An exchange-only edit appears without infrastructure changes. Reporting's direct → workflow change preserves evidence and counts one consumer. |
| A4 | Compare effective values by stable responsibility once. Feed the same differences to Roadmap, Architecture and Impact. Ignore presentation and origin-only noise. Show inherited settings under implementation details. | Banking P2 → P3 retains four decisions. Group the recovery writer connection with its binding. Every changed field belongs to exactly one decision, fixing the 23-of-24 mismatch without hardcoding a total. |
| A5 | Attribute changes using pinned origins. Assess direct exposure from changed bindings and representations. Keep downstream possibilities and supporting infrastructure distinct. | Both recovery realizations stay platform changes under every filter. The primary ledger change stays incorporated from Transaction S2 → S3. The scenario checks below agree in List and Graph. |
| A6 | Validate each Blueprint `through` reference against the effective contribution's Product `provides` or included Blueprint `implements` evidence. Flag missing evidence separately from a contradiction. | Reject Regional HA claiming Auto Scaling through Aurora. Accept Compute's supported Auto Scaling contribution. A Blueprint gains no unrelated Product capabilities. |

### Scenario checks

| Comparison | Expected evidence |
|---|---|
| Banking P2 → P3, primary change | Event Publisher reads the changed primary ledger. Settlement Processing is potentially affected through Transaction Completed. |
| Same comparison, recovery alone | Event Publisher still reads the primary. Show potential exposure only. Keep replication in Bindings. Leave undeclared recovery ingress and reader paths visible as gaps. |
| Banking P3 → P4 alternative | Only the Settlement consumer group changes. The publisher remains unchanged. |
| Separate MSK proposal based on P3 | The topic changes from 12 to 24 partitions. Both clients are affected. Shared MSK supports the exchange. |
| Ecommerce P2 → P3 | Platform payment and event changes remain distinct from incorporated Orders S2 → S3. Billing retains S1 while its API receives the integration change. |

**Phase gate.** Extend [connectivity](../../../api/explorer/connectivity_test.go), [production](../../../api/explorer/production_test.go), [Roadmap](../../../api/explorer/roadmap_test.go) and [Ecommerce](../../../api/explorer/ecommerce_test.go) checks. Compare endpoint identities, state scope, properties and evidence across representations. Exercise the Banking and Ecommerce map and Impact checks with changed fixture values to catch hardcoded labels. Update the [architecture notes](../../../ARCHITECTURE_CONTRACTS.md) to match verified derivations.

## 2. Contract completeness

Use the two Orders revisions as examples for the four missing agreements. Keep scope to objective, affected business capabilities with intent, and exclusions. Derive coverage from state boundaries and pins. Reuse the existing [agreement validation](../../../api/explorer/agreement.go) and [external evidence fields](../../../api/explorer/contract_governance.go).

| ID | Implementation | Proof |
|---|---|---|
| C1 | Protect historical revisions in production preview and on the write path. Explain the reason a superseded revision cannot be promoted. Move the concurrency test to an active, accepted partial fixture in an isolated store. | Orders modernization 0.9.0 still opens and previews. A promotion attempt leaves pins and history untouched. Two competing valid requests produce one success and one HTTP 409. |
| C2 | Describe Transaction API and Event Publisher as “Accept transactions” and “Publish committed transactions”. Rename the private listener pattern **Gateway-backed API** while retaining its ID. Keep Apigee, MSK and `transaction-v1` selections in the Contract. | Transaction Record binds logically to Transaction Ledger, parallel to Order Record → Order Ledger. Its authoritative and recovery representations resolve only in the relevant Contract states. Existing links still work. |
| C3 | Model Orders receiving Payment Decision once before branching in a new Place Order revision. Pin it only where the cross-application workflow applies. | Approved orders persist once. Declined orders consume the decision and reject without persisting. Invalid orders skip Billing. Prior workflow pins still explain their original behavior. |
| C4 | Identify transitions from their states so omitting `scope` cannot bypass completeness checks. Flag incomplete drafts. Require complete clauses when submitting a transition. Keep baselines and previously stored revisions readable. | All six active transition examples link a mapping to a requirement and measurable criterion. Each criterion has an acceptance authority and evidence requirement, directly or through a test. Reject broken references. |

### Minimum agreement content for the four gaps

| Contract | Business intent | Proposed acceptance condition |
|---|---|---|
| Transaction Ledger Modernization | Preserve Transaction Processing during the ledger move. | In S3 the Transaction API writes to the primary writer and Event Publisher reads from the primary reader. Neither path selects the old database. |
| Commercial Banking Modernization and Recovery | Preserve Transaction Processing and Settlement Processing while adding recovery capacity. | P3 incorporates Transaction S3 once, adds the recovery writer and replication binding, and retains both clients on `transactions`. Failover readiness remains unverified pending external evidence. |
| Ecommerce Platform Modernization | Change Order Processing to include payment authorization. Preserve Billing's Payment Processing capability. | Approved and declined payment paths produce the expected outcomes. Only approved orders persist. Billing stays on S1 and consumes Order Created in P3. |
| Transaction Completed Topic Scaling | Preserve transaction publishing and settlement consumption as capacity increases. | Only `partitions` changes from 12 to 24. Preserve topic `transactions` and group `settlement-v1`. Require external evidence of successful publish and consume. |

**Phase gate.** Validate the fresh [synthetic catalog](../../../api/explorer/atlas.json), YAML round trips, clause references, all three payment branches and promotion rejection. Exercise `agreement-check.cjs` and `workflow-check.cjs`. Recheck Phase 1 scenarios after changing pins. Preserve stored revisions and development volumes. Record required evidence separately from actual results. Leave unconfirmed owners visible and external approvals, assessments and deployment outside Atlas.

## 3. Interface simplification

Give each perspective one job. **Roadmap** explains composition and transitions. **Architecture** compares the selected states. **Impact** explains who is affected. **Agreement** states obligations. The **Inspector** shows evidence for the current selection.

| ID | Implementation | Proof |
|---|---|---|
| I1 | Honor explicit state links before production defaults. Show the actual comparison pair. Route **Open agreement** directly to Agreement. Distinguish **Catalog current**, **Selected state** and **Desired production**. | Orders P1 opens with S1 as the source even when production is S2. Back, refresh and copied links preserve the choice. Proposals and alternatives stay separate. |
| I2 | Resolve Inspector Record from the selected node first. For embedded nodes, show the owning revision and local path. In Data Explorer derive labels from target kind and show `includes`, `basedOn`, `direct` or derivation evidence as appropriate. | On Banking P2 select Transaction Processing, then Transaction Completed, then clear. Record follows Application → Information Object → Platform. Graph and Schema point to the correct fields and origins. |
| I3 | Include Shared MSK, Shared cache and Shared Apigee in the Blueprint directory using existing record pages. Resolve inheritance and impact shortcuts from actual parents and consumers. | All 23 reviewed revisions are reachable. Regional HA with Recovery shows Regional HA 1.1.2 as its parent. Unrelated patterns never send the reviewer to Orders by default. |
| I4 | Keep the scenario and change groups visible on mobile. Collapse secondary Impact options into one **Filters** control with an active summary. | At 390 px wide, show the first affected node without scrolling. Compare against the previous 645 px of controls above the graph. Filters survive switching List/Graph and returning from detail. |
| I5 | Reuse the startup entity list in record detail. Fetch YAML when opened and refresh affected data after a save. | Repeat the fresh Banking Contract load. Compare against ten requests and 1.34 MB decoded. Fetch the 389 KB list once, verify lazy YAML and read back a draft edit without stale data. |

**Phase gate.** Extend the existing navigation, inspector, Data Explorer and Blueprint browser checks. Replay all four Ecommerce and three Banking journeys through Roadmap → Contract → Impact and back. Check All changes, Functional, Bindings and Connectivity at 1440, 1024 and 390 px. Capture the corrected mobile screen and request counts.

## Completion

Run `just test`, `just e2e` and `just test-blueprints` using the [existing recipes](../../../justfile). Keep writes and rebuilds in disposable projects. Record the checks run, failures, fixes and remaining limitations beside this plan. The [review's test results](core-alignment.md#verification) are the baseline. Each phase needs fresh evidence for its own exit condition.

## Verification

| Phase | Results |
|---|---|
| Architectural consistency | The new preview regression initially returned five Banking paths in both states. It now verifies eight in P2 and nine in P3, including IAM and TLS on both MSK paths. Operations S1 retains one binding and no connections. Go and browser tests cover renamed and combined Contracts, isolated exchanges, change grouping, origin filters and potential recovery exposure. |
| Contract completeness | Six active transitions round-trip through YAML and pass submission checks. Place Order 2.1.0 receives the Billing decision once. P1 and P2 preserve standalone behavior. The superseded partial revision rejects promotion. Two concurrent attempts on an isolated active copy yielded one success and one HTTP 409. |
| Interface simplification | Orders P1 retains S1 through navigation. Banking Record follows selection. All 23 Blueprint revisions are accessible. The Banking Contract opened with seven API requests and about 0.97 MB decoded, down from ten and 1.34 MB in the review. YAML loaded on demand. |

At 390 × 844 the Banking Impact graph starts at 523 px, up from 645 px. Both recovery implementations fit in the initial view. See [collapsed filters](impact-mobile-collapsed.png) and [expanded filters](impact-mobile-open.png).

All three recipes passed. The first end-to-end run encountered a Chromium launch crash. The browser container now runs with an init process and the complete rerun passed. The Ecommerce review check verifies the displayed difference count against the rows and checks for one Billing consumption of Order Created.

The responsive sweep reported zero issues on 658 routes at each of 1440, 1024 and 390 px. The restart and projection check verified 115 records, 528 nodes and 1,885 relationships. Results describe the synthetic catalog. External approvals, deployed connectivity and failover remain outside this verification.
