# Atlas implementation plan for the 41 design findings

Status — Implemented in five phases. See [verification, captures and outstanding data decisions](after/README.md). Each row below describes one review item. Overlapping findings share an implementation and have separate checks.

| Order | Phase | Findings | Exit condition |
|---|---|---:|---|
| 1 | Data integrity | 4 | Only the intended draft can change. Active, superseded and historical revisions are distinguishable. |
| 2 | Architectural accuracy | 9 | Each view explains the same pinned architecture and identifies its scope. |
| 3 | Navigation consistency | 10 | Following a link, clearing a selection or reloading preserves the decision being reviewed. |
| 4 | Graph readability and interaction | 8 | Reviewers can orient, select and inspect on desktop, tablet and phone. |
| 5 | Discovery and content | 10 | Search, record perspectives, guidance and empty states answer the user's next question. |

IDs refer to [Explorer](explorer.md) E1–E16, [Contracts](contracts.md) C1–C9, [Technology](technology.md) T1–T7 and [Data](data.md) D1–D9. Data IDs follow the original table from top to bottom. Counts and version examples are regression fixtures for the reviewed dataset. Derive values from records in the product.

## 1. Protect data and clarify revision status

**Ship E3 first, independently.** Reproduce the failed write in an isolated dataset. Trace the same revision through `api/explorer/reviews.go`, `compat.go` and `BankingPreview.tsx`. Block unsafe writes server-side even if an older client submits them. If the catalog has no eligible draft, leave the editor read-only and use a test fixture for the successful path.

| ID | Implementation | Acceptance check |
|---|---|---|
| E3 | Replace the hardcoded Banking revision with the explicit Contract revision, state, binding and expected prior value. Validate editability and perform a conditional update. Show success only for the saved draft. | Published P4 is read-only. Reject superseded, stale and mismatched requests without writes. Save a unique group in an active draft, reopen it and verify published P3, P4 and history are unchanged. |
| D1 | Share active and superseded status across Records and the directory. Rename Latest to Highest version. Add Active only and replacement links. | The fixture shows 14 revisions, 10 identities by highest version and nine active identities. Superseded drafts remain discoverable and clearly marked. |
| C6 | Use the same rules in Contract headers and history. Label former production designations historically and expose the replacement. | Archived Orders modernization 0.9.0 cannot appear current. Its replacement opens at the referenced revision. |
| D6 | Review missing accountable owners on active agreements. Record verified ownership or an explicit outstanding exception. Keep subject and owner distinct. | Group by Owner accounts for every active agreement. Preserve historical metadata and never infer an owner from the subject name. |

**Gate** — Add API rejection and persistence cases. Update `binding-check.cjs` to exercise both the read-only and editable paths. Run the affected cases in `contract-directory-check.cjs` and `data-check.cjs`. Block further write-enabled releases on a failed read-back.

## 2. Resolve the selected architecture consistently

Build on Phase 1's revision rules. Start with Ecommerce P2 → P3. Trace the resolved Contract data into `Maps.tsx`, `Inspector.tsx`, `Directory.tsx` and `ContractRelations.tsx`. Reuse existing resolution and relationship evidence. Remove per-screen guesses. Keep platform participation separate from application declarations.

| ID | Implementation | Acceptance check |
|---|---|---|
| E4 | Display plan baseline, selected platform state, incorporated application state and desired production pin independently. | A reviewer can explain Ecommerce P3, Orders S3 and production S2 together without treating P1 as the current production pin. |
| E1 | Derive payment and event exchanges from the selected platform Contract in maps, information, dependencies and inspectors. Show Billing's platform participation beside its own S1 responsibilities. | P1–P2 have no active payment binding. P3–P5 show Payment Request, Payment Decision and Order Created with their own evidence. Billing stays S1. Distinguish consumption from routing. |
| E2 | Show workflow scope and pinned version. Provide an explicit application/platform switch and open the displayed revision in Record. | Orders S3 shows six steps at v1.0.0. Ecommerce P3 shows eight at v2.0.0 including Billing authorization and the decision path to Persist order. P2 Record opens v1.0.0. |
| C1 | Resolve incorporated state nodes against their owning Contract revision. Qualify repeated S1 labels with application and revision. | Graph and List agree on identity, type and owner across four Ecommerce and three Banking scenarios. No incorporated state appears as a Component. |
| C7 | Highlight the incorporated pin in Roadmap links. Show where other proposals are actually used. | Ecommerce P3 identifies its Orders revision and distinguishes the P5 proposal even when both contain S2 → S3. |
| C3 | Group Impact scenarios by platform and incorporated application. Show each transition and its defining Contract. | Scale Order Ledger reads clearly distinguishes Ecommerce P3 → P4 from Orders S3 → S4. Each opens its own comparison. |
| E11 | Rename the shared-resource count Direct connections and link separately to scenario Impact. | Shared MSK has two direct clients. Partition scaling reaches both. Changing the settlement group leaves the publisher unchanged. |
| T3 | Split capability providers from requirements. Trace the requiring step, performer and relevant state. Count Contracts separately from state occurrences. | Payment Processing identifies Billing as provider and Place Order v2 authorization as a requirement only in applicable states. |
| T2 | Show direct approval, inherited eligibility findings and lifecycle separately. Link each advisory to its evidence. | Private API 1.0.0 remains approved with the expired Compute certification visible. Explain 1.1.0 as draft, in review and proposed for a particular adoption. |

