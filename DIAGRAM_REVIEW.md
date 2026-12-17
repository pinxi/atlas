# Enterprise Explorer diagram review

The Chromium sweep covered 653 routes at each of 390, 1024 and 1440 pixels. Those 1,959 checks include repeated diagrams with different components, states and blueprint definitions. Each link below opens a representative view in the running app.

The sweep checks rendering, active selections, visible data, missing assets, JavaScript errors and horizontal overflow. Separate interaction tests cover representative clicks, inspector changes, browser history and all six application round trips. The checks cover the local synthetic catalog. They do not validate deployed AWS infrastructure or every possible click sequence.

## Usability review

The first pass follows one question through Orders. This table records the original findings. The [design log](design/DESIGN_DECISIONS.md) shows the implemented changes and their checks.

| Perspective | Problem observed | Decision or proposed change |
| --- | --- | --- |
| Information | The application list repeated a shared event. Selecting a producer alone did not explain why Orders API also consumes the record. | Give the object a single page per platform snapshot. Default to an overview with expandable evidence. Keep a side-by-side flow for handoffs and branch-specific lineage for tracing steps. |
| Dependencies | The Orders tab leads with a proposed payment exchange. The technical list pairs components with Blueprints, leaving users to reconstruct their prerequisites. | Lead with confirmed dependencies. Separate required capabilities, consumed objects and technical inputs. Keep proposals explicitly outside the snapshot. |
| Architecture Contract | The roadmap puts current, hybrid and target in a matrix. Alternative and proposal are separate rows. A reader must scan every cell to spot the changed pins. | Mark changed subsystem pins relative to the previous planned state. Keep alternatives separate from the ordered plan. |
| Realization | Each row repeats “Component specification”. The logical identity and specification revision are difficult to distinguish at a glance. | Label the logical component, specification revision and pinned Blueprint separately. Keep the specification in the inspector. |
| Connectivity and security | Network and Security use separate modes. To verify the same connection, a reader must remember its endpoints. | Keep a selected connection visible while switching modes and show protocol, port and verification together in the inspector. Label controls as intended configuration. |
| Blueprint | The abstract Compute family and a consumable definition share the same visual hierarchy. The family selector and catalog picker compete. | Show the parent and specialization path next to the name. Keep the catalog picker for unrelated Blueprints. |
| Impact | Overview lists consumers across both platforms. The Consumers diagram covers Orders scenarios. A reader can mistake an empty Orders result for no enterprise impact. | Explicitly label the two scopes and link between current enterprise consumers and Orders scenarios. |

### Information acceptance examples

