# Atlas end-to-end design review

17 December 2026 · Ecommerce and Commercial Banking · Local Chromium prototype

See the [phased implementation plan](PLAN.md) for sequencing, acceptance checks and regression coverage.

**Fix the trust issues before changing the visual design.** A reviewer can start on one scenario, follow a link and reach a different decision without realizing it. The most urgent problem is a Banking edit that appears to save and then disappears.

## Review by area

The four sections cover 41 review items. Some share a cause. Each section links to examples and describes a proposed improvement.

| Area | Items | Start here |
|---|---:|---|
| [Enterprise Explorer](explorer.md) | 16 | Walk from Billing through the Platform, Application, Workflow, Information and Contract views. Review navigation, selection, mobile layout and map readability. |
| [Roadmap and Contracts](contracts.md) | 9 | Follow a change through Agreement, Architecture, Dependencies and Impact. Check the selected source and target after each jump. |
| [Blueprints, Products and Capabilities](technology.md) | 7 | Inspect Private API revisions, approval evidence and consumer roles. |
| [Data Explorer and records](data.md) | 9 | Compare active and historical revisions, then explore Graph, Neighborhoods, Schema and the inspector. |

## Recommended order of work

| Priority | Observed problem | Acceptance check |
|---|---|---|
| Blocker | [Banking P4](p4.png) offers a draft save against a superseded revision. The visible group reverts to settlement-v2 on reload. | Make the published state read-only. For an editable draft, save and reload the same revision and binding. Verify the published and historical values remain unchanged. |
| High | [Ecommerce P3](payment.png) presents Payment Request as proposed. Billing S1 is retained but participates in the platform exchange. The local and platform versions of Place Order differ. | P2 and P3 show their own pinned exchanges. P3 shows the eight-step platform workflow with Billing alongside the six-step Orders definition. Record opens the displayed version. |
| High | Banking Agreement can jump from P3 → P4 to P2 → P3. Browsing Private API 1.1.0 changes the saved Ecommerce selection to P5. | Keep platform, revision and comparison stable through links, Back and refresh. Require an explicit action to switch context. |
| High | [Dependencies](contract-state.png) labels incorporated states as Components across all seven scenario targets. Two Impact options share a name. | Show the state type, owner and transition consistently in Graph and List. Distinguish Ecommerce P3 → P4 from Orders S3 → S4. |
| High | [Latest](data-latest.png) can surface superseded drafts. [Blueprint approval](t-approved.png) omits an inherited certification issue. | Separate current production, newest revision and historical status. Show approval alongside dependency eligibility and its evidence path. |
| High | [Full graph](data-graph.png) opens with seven of 414 nodes fully visible. The [mobile inspector](data-mobileopen.png) covers most of the map. | Start with a meaningful neighborhood or grouped overview. On mobile, keep the selected node and an obvious path back to the graph visible. |
| Next | Search misses IDs and exchanges, deselection can retain hidden context, and empty perspectives direct users to unavailable actions. | Search by name or ID. Clear selection and verify the next link. Give baseline-only views a useful next step. Then address tab visibility, touch targets and repetitive diagrams. |

## What to preserve

- Keep Roadmap as the entry point for comparing scenarios. Show which change belongs to the platform, which is incorporated and which retained application needs validation.
- Keep the Banking primary, recovery and shared boundaries. Show one logical Ledger and explain the two implementations through the technical lens.
- Retain conditional workflow branches, AWS icons and click-again deselection. Reuse those cues consistently across map and inspector.

## Verification and limits

| Check | Result |
|---|---|
| [Desktop route inventory](routes.csv) | 1,351 distinct URLs from 172 entry points, including 113 revisions, nine directories, eight platform states and six applications. No HTTP or JavaScript errors or outer document overflow detected in this pass. Control counts are rendered instances. |
| Perspective checks | 14 Contract revisions × five perspectives, 833 visits across 99 other revisions, and all 19 Blueprint directory entries × seven perspectives at desktop and phone widths. These checks overlap the inventory. |
| [Selection checks](selection.csv) | 163 paired activations across 21 P3 screens. All toggled on and off. In 27 cases the URL retained a different context. The Orders Ledger example also changed the next Contract destination. |
| Responsive checks | 653 cases each at 1440, 1024 and 390 px. Six missing-inspector assertions on Banking P2–P4 at the two larger widths. Desktop recheck found the Roadmap panel on all three. Update the legacy inspector selector to recognize and verify the Roadmap panel, then rerun both widths. |
| Interaction scripts | 26 browser check scripts exercised, with writes confined to isolated datasets. After retries, two checks remained unresolved. The binding save failed twice. The diagram check reported the six assertions above. |

This was a broad route sweep with targeted interaction testing in Chromium. It does not establish that every control combination, write path, keyboard sequence, screen reader interaction, browser or visual collision has been verified. Follow up with keyboard-only navigation through menus, dialogs and graphs, focus restoration after inspector close, zoom and touch testing, and a save–reload check for every editable record type. No product behavior was changed in this review.