**Gate** — Exercise `functional-check.cjs`, `workflow-check.cjs`, `ecommerce-roadmap-check.cjs`, `contract-impact-check.cjs`, `banking-impact-check.cjs`, `topic-impact-check.cjs` and the affected Blueprint checks. Compare the actual pins and paths in each view. Capture P2 and P3 side by side.

## 3. Preserve navigation and selection

Use Phase 2's exact identities in links. In `Explorer.tsx` and the existing route helpers, separate explicit platform selection from a record being inspected. Preserve compatible deep links. Restore the originating directory and filters on Back. Explain any fallback when a revision lacks the selected state.

| ID | Implementation | Acceptance check |
|---|---|---|
| T1 | Open a catalog Blueprint by identity and revision. Only an explicit platform choice updates saved platform context. | From Ecommerce P3, open Private API 1.1.0, switch variants, refresh and return. P3 survives. A referring Contract remains available. |
| C2 | Route Agreement's diagram action to the same Contract map and give Roadmap its own action. Share comparison defaults. | Banking P3 → P4 stays on the settlement change through both paths. Unqualified Ecommerce links agree with Architecture. |
| C4 | Retain compatible comparisons across revisions. On incompatibility, name the missing pair, show the fallback and offer a return action. | Switch Orders 1.1.0 S3 → S5 to 1.0.0 and back. No silent substitution. Also verify a compatible pair. |
| E8 | Clear hidden component context alongside selection. Preserve explicit return context separately. | Replay all 163 paired selections and inspect the 27 changed routes. Clearing Order Ledger opens the Orders agreement summary. Selecting it opens its named S3 destination. |
| E5 | Count direct and incorporating agreement identities separately from revisions. Expand pins and archived rows on demand. | Orders shows one direct and one incorporating agreement across three linked revisions. Billing distinguishes one direct from two linked revisions. |
| E7 | Use Linked Contracts, Open selected Contract and View raw record consistently in both shells. | From Platform and Application, each action reaches the expected list, selected implementation or raw record. Back restores origin. |
| T6 | Preserve rail, breadcrumbs and filtered return links for Product, Capability and Blueprint handoffs. Mark raw-record transitions. | Back from a Networking result restores all three matches. Opening Blueprint Contracts retains the referring context. |
| E13 | Encode map layers, grouping and selection in shareable links. Reset only incompatible choices. | Orders Technology and Connectivity survive reload and a copied URL. Explain removed selections after scope changes. |
| C8 | Preserve Dependencies mode, node and category filters. Label counts as relationships and separate containment, lineage and technical links. | P5 Graph with S5 selected reopens identically. List and Graph counts agree for the same filters. |
| T7 | Persist consumer mode, usage, filters and node in the route. Label each panel's filter scope. | Payment Processing List with Target selected reloads with the same single revision. Back restores the previous investigation. |

**Gate** — Extend `navigation-check.cjs`, `links-check.cjs` and `explorer-check.cjs` with direct entry, Back, Forward, reload and copied-link checks. Verify destination content and saved platform state as well as the URL. Replay [selection.csv](selection.csv).

## 4. Make graphs and inspectors usable at each width

Keep the existing visual identity, AWS icons and functional/technical lenses. Build on stable navigation so layout changes preserve the selected evidence.

