# Atlas design review

[Metamodel decisions and Contract input/output proposal](ATLAS_METAMODEL.md) records the design discussion beyond the running prototype.

[Principles](DESIGN_PRINCIPLES.md) · [Design system](DESIGN_SYSTEM.md) · [Walkthroughs](USER_JOURNEYS.md) · [References](references/README.md) · [Backlog](DESIGN_BACKLOG.md)

## One Explorer

Use the entity rail and the existing perspective strip for all catalog records. Application and Platform diagrams show desired production. Their Roadmap tabs place proposed and adopted changes in context. Contract Architecture and Impact compare a named proposal to its baseline. Blueprint diagrams show the selected products, their capabilities and inherited configuration. Data Explorer uses the same catalog for Records, Graph and Schema.

[Current journeys and captures](reviews/production-changes/README.md). The following sections record prior design iterations.

## Shared providers and Contract changes

[Earlier Banking event map](reviews/contracts/banking-map-ledger-event-1440.png) · [Revised desktop](reviews/contracts/banking-provider-1440.png) · [Tablet](reviews/contracts/banking-provider-1024.png) · [Mobile](reviews/contracts/banking-provider-390.png)

Keep the logical exchange visible while inspecting the selected topic, broker and provider agreement. Show the client operation and consumer group on their binding. Keep supporting services out of the downstream count. The inherited Transaction ledger change appears once. The recovery writer is conditional on promotion. Provider preview compares the agreed selection, production pin and candidate without moving any pin.

Enterprise Compute exposes hosting and placement directly. Its consumers can inspect the provider and trace the cluster or either pool back to affected applications. Capacity describes a configured limit. The ERP placement class requires independent isolation evidence.

## Contract Architecture

[Orders](reviews/contracts/README.md) opens with production and a named plan. The agreed baseline is separately selectable. Comparison, Diagram and Review changes share the same source, plan and responsibility in the URL. A changed connection can affect a component that retains its Blueprint. The Contract is the explicit link from the logical scope to the selected infrastructure.

## Linked Contracts

[Review and captures](reviews/contracts/README.md). The same agreement can be reached through a platform, application, component or pinned technology revision. Keep agreement status, architectural alternatives and current production distinct. A contract may be published and still contain a proposed alternative. Resolve exact reference paths on demand so architects can see which implementation led to the result.

## Eight-entity workbench

[Before](reviews/agreement/merged1440.png) · [After](reviews/eight/orders-compare1440.png) · [Mobile](reviews/eight/orders-compare390.png) · [Journey checks](reviews/eight/README.md)

The previous links made the reader assemble a comparison from multiple records. The most consequential error would be mistaking a proposed architecture for production. Considered a timeline, two full diagrams and a field comparison. A timeline suggests alternatives happen in sequence. Full diagrams make a changed endpoint property hard to spot. Keep diagrams for exploration and use a field comparison within one contract revision.

[Superhuman Docs version history](https://mobbin.com/screens/006690db-d956-43f8-b036-0c51aea7b300?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the single revision picker. [Air comparison](https://mobbin.com/screens/15c3d832-60d9-4e8d-a5d7-fbf454b17be6?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) informed the From and To controls and paired values. Separate Production shows retained responsibilities and explicit promotion. Keep acceptance evidence on the agreement.

Inspection at 390px led to a full-width property label above paired values. The Banking example exposed a duplicated value in storage. The consumer group now has one authoritative field and one comparison row. Changing states preserves the route and the browser's Back behavior.

## Consolidated catalog (historical)

Use [Technical capabilities](reviews/consolidation/networking1440.png) to discover implementations. Keep the [vendor declaration](reviews/consolidation/product1024.png) separate from the [Blueprint's effective composition](reviews/consolidation/after390.png). This prevents a Product feature from looking available to an Orders component when the Core omits it.

[Contract pins](reviews/agreement/pins1440.png) show the selected snapshot and implementation together. Keep role and decision visible on the inclusion. The [mobile agreement](reviews/agreement/agreement390.png) retains scoped links so a reader can inspect a partial boundary without expanding the whole application. The diagram Record shortcut follows the selected revision.


The working example follows Orders and tests the same decisions against Commercial Banking. A single page can have several perspectives. The entity controls the left rail, the breadcrumb shows the path and the tab changes the question being asked. The inspector describes the selection.

| Decision and alternatives | Baseline | Implemented |
|---|---|---|
| [Common record](reviews/entity/README.md) | [Blueprint context](reviews/entity/before1440.png) | [Record view](reviews/entity/after1440.png) |
| [Workbench](reviews/workbench/README.md) | [Before](reviews/workbench/before.png) | [After](reviews/workbench/after.png) |
| [Entity directories](reviews/directory/README.md) | [Before](reviews/directory/before.png) | [After](reviews/directory/after.png) |
| [Application dependencies](reviews/application/README.md) | [Before](reviews/application/before.png) | [After](reviews/application/after.png) |
| [Platform and application maps](reviews/platform/README.md) | [Before](reviews/platform/before.png) | [After](reviews/platform/after.png) |
| [Workflow](reviews/workflow/README.md) | [Before](reviews/workflow/before.png) | [After](reviews/workflow/after.png) |
| [Information objects](reviews/information/README.md) | [Before](reviews/information/before.png) | [After](reviews/information/after.png) |
| [Architecture Contract](reviews/contract/README.md) | [Before](reviews/contract/before.png) | [After](reviews/contract/after.png) |
| [Realization](reviews/realization/README.md) | [Before](reviews/realization/before.png) | [After](reviews/realization/after.png) |
| [Connectivity and security](reviews/infrastructure/README.md) | [Before](reviews/infrastructure/before.png) | [After](reviews/infrastructure/after.png) |
| [Blueprint](reviews/blueprint/README.md) | [Before](reviews/blueprint/after.png) | [After](reviews/blueprint/architecture.png) |
| [Impact](reviews/impact/README.md) | [Before](reviews/impact/before.png) | [After](reviews/impact/after.png) |
| [Banking handoff](reviews/journey/README.md) | [Before](reviews/journey/before.png) | [After](reviews/journey/after.png) |

[Annotated Orders dependencies comparison](reviews/application/board.html) · [Global search](reviews/workbench/find.png)

The baseline and final captures use the same desktop viewport and routes. The workbench changes apply throughout. Reference links and rejected alternatives are in the individual reviews. Only Atlas screenshots are stored here.
