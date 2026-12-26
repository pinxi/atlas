# Atlas implementation evidence

The [original review](../README.md) and [plan](../PLAN.md) define the 41 items. This record groups the changes by the checks that exercise them. Browser script names below are relative to `web/`.

## 1. Data integrity

| Items | Result | Evidence |
|---|---|---|
| E3 | Published Banking P4 displays the settlement group read-only. Edits require a live draft, exact binding, expected group and audit sequence. An isolated draft saved and reopened with the changed group. Published and superseded revisions were unchanged. | [Before](../p4.png) · [Published P4](after-banking.png) · [Temporary draft](after-draft.png) · `binding-check.cjs` and Go `TestDraftGroup` |
| D1, C6 | Active only returns ten revisions across nine identities. Highest version includes historical results and labels replacements. Historical definitions are protected. Validation and external evidence append remain available. | `TestDataSearch`, `TestEntityHTTP`, `contract-directory-check.cjs` |
| D6 | Active agreements without a verified owner display **Owner unconfirmed** in owner grouping. No person or team was inferred from a Contract subject. | `TestDataSearch`. The accountable parties still need confirmation. |

## 2. Architectural accuracy

| Items | Result | Evidence |
|---|---|---|
| E1, E2, E4 | P1 and P2 omit the payment integration. P3 through P5 resolve Payment Request, Payment Decision and Order Created. Orders S3 pins the six-step workflow while Ecommerce P3 pins the eight-step workflow. Billing retains S1. | [Before](../payment.png) · [Payment](after-ecommerce.png) · [Workflow](after-workflow.png) · `functional-check.cjs`, `TestPaymentParticipationByPlatformState` |
| C1, C3, C7 | Incorporated states keep their type, owner and revision. The picker distinguishes a platform transition from its incorporated application change. Roadmap identifies the selected pin. | [Impact](after-contracts.png) · `contract-directory-check.cjs`, `links-check.cjs`, `ecommerce-roadmap-check.cjs` |
| E11 | Direct connections and change impact have separate meanings. Ledger modernization, the settlement group and topic scaling have distinct paths. | `inspectors-check.cjs`, `banking-impact-check.cjs`, `topic-impact-check.cjs` |
| T2, T3 | Approval displays dependency advisories. Capability usage distinguishes provider, implementation and step requirement, with state filtering. | `blueprint-check.cjs`, `functional-check.cjs` |

## 3. Navigation

| Items | Result | Evidence |
|---|---|---|
| T1, T6, E5, E7 | Browsing Private API keeps the selected platform. Directory return paths retain filters. Direct and incorporating agreements are counted separately. A selected Contract and its underlying record have distinct actions. | `navigation-check.cjs`, `explorer-check.cjs`, `links-check.cjs` |
| C2, C4, C8, T7 | Agreement opens the reviewed comparison. Incompatible revisions explain the fallback and offer a return. Dependency and consumer views preserve mode, filters and selection. | `contract-directory-check.cjs`, `agreement-check.cjs` |
| E8, E13 | Selection and deselection restore context. Workflow grouping, map layers and inspection survive refresh. | [Paired activations](selection.csv) · `workflow-check.cjs`, `inspectors-check.cjs` |

## 4. Graphs and interaction

| Items | Result | Evidence |
|---|---|---|
| D2, D4 | The full catalog opens as searchable groups with access to the complete graph and Fit selection. A zero-neighbor result explains depth and direction. Banking's Composition, Connectivity and expanded views yielded 3, 0 and 49 neighbors. | [Before](../data-graph.png) · [Groups](after-groups.png) · `data-check.cjs` |
| D3, D5 | Mobile neighborhoods open with the graph exposed. Details retain zoom and return focus. Inspector identity and tabs precede the capability disclosure. | [Before](../data-mobileopen.png) · [Phone](after-phone.png) · `data-check.cjs` |
| E10, E12 | Banking separates event delivery from optional technical bindings. Billing uses a compact diagram and collapsible groups on phones. | [Banking](after-banking.png) · [Billing](after-billing.png) · `functional-check.cjs` |
| E14, E15 | Information includes a direct object index. Overflow arrows expose more perspectives. Larger controls and visible keyboard focus support diagram inspection. | [Tablet](after-tablet.png) · `data-check.cjs`, `diagrams-check.cjs` and focused Chromium keyboard and touch checks |

## 5. Discovery and content

| Items | Result | Evidence |
|---|---|---|
| E6, E9, E16 | Search recognizes IDs and platform exchanges. Walkthroughs restore the starting context. Inventory and Capabilities include outcomes, ownership and workflow evidence. | `workbench-check.cjs`, `orders-check.cjs`, `explorer-check.cjs` |
| C5, C9 | Baseline-only views remove impossible actions. Billing links to the relevant platform impact. State labels identify the revision under review. | [Before](../baseline-impact.png) · [Billing Impact](after-baseline.png) · `contract-impact-check.cjs` |
| T4, D9 | All 30 capabilities have descriptive metadata and useful direct links even when the authored specification is empty. Raw definitions remain available in the inspector. | [Payment Processing](after-capability.png) · `entity-check.cjs`. Invoice issuance remains a business decision. |
| T5, D8, D7 | Dependencies distinguish outgoing prerequisites from structural membership, implementation, provision and lineage. Schema distinguishes stored, embedded and derived types and documents curated fields. | `entity-check.cjs`, `catalog-check.cjs`, `data-check.cjs` |

## Verification scope

On 17 December 2026, `just test`, `just e2e` and `just test-blueprints` passed. The clean integration run tested promotion concurrency after the seeded browser journeys so the promotion could not change their comparison baseline. The Blueprint restart check verified 113 records, 516 graph nodes and 1,786 edges.

The final local replay recorded zero route errors or outer overflow, zero issues in 1,959 responsive cases and 179 successful selection pairs across 21 screens. Every pair restored its original URL. The control count reflects the final default layers, including optional Banking technical bindings.

The [desktop replay](routes.csv) checks the original 1,351 URLs for rendering errors, invalid text and outer overflow. Responsive checks cover 653 cases at each of 1440, 1024 and 390 pixels. Chromium checks include targeted keyboard and simulated touch interactions. These are regression tests and do not establish screen reader, cross-browser or accessibility conformance.

The active Banking 1.2.0 draft shown above existed only in a disposable test database. The local catalog retains its published P4 and superseded 1.1.0 history.