| ID | Implementation | Acceptance check |
|---|---|---|
| D2 | Start large results in expandable type groups. Add search-to-focus and Fit selection alongside whole-graph Fit. Qualify repeated nodes and accessible action names by parent and revision. | All 414 fixture nodes remain reachable. Distinguish both Order Ledgers and three Private API expansion controls without guessing. |
| D4 | Explain empty neighborhoods with depth, direction and filter scope. Offer a guided step through states or implementations. | Banking composition shows three one-hop neighbors. Empty one-hop lenses explain why. Two-hop All relationships reaches 49 neighbors while retaining the anchor. |
| D3 | Collapse mobile details to a summary on entry to Graph. Preserve center and zoom when reopening. | At 390 × 844 the topic-scaling neighborhood, anchor and controls are immediately visible. |
| D5 | Pin inspector identity and tabs. Collapse long capability lists beneath them. | On Private API 0.9.1, keyboard focus reaches Definition before ten capability links. All four tabs remain reachable while scrolling. |
| E10 | Give Banking a consistent functional reading direction. Move persistence and broker detail into optional technical layers. | Follow Publisher → Transaction Completed → Settlement once. Turning on Shared MSK reveals the binding without duplicating the event. |
| E12 | Bound whitespace for sparse maps. Render one expandable connected path on compact layouts. | Billing desktop begins near the top of the canvas. Mobile shows each selectable responsibility once per path. |
| E14 | Add a compact information index and visible tab overflow affordance. Retain active-tab reveal and keyboard movement. | At 390 px reach Orders' sixth object directly. Inventory remains visible and focused after refresh. |
| E15 | Enlarge interactive areas for close buttons and edge labels. Preserve edge spacing, keyboard activation and visible focus. | Check pointer hit areas, adjacent labels, Enter/Space, Escape and focus return at all widths. |

**Gate** — First update `diagrams-check.cjs` to assert the actual Roadmap inspector and selected content, retaining failure on a missing panel. Recheck the six prior failures. Run `data-check.cjs`, `inspectors-check.cjs` and `banking-map-check.cjs`. Compare captures at 1440, 1024 and 390 px. Check keyboard-only operation, touch and zoom separately.

## 5. Improve discovery, terminology and empty states

Use the same scope, relationship roles and return paths established above. Deliver T4 with D9 and T5 with D8 to avoid duplicate implementations.

| ID | Implementation | Acceptance check |
|---|---|---|
| E6 | Search IDs and platform-only objects, normalize punctuation, rank exact and current matches and offer all-catalog search. | At P3 find Order Created and private-api. Enter opens the intended revision. Back restores both search scopes. |
| E9 | Consolidate guided tours into one menu with outcomes and step counts. | Start both tours from a non-default component. Exit restores the original application, selection and tab. |
| C5 | Suppress inactive inspectors and empty acceptance actions. Link retained applications to relevant platform impact. | Check all four baseline applications and archived Orders. Billing opens Ecommerce P2 → P3 filtered to Billing. |
| C9 | Consolidate repeated subjects and show state names alongside version pins. | Topic Scaling avoids duplicate target labels. Orders Agreement maps each revision to its state. |
| T5 | Group Provides and Implements separately from prerequisites. Move derivation to History. | Aurora shows capabilities under Provides. Private API lineage remains available in History and the complete Relationships inspector. |
| D8 | Reuse prerequisite filtering in record views. Direct structural links to Composition and explain when a Contract is needed. | Billing Dependencies excludes COMPRISES. Aurora excludes PROVIDES. No relationship disappears from the full record exploration path. |
| T4 | Make Overview meaningful for capabilities. Hide empty perspectives where appropriate and distinguish absent outgoing prerequisites from incoming usage. | Check all 30 capabilities. Payment Processing retains provider and requirement evidence. Validate invoice issuance with a business owner before adding any capability. |
| D9 | Handle direct links to empty specifications with a brief explanation and provider links. Retain raw YAML in the inspector. | API Management opens a useful destination even from its old Specification URL. |
| E16 | Add concise business outcomes, owners, workflow counts and evidence links to Capabilities and Inventory. | Banking rows explain the business outcome without repeating the application name or copying definitions. |
| D7 | Explain eight independent kinds versus 14 total types. Identify embedded and derived types. Document replacement and scenario-label fields with resolved examples. | Schema distinguishes curated properties from a complete schema and explains a superseded Contract and its scenario title. |

**Gate** — Run the affected catalog, entity, agreement, inspector and Data Explorer checks. Verify old deep links, keyboard search and both tours. Record unresolved business definitions as open questions rather than fabricating data.

## Final acceptance

1. Walk Ecommerce P1–P5, starting with Orders and retained Billing. Check payment participation, Reporting's reader change, continued API writes and the P5 proposal's isolation from P3.
2. Walk all three Banking scenarios. Verify one logical Ledger with primary and recovery, the settlement-only consumer change and the separate partition increase. Keep unrelated cache clients visible in inventory and outside the focused ledger impact.
3. Replay the [route inventory](routes.csv), all 26 browser scripts and the 1,959 responsive cases against isolated fixtures. Account for intentional route changes. Record failures and untested paths separately. A successful render alone does not establish correct content.
4. Link each finding to its passing check or manual evidence, include before-and-after captures for changed surfaces and update the design backlog. Keep any unverified finding open.
