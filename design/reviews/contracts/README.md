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
- Architecture, Agreement and Impact are the primary Contract views. Agreement contains collapsed Acceptance, Governance and History previews. Specification provides draft editing. The inspector shows the same authored content under Definition and the complete YAML under Record. Dependencies has List and Graph controls. [Impact](impact-plan.png) traces the selected comparison through responsibilities, representations, workflow steps, capabilities, applications and platforms. Summary, List and Graph share filters. [Commercial Banking](bank-downstream.png) follows versioned information exchanges across contract boundaries. Downstream exposure is enabled by default. Related contracts resolve through active production selections and otherwise use agreed baselines from current revisions. Shared endpoints provide context unless their own configuration changes. Optional upstream producers do not trigger downstream traversal. [Browser checks](../../../web/banking-impact-check.cjs) cover the ledger replacement, topic partition change, consumer group change and production precedence. [Orders dependencies](dependency-panel.png) defaults to the target state and supports all states. Existing secondary views retain deep links. Explicit diagram URLs remain available to saved walkthroughs.
- Retain resource overlays for Banking. The retired Shared resources directory forwards to Products. Components and subsystems remain searchable off the rail.

## Checks

[Linked navigation](../../../web/links-check.cjs), [consumer impact](../../../web/impact-check.cjs), [contract workbench](../../../web/agreement-check.cjs), [target](../../../web/target-check.cjs) and [four journeys](../../../web/eight-check.cjs) run at 1440, 1024 and 390 pixels in the isolated e2e recipe. See [authoring](../../../ARCHITECTURE_CONTRACTS.md) for the boundary of the compact resolver.

### Commercial Banking impact

A shared transport can appear in every trace without changing. Counting it as an affected consumer overstates the scope of review. Graph opens on the selected change, with application boundaries showing where responsibility passes to another team. Select a node to highlight its path and inspect the evidence. Supporting dependencies are optional and excluded from impact totals.