- [Order Record](http://localhost:18081/#ecommerce/p3/information/record/lineage) has a valid path through Validate order and Persist order. The rejection path appears when tracing Submit Order. The record leads to Order Summary and Order Export in P3.
- [Order Summary](http://localhost:18081/#ecommerce/p3/information/summary/overview) has no declared consumer. Selecting P1 shows an absence message and clears the inspector. Returning to P3 restores the object.
- [Transaction Completed](http://localhost:18081/#banking/p4/information/transaction-completed/flow) appears once with two participating applications. Direct component declarations alone yield no workflow path.

## Enterprise Explorer

| Diagram | Passed checks |
| --- | --- |
| [Platform](http://localhost:18081/#ecommerce/p3/orders/api/platform) | Platform membership and application snapshots across Ecommerce and Commercial Banking. |
| [Application](http://localhost:18081/#banking/p3/transaction/api/application) | Component names, selected application and navigation into the contract. |
| [Architecture Contract](http://localhost:18081/#banking/p4/settlement/worker/contract) | Component input and output bindings, including the scoped settlement group. |
| [Blueprint](http://localhost:18081/#ecommerce/p3/orders/batch/blueprint) | Service list, graph consumer matches and return from a cross-platform consumer. |

## Orders application

| Diagram | Passed checks |
| --- | --- |
| [Architecture](http://localhost:18081/#ecommerce/p3/orders/api/application/architecture/component:api) | Orders API, performed steps and effective exchanges. |
| [Workflows](http://localhost:18081/#ecommerce/p3/orders/api/application/workflows/place-order/validate) | Conditional transitions, acceptance and rejection, lane grouping, overlays and step inspection. |
| [Information](http://localhost:18081/#ecommerce/p3/orders/api/application/information/info:record) | One Order Record with three contributing steps in S3, direct consumption in S1 and navigation to Order Ledger. |
| [Dependencies](http://localhost:18081/#ecommerce/p3/orders/api/application/dependencies) | Application dependencies and selected specifications. |
| [Workflows directory](http://localhost:18081/#entities/Workflows) | Search for Place Order and open its six steps. |

## Orders Architecture Contract

| Diagram | Passed checks |
| --- | --- |
| [Roadmap](http://localhost:18081/#ecommerce/p3/orders/api/contract/roadmap/) | Contract state pins and the five architecture scenarios. |
| [Realization](http://localhost:18081/#ecommerce/p3/orders/api/contract/realization/) | Active component specifications and the Orders API inspector. |
| [Infrastructure](http://localhost:18081/#ecommerce/p3/orders/api/contract/architecture/) | Application, data and reporting tiers across five states. |
| [Network](http://localhost:18081/#ecommerce/p3/orders/api/contract/architecture/net-web-api/network) | Intended connections and output endpoints. |
| [Security](http://localhost:18081/#ecommerce/p3/orders/api/contract/architecture/net-web-api/security) | Verification method and return to the selected Storefront binding. |
| [Interface bindings](http://localhost:18081/#ecommerce/p3/orders/api/contract/bindings/) | Source and destination fields, including the Reporting writer and reader change. |
| [Information bindings](http://localhost:18081/#ecommerce/p3/orders/api/contract/bindings/export/information) | Order Export and the effective storage destination. |
| [Configuration](http://localhost:18081/#ecommerce/p3/orders/api/contract/configuration/) | Reporting specification and the change from maximum capacity 6 to 10 and back. |
| [History](http://localhost:18081/#ecommerce/p3/orders/api/contract/history/) | Contract revision list, active tab and inspector rendering. |

## Blueprint catalog

| Diagram | Passed checks |
| --- | --- |
| [Architecture](http://localhost:18081/#ecommerce/p3/orders/api/blueprint/architecture/private/blueprint) | All 19 definitions and selection of the launch template from an availability zone. |
| [Composition](http://localhost:18081/#ecommerce/p3/orders/api/blueprint/composition/private/blueprint) | Included services against the API, Auto Scaling Core and its product. |
| [Configuration](http://localhost:18081/#ecommerce/p3/orders/api/blueprint/configuration/private/blueprint) | Numeric inputs, Terraform mapping and Core inspector. |
| [Consumers](http://localhost:18081/#ecommerce/p3/orders/api/blueprint/consumers/private/blueprint) | Orders impact from a Core and from a service without a Core. |
| [History](http://localhost:18081/#ecommerce/p3/orders/api/blueprint/history/private/blueprint) | Private API lineage and specialization inspector. |

## Commercial Banking

| Diagram | Passed checks |
| --- | --- |
| [Roadmap](http://localhost:18081/#banking/p4/settlement/worker/platform/roadmap/settlement) | P2, P3 and P4 columns and the link to the hybrid Transaction snapshot. |
| [Information flow](http://localhost:18081/#banking/p4/settlement/worker/platform/flow/event) | Node selection, event relationships and settlement navigation. |
| [Connectivity](http://localhost:18081/#banking/p4/settlement/worker/platform/network/cache) | Connection directions, shared cache configuration and consumer group. |
| [Shared resources](http://localhost:18081/#banking/p4/settlement/worker/platform/resources/msk) | Impact links from Apigee, MSK and the cache to their connected components. |

Run `just e2e` to repeat the checks against an isolated PostgreSQL and Memgraph dataset. The save test changes P4, verifies P2 and P3, then restores the original value.
