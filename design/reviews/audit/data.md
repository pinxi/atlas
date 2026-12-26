# Data Explorer and record detail review

The most consequential issue is the ambiguity of **latest**. A reviewer can open a superseded draft in Data Explorer and reasonably believe it is the agreement used on the Roadmap.

## Findings in priority order

| Priority | Reproduce and observe | Recommendation and acceptance check |
|---|---|---|
| High · data | [Contract revisions](http://localhost:18081/#data/records?kinds=Contract) shows 14 revisions. [Latest revision](http://localhost:18081/#data/records?kinds=Contract&versions=latest) shows 10 identities. Banking 1.1.0 and Orders Database and Reporting Modernization 1.0.0 both read “Draft” even though both are superseded. The [active directory](http://localhost:18081/#entities/Contracts) has nine identities. [Capture](data-latest.png) | Keep historical discovery. Label the filter “Highest version”, show Current and Superseded independently of publication status, and link directly to the replacement. Add an active-only filter that agrees with the nine directory identities. |
| High · graph | [Open Graph](http://localhost:18081/#data/graph) at 1360 × 920. With 113 matches, 301 contextual nodes and 724 edges, seven nodes were fully visible at 68% zoom. Two “Order Ledger · Component · v1.0.0” cards have no visible parent distinction. Fit brought all 414 nodes into the viewport at a tiny scale. [Capture](data-graph.png) | Start large results as expandable type groups with counts and search-to-focus. Keep whole-graph Fit and add Fit selection. Qualify duplicate labels with their parent and scope. Add the same distinction to expansion controls, including the three buttons all named “Expand neighbors of Private API”. |
| High · mobile | At 390 × 844 select Transaction Completed Topic Scaling from [Contract records](http://localhost:18081/#data/records?kinds=Contract), then Explore neighborhood. The graph loads behind the inspector, leaving about 40 px visible. [Capture](data-mobileopen.png) | Collapse the inspector into a small selection summary when changing to Graph. The center node, neighbors and zoom controls should be visible immediately. Reopening details should keep the center and zoom. |
| High · interpretation | From the same records list, open Commercial Banking Modernization and Recovery 1.0.0 → Explore neighborhood. At one hop, Composition shows three neighbors. Dependencies, Information flow and Connectivity each show zero. All relationships at two hops finds 49 neighbors. A Contract is separated from implementation links by its embedded states. | Show “No direct connections at this depth” with the active scope and direction. Offer a guided transition to a state or implementation while retaining the anchor. Avoid treating an empty nearest-neighbor result as evidence of no connectivity. |
| Medium · inspector | In [Blueprint records](http://localhost:18081/#data/records?kinds=Blueprint), select Private API 0.9.1. Ten capability links push all four inspector tabs down to y=1094 in a 920 px viewport. The 708 px inspector contains 2,494 px of content. | Pin the identity and tab strip. Move the capabilities into a collapsed “10 capabilities” disclosure. Keyboard users should reach Definition before traversing the ten links. |
| Medium · data | Group Contract records by Owner. The groups are Commercial Banking 1, Order Engineering 2 and No owner 11. | Identify an accountable owner on each active agreement or show an explicit exception. Keep subject and accountability distinct. Preserve historical metadata. |
| Medium · schema | [Contract schema](http://localhost:18081/#data/schema?kinds=Contract) → Properties includes lifecycle.current, status and support. The list omits lifecycle.supersededBy and metadata.scenarioTitles. The full model reports 14 types while Records initially shows eight independent kinds. | Distinguish stored records, embedded types and derived identities. Label Properties as a curated list if incomplete. Document replacement links and scenario labels, including a sample resolved value. |
| Medium · record navigation | [Billing Dependencies](http://localhost:18081/#records/Application/billing/1.0.0/Dependencies/Definition) starts with COMPRISES links, also present in Composition. [Aurora Dependencies](http://localhost:18081/#records/Product/amazon-aurora/1.0.0/Dependencies/Definition) starts with capabilities the Product PROVIDES. | Restrict Dependencies to prerequisite edges and explicit technical dependencies. If a broader outgoing-edge list is wanted, label it “Outgoing relationships”. Explain when implementation dependencies require selecting a Contract. |
| Low · empty states | [API Management Specification](http://localhost:18081/#records/Capability/apigee/1.0.0/Specification/Definition) displays `{}` in both canvas and inspector. | Explain that this capability has no authored specification and link to providers. Preserve raw YAML in the inspector. |

## Coverage

Read-only Chromium checks on the running local catalog. At 1360 × 920 the sweep navigated every exposed top-level perspective URL on 99 non-Contract record revisions. No sampled canvas was missing, shorter than ten text characters or horizontally overflowing by more than two pixels. No page errors or HTTP errors were observed during the completed sweep. These are lightweight render checks, not assertions that every value or interaction is correct.

| Kind | Revisions | Perspective visits |
|---|---:|---:|
| Application | 7 | 63 |
| Blueprint | 22 | 233 |
| Capability | 30 | 210 |
| Information Object | 15 | 120 |
| Platform | 3 | 27 |
| Product | 18 | 144 |
| Workflow | 4 | 36 |
| **Total** | **99** | **833** |

Focused interaction probes covered Records, ownership grouping, revision filters, all four Private API inspector tabs, Graph Fit, six neighborhood relationship presets, depth, Schema entity model and properties, plus the 390 px mobile transition. The sweep did not submit forms, make governance decisions, exercise every filter permutation or verify every nested action. Contract workbench journeys are separate.
