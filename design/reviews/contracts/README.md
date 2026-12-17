# Contract workbench review

The [earlier diagram](contract-map1440.png) repeated the same implementation for each connection. The [first comparison pass](comparison-pass1.png) also repeated product and configuration details when hosting stayed unchanged. The revised comparison pairs each logical responsibility with its current and proposed implementation. The diagram draws each responsibility once and marks changed connections. [Diagram exploration](diagram-pass1.png) shows the layout with both layers enabled.

Orders v1.1.0 compares production from Orders v1.0.0 Hybrid S2 with Regional HA S3. The frozen baseline remains S1. The source picker also supports other contract states. Where production coverage is incomplete, the view explicitly identifies the agreed baseline. Review changes groups differences for the chosen pair. Reporting exposes the database binding change and M04 acceptance links. Orders API is affected because the connection changes while Private API stays at v1.0.0.

| Screen | Desktop | Tablet | Mobile |
|---|---|---|---|
| Linked Platform roadmap | [1440](linked-roadmap1440.png) | [1024](linked-roadmap1024.png) | [390](linked-roadmap390.png) |
| Application agreements | [1440](linked-orders1440.png) | [1024](linked-orders1024.png) | [390](linked-orders390.png) |
| Current and plan | [1440](comparison1440.png) | [1024](comparison1024.png) | [390](comparison390.png) |
| Unified diagram | [1440](diagram1440.png) | [1024](diagram1024.png) | [390](diagram390.png) |
| Reporting inspector | [1440](reporting1440.png) | [1024](reporting1024.png) | [390](reporting390.png) |
| Review changes | [1440](review1440.png) | [1024](review1024.png) | [390](review390.png) |
| Required evidence | [1440](traceability1440.png) | [1024](traceability1024.png) | [390](traceability390.png) |
| Blueprint consumer graph | [1440](linked-impact1440.png) | [1024](linked-impact1024.png) | [390](linked-impact390.png) |

## Navigation decisions

- Group the roadmap by agreement or application. Filter against the selected platform's pinned member revisions. Alternatives remain separate from ordered stages. The viewing label marks diagram context, while production comes from the designation ledger.
- The application Contracts tab also supports component filtering through the inspector. A partial contract can depend on Orders API without selecting its hosting.
- Consumers group by exact contract revision. Expand a graph node to inspect state, component and dependency path. List mode and filters use the same results. Direct Product capabilities are not automatically exposed by a pattern.
- Architecture, Agreement and Impact are the primary Contract views. Agreement contains collapsed Acceptance, Governance and History previews. Specification provides draft editing. The inspector shows the same authored content under Definition and the complete YAML under Record. Dependencies has List and Graph controls. [Impact](impact-plan.png) traces the selected comparison through responsibilities, representations, workflow steps, capabilities, applications and platforms. Summary, List and Graph share filters. [Commercial Banking](bank-downstream.png) follows versioned information exchanges across contract boundaries. Downstream exposure is enabled by default. Related contracts resolve through active production selections and otherwise use agreed baselines from current revisions. Shared endpoints provide context unless their own configuration changes. Optional upstream producers do not trigger downstream traversal. [Browser checks](../../../web/banking-impact-check.cjs) cover the ledger replacement, simulated broker partition change, consumer group change and production precedence. [Orders dependencies](dependency-panel.png) defaults to the target state and supports all states. Existing secondary views retain deep links. Explicit diagram URLs remain available to saved walkthroughs.
- Retain resource overlays for Banking. The retired Shared resources directory forwards to Products. Components and subsystems remain searchable off the rail.

## Checks

[Linked navigation](../../../web/links-check.cjs), [consumer impact](../../../web/impact-check.cjs), [contract workbench](../../../web/agreement-check.cjs), [target](../../../web/target-check.cjs) and [four journeys](../../../web/eight-check.cjs) run at 1440, 1024 and 390 pixels in the isolated e2e recipe. See [authoring](../../../ARCHITECTURE_CONTRACTS.md) for the boundary of the compact resolver.
