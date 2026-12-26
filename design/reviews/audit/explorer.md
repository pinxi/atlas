# Enterprise Explorer walkthrough

Reviewed against the running Atlas prototype on 17 December 2026. These are observed behaviors and suggested changes. The proposed labels are design examples.

## 1. Billing is the shortest test of the entire system

Start at [Billing P1](http://localhost:18081/#entities/Applications/billing/p1/api/architecture). Verify the same questions in [P3](http://localhost:18081/#entities/Applications/billing/p3/api/architecture) before moving into [Impact](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Impact/Definition/p3/from:p2).

| Question | What Atlas shows | What the reviewer needs |
|---|---|---|
| What does Billing own? | Billing API processes payments and generates invoices. The Invoices component retains documents. | Keep these two responsibilities. Review whether invoice issuance is an independently assessed business outcome with its own capability. |
| Does Billing change at P3? | Billing Baseline stays at S1. The platform includes a payment binding and Order Created integration. | Show **Billing S1 retained · New participation in Ecommerce P3** with a link to the exact platform comparison. |
| Does Billing participate in Place Order? | The application inspector says `workflows: []`. Billing has no Workflows tab. Place Order v2 includes Billing's authorization step. | Separate workflows defined in this application from those it participates in. Expose the latter through the Platform revision that pins them. |
| What information reaches Billing? | Information shows Invoice alone. Dependencies describes the payment request as proposed and outside this snapshot. | Preserve the local declaration and add a platform section for Payment Request, Payment Decision and Order Created, with evidence per object. |
| What does Impact mean here? | Billing Baseline has an empty plan. Ecommerce Impact identifies Billing API as directly exposed. | In the empty state, offer **Review Billing in Ecommerce P2 → P3**. This entry should preserve the Billing filter. |

[Billing desktop](billing-map.png) · [Billing mobile](mobilebilling.png) · [Dependencies](billing.png) · [Ecommerce payment inspector](payment.png) · [Platform Roadmap](road.png)

### E1 · High · Resolve cross-application exchanges from the selected Contract

The same proposed Payment request appears in P1 and P3. Select [Payment request at P3](http://localhost:18081/#entities/Platforms/ecommerce/p3/architecture/info:payment-request). Its inspector explicitly reports `includedInSnapshot: false`. The published Ecommerce P3 state pins Place Order 2.0.0, declares a payment binding and includes a representation of Order Created. P1 and P2 use Place Order 1.0.0 and have no payment binding. P4 and P5 retain P3's integration.

The discrepancy is visible in `web/src/enterprise/Maps.tsx` and `Inspector.tsx`, which synthesize a proposed payment relationship. `Directory.tsx` repeats it in Dependencies. Render the resolved platform relationships in all three surfaces. Let reviewers request future suggestions separately. Test P1 through P5 for the correct exchanges, underlying pins, consumer and technical binding. Keep technical routing separate from logical consumption.

### E2 · High · Make Workflow version and scope visible

[Orders P3 → Place Order](http://localhost:18081/#entities/Applications/orders/p3/api/workflows/place-order) has six steps. That matches the Orders S3 pin to v1.0.0. The platform's v2.0.0 adds Request payment and Authorize payment. Even from P2, Record opened v2.0.0. The shortcut in `Explorer.tsx` passes only the Workflow ID. It loses the displayed revision.

Use **Place Order v1.0.0 · Orders S3** and, when relevant, a distinct **View Ecommerce P3 · v2.0.0**. Record should open the exact displayed pin. Confirm the payment decision returns to Persist order, and the correct branch, bindings and step evidence survive the switch. [Desktop](orders-flow.png) · [Mobile](wf.png)

### E3 · High · Stop edits to the wrong Banking revision

On [P4 → Transaction Completed](http://localhost:18081/#entities/Platforms/banking/p4/flow/event), a form offers **Save to P4 draft**. In isolated tests, saving a unique group reloaded the original settlement-v2 value twice. The editor in `BankingPreview.tsx` calls `updateGroup` in `api/explorer/reviews.go`, which targets superseded Banking 1.1.0. `compat.go` excludes that revision. [Capture](p4.png)

Make published P4 read-only. Offer an explicit draft only when an active editable revision exists. Submit the exact revision, state and expected value. A stale or superseded write must fail clearly. After a successful save, reopen that draft, verify the new group there and confirm the published P3 and P4 remain unchanged.

## 2. Shell, directories and navigation

| ID | Priority | Observation | Recommendation and check |
|---|---|---|---|
| E4 | High | Ecommerce P1 is labeled Current. The Orders comparison calls S2 Hybrid current production, while selected P3 is labeled Target. These describe different scopes. | Label P1 as a baseline in the plan when that is what it means. Show the selected Platform state, incorporated Application state and desired production pin independently. Confirm the UI can explain P3 / S3 with production S2. |
| E5 | Medium | Applications lists Orders with one application Contract. Its Contracts perspective shows three linked revisions across two identities. Billing has one direct and two linked revisions. | Keep distinct counts. Show **1 application agreement · 1 incorporating platform agreement** before expanding revision rows. Mark the precise selected pin and separate archived revisions. |
| E6 | Medium | At Ecommerce P3, Find entity returned no matches for `order created` or `private-api`. Searching `Private API` returned three revisions with 0.9.1 first. | Include platform-only information objects and IDs, normalize punctuation, rank exact names and current revisions, expose an all-catalog fallback. Test keyboard Enter and Back for both search scopes. |
| E7 | Medium | Platform Contracts opens a record-level list. Application Contracts opens a perspective. The application inspector's singular Contract opens a specific implementation. | Give three tasks distinct names, such as **Linked Contracts**, **Open selected Contract** and **View raw record**. Keep platform and application navigation in the same shell. |
| E8 | Medium | 163 selection controls toggled off correctly. In 27 cases the route retained a different contextual app or component. For Orders, clear Order Ledger and then choose Contract. The selected Contract opens at orders-db even though the inspector is back on Orders. | Preserve an explicit return context or clear it with the selection. From an unselected application, open the agreement summary. From a selected component, name the destination, such as **Order Ledger in S3**. |
| E9 | Medium | Orders offers both Walk through and Walk through Orders. They start different tours. | Use one menu with concise outcomes, step counts and an exit that restores the starting context. Test both tours from a non-default application and component. |

## 3. Maps and visual hierarchy

| ID | Priority | Observation | Recommendation and check |
|---|---|---|---|
| E10 | Medium | [Banking Information flow](bank.png) moves right through Event Publisher, then left to Settlement. Writes to and Event binds to share space with Produces and Consumed by. | Use the same lens conventions as Contract Architecture. Keep the functional path primary, make persistence and broker context optional, and label the direction change. Preserve one logical event and the shared transport. |
| E11 | Medium | Banking Shared resources calls the number of connections Impact. Shared MSK has two direct clients. The partition increase affects both, while the settlement group change has a narrower scope. | Rename the column **Direct connections** and offer scenario-specific Impact. Verify the group change never implies a publisher change. |
| E12 | Medium | The Billing desktop diagram leaves roughly 375 px of empty canvas above the first boundary at 1440 × 1150. Its compact equivalent repeats Billing API, Invoice and Invoices in successive cards. | Fit sparse graphs to their content with a bounded top inset. On phones, show a single connected path with expandable details. Keep one selectable instance of each responsibility in that path. |
| E13 | Medium | Orders Technology and Connectivity both switch off on refresh. They are absent from the URL. | Preserve diagram controls, grouping and selection in a shareable view. Reset only incompatible options and explain any removed selection. |
| E14 | Medium | In the 390 px Orders Information view the sixth object starts near y=2497. The Orders tab strip spans 526 px. The selected Inventory tab did scroll into view on refresh. | Add object search or a compact index and a visible overflow affordance. Preserve the current tab reveal behavior and horizontal focus movement. |
| E15 | Medium | At 1440 px, the close control measured 26 × 16 px in sampled inspectors. Ecommerce relationship labels measured 52 × 20 and 73 × 20 px. | Enlarge the clickable area independently of the glyph, maintain edge spacing, and provide visible focus and a keyboard equivalent for every map label. These are measurements, not a formal accessibility conformance ruling. |
| E16 | Low | Capabilities restates identical app and capability names in several Banking rows. Inventory gives useful component counts but little explanation of why the group matters. | Add one sentence of business outcome, owner, related workflow count and drill-through to evidence. Keep the capability reusable. Avoid duplicating its full definition on the application. |

## 4. Regression examples to keep

- **Transaction Processing** should keep one logical Ledger and expose primary and recovery through technical views. Record replication direction and binding direction separately.
- **Settlement Processing** should show settlement-v1 and settlement-v2 on the exact consumer binding, while S1 stays pinned.
- **Operations Portal and Regulatory Reporting** share a cache. Keep them out of the focused ledger change unless an actual path reaches them. Retain them in the full inventory.
- **Orders** should show the writer-to-reader change for Reporting without suggesting that Orders API stopped writing. Preserve the different Order Summary and Order Export responsibilities.
- **Billing** should retain S1 while exposing new platform obligations and downstream validation.