| Change | Expected reading | Desktop | Mobile |
| --- | --- | --- | --- |
| Transaction Ledger S2 → S3 | Trace potential downstream exposure through Transaction Completed to Settlement Worker. | [1440](impact-ledger-1440.png) | [390](impact-ledger-390.png) |
| Transaction Completed topic partitions 12 → 24 | Event Publisher and Settlement Worker bind to this topic. Shared MSK appears only with supporting dependencies enabled. The [draft Contract](http://localhost:18081/#records/Contract/banking-msk/1.0.0/Impact/Definition/target/from:p3) preserves the P3 consumer group. | [1440](impact-partitions-1440.png) | [390](impact-partitions-390.png) |
| Consumer group P3 → P4 | Only the Settlement Worker binding changes. Settlement Position is potentially affected. Shared MSK provides context. Event Publisher is outside the impact path. | [1440](impact-group-1440.png) | [390](impact-group-390.png) |

See the [Banking browser checks](../../../web/banking-impact-check.cjs) and [run instructions](../../../README.md#commercial-banking-impact).

### Commercial Banking roadmap

The [previous directory](roadmap-before.png) presented seven revisions. Changes nests the Transaction Processing comparison inside the platform change. Select the platform transition to inspect three recovery changes and one incorporated application transition. The inspector holds the individual links to avoid repeating them in the selected card. A published Contract can include a proposed alternative. The status label belongs to the revision.

| View | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Changes | [1440](roadmap-changes-1440.png) | [1024](roadmap-changes-1024.png) | [390](roadmap-changes-390.png) |
| Map | [1440](roadmap-map-1440.png) | [1024](roadmap-map-1024.png) | [390](roadmap-map-390.png) |

[Map](http://localhost:18081/#banking/p3/transaction/publisher/platform/roadmap?view=Map) shows one transition at a time. The application boundaries distinguish incorporated changes from downstream effects.

[Roadmap discovery](../../../api/explorer/roadmap.go) uses state lineage and exact selections. The [browser](../../../web/src/enterprise/banking-scenarios.ts) maps each group to its corresponding Impact changes. Optional specification.comparisons entries can supply from, to, name and description. The board reads changes and affected components from the same comparison and impact calculations as the Contract. Changes and Map filter by affected applications. Contracts filters by membership for inventory browsing.

The Roadmap URL preserves view, filters, selection, grouping and expanded revision. Browser Back restores scroll position. The Impact selector carries display mode and visibility toggles, clearing change-specific filters and node selection.

### Ecommerce Roadmap

The [earlier card](ecommerce-before.png) gave Orders and Billing equal weight and mixed individual interfaces with a complete incorporated transition. Changes now groups local differences by workflow, payment exchange and event transport. It nests the selected Orders Contract and keeps Billing S1 visible as retained. The Billing filter still finds P2 → P3. Related comparisons live in the inspector. Only conflicting changes receive a warning on the canvas.

The Map uses the same selectable nodes and application boundaries. Purple identifies changes from the Orders Contract. Amber with a solid circle marks direct participation. Dashed amber marks potential downstream impact. Labels preserve these distinctions without relying on color. The mobile layout stacks the boundaries and summarizes retained states above the tree.

| View | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Billing filter and platform changes | [1440](ecommerce-integration-1440.png) | [1024](ecommerce-integration-1024.png) | [390](ecommerce-integration-390.png) |
| Composition map | [1440](ecommerce-map-1440.png) | [1024](ecommerce-map-1024.png) | [390](ecommerce-map-390.png) |
| Order Created Event impact | [1440](ecommerce-event-1440.png) | [1024](ecommerce-event-1024.png) | [390](ecommerce-event-390.png) |

## Contract Impact · Ecommerce P2 → P3

The [previous graph](impact-before-shop.png) gave individual broker settings the same prominence as a change of implementation. The revised graph starts with the same four change groups as the Roadmap. Select a group to isolate its effects, or use Source of change for one specific difference. The Orders and Billing boundaries distinguish an incorporated plan from a retained selection. The inspector shows the affected responsibility, supporting evidence and source links.

| View | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Transition | [1440](contract-impact-1440.png) | [1024](contract-impact-1024.png) | [390](contract-impact-390.png) |
| Billing API | [1440](contract-billing-1440.png) | [1024](contract-billing-1024.png) | [390](contract-billing-390.png) |

Run `node contract-impact-check.cjs` in the browser service to verify the comparison, change filters, selection, view switches, reload and defining Contract navigation.

## Architecture review · Ecommerce P2 → P3

The [original comparison](review-arch.png) mixed platform integrations, application changes and retained implementations. Changes now groups three platform decisions and the incorporated Orders S2 → S3 transition. Billing remains at S1. Its API retains Private API v1.0.0 while payment and event relationships change.

Map preserves the application boundaries when switching between P2 and P3. It separates functional flows from optional technical links. Comparison preserves the responsibility table and the field review. The event group accounts for 11 differences, payment for 2, Place Order for 2 and Orders for 10. The 25 differences can also be reviewed together.

| View | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Decisions | [1440](architecture-changes-1440.png) | [1024](architecture-changes-1024.png) | [390](architecture-changes-390.png) |
| Map | [1440](architecture-map-1440.png) | [1024](architecture-map-1024.png) | [390](architecture-map-390.png) |
| Billing inspector | [1440](architecture-billing-1440.png) | [1024](architecture-billing-1024.png) | [390](architecture-billing-390.png) |

Run `node architecture-review-check.cjs` in the browser service to exercise the three views, scope selection, inspector, Impact round trip and application navigation.

## Connected Contract Map · Ecommerce P2 → P3

The separate integration cards required readers to match participant names across panels. Each responsibility now occupies one slot. The Functional lens joins producers and consumers on the same Information Object revision. The [Order Created selection](focused-map.png) reveals both broker connections and the transport representation. Bindings and Connectivity trace technical direction independently. Workflow focus follows explicit step transitions.

| Selection | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Order Created | [1440](architecture-event-1440.png) | [1024](architecture-event-1024.png) | [390](architecture-event-390.png) |
| Reporting binding | [1440](architecture-binding-1440.png) | [1024](architecture-binding-1024.png) | [390](architecture-binding-390.png) |
| Connectivity | [1440](architecture-connectivity-1440.png) | [1024](architecture-connectivity-1024.png) | [390](architecture-connectivity-390.png) |

The responsive check verifies the three added functional exchanges, five binding changes, six connectivity changes, the eight-step Place Order workflow branches, scoped Impact navigation and selection after reload. It also checks node and label intersections.

## Commercial Banking · Contract Map

The scenario selector keeps the active relationship lens. Compare states exposes the original state pickers. Transaction Processing and Settlement Processing share the first pair of application boundaries. Unchanged details reveals Operations Portal and Regulatory Reporting along with their cache links. Recovery implementations remain distinct technical endpoints and do not duplicate logical event production.

| Scenario | Desktop | Tablet | Mobile |
|---|---|---|---|
| Modernization and recovery | [1440](banking-map-ledger-event-1440.png) | [1024](banking-map-ledger-event-1024.png) | [390](banking-map-ledger-event-390.png) |
| Topic partitions | [1440](banking-map-partitions-event-1440.png) | [1024](banking-map-partitions-event-1024.png) | [390](banking-map-partitions-event-390.png) |
| Settlement group | [1440](banking-map-group-functional-1440.png) | [1024](banking-map-group-functional-1024.png) | [390](banking-map-group-functional-390.png) |

Run `node banking-map-check.cjs` in the browser service. The checks cover current and plan values, relationship selection, navigation to Impact and back, label intersections, scenario switching and refresh.

### Primary and recovery implementations

[Commercial Banking P2 → P3 bindings](banking-roles.png) aligns each recovery implementation with its primary counterpart. The shared platform column separates MSK from the two application boundaries. Functional keeps one card per responsibility. Select Transaction Ledger to inspect both roles and follow the shortcut to Bindings. On narrow screens use the pan controls or Fit.

### Contract directory

[Grouped Contracts and Orders revisions](contract-directory.png) shows the current revision of each identity when available. Status filters can expose a different revision. Purpose derives from the displayed revision. The Platform directory counts the same top-level comparisons as Roadmap. Run `node contract-directory-check.cjs` in the browser service to check every scenario through Impact and back.
