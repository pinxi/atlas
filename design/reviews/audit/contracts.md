# Contract and Roadmap review

The biggest risk is that two views of the same selection can communicate different architecture. Fix identity and navigation before changing the graph layout.

## High priority

1. **Dependencies misclassifies incorporated architecture states.** In [Ecommerce P5](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Dependencies/Definition/p5/from:p3), List identifies Billing Baseline / S1 and Orders AWS Migration / S5 as included states. Graph calls them S1 and S5 Components. In [Banking P3](http://localhost:18081/#entities/Contracts/banking/1.0.0/Dependencies/Definition/p3/from:p2), three different S1 states appear as identically named Components. Reproduced on all seven top-level scenario targets. [Screenshot](contract-state.png). In `web/src/enterprise/ContractRelations.tsx`, `node()` resolves states only for the root Contract, then defaults other child nodes to Component. Resolve the referenced revision's own state and show application, state and revision on the node. Verify every included state has the same identity, type and owner in both views.

2. **A diagram shortcut changes the decision under review.** In [Banking P3 → P4 Agreement](http://localhost:18081/#entities/Contracts/banking/1.0.0/Agreement/Definition/p4/from:p3), click **Open architecture diagram**. The P3 Roadmap opens on P2 → P3 modernization. The settlement group change disappears. Ecommerce's unqualified Agreement also links to the P5 Roadmap although Architecture defaults to P2 → P3. Link directly to the Contract map for the active pair. Give any separate Roadmap action its own label and restore the same selected scenario.

3. **Two scopes have the same choice in Impact.** In [Ecommerce P3 → P4 Impact](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Impact/Definition/p4/from:p3), the Scenario menu offers “Scale Order Ledger reads” twice. One value is Ecommerce P3 → P4 and the other is Orders S3 → S4. The four Roadmap scenarios become eight choices without explaining incorporation. Group the picker by platform and incorporated application and show each transition beside its name. Preserve one-click access to the defining Contract.

4. **Switching revisions silently changes the question.** From [Orders v1.1.0 S3 → S5 Impact](http://localhost:18081/#entities/Contracts/orders/1.1.0/Impact/Definition/S5/from:S3), choose v1.0.0. The one-change API proposal becomes a ten-change production S2 → S3 comparison. S5 is absent on the older revision. Retain compatible state pairs and explain the fallback when a state is missing. Show the prior pair and offer a way back.

## Medium priority

5. **Baseline-only pages issue impossible instructions.** [Billing Impact](http://localhost:18081/#entities/Contracts/billing/1.0.0/Impact) correctly explains there is no plan, yet the inspector asks for a node selection on an empty canvas. [Screenshot](baseline-impact.png). Billing Architecture also offers “Review acceptance criteria” leading to zero requirements and zero criteria. Collapse the inactive inspector, hide empty review links and offer the linked Ecommerce comparison where Billing is affected. The four application baselines and archived Orders revision all have baseline-only Impact pages.

6. **Historical status is ambiguous.** The [superseded partial Orders agreement](http://localhost:18081/#entities/Contracts/orders-data-modernization/0.9.0/Architecture) shows “Superseded” beside “Published · Current”. Identify the historical designation explicitly, explain the replacement and keep the replacement action visible. Avoid suggesting that this partial agreement is still the preferred choice.

7. **Linked revisions need pin context.** [Ecommerce P3 Roadmap](http://localhost:18081/#entities/Platforms/ecommerce/p3/roadmap) → Contracts includes both published and proposed Orders revisions. Each displays S2 → S3. Highlight the exact revision and state incorporated by P3 and label the other proposal's P5 usage. Let reviewers distinguish the active pin from other available options without opening each revision.

8. **Dependency exploration loses its view on refresh.** Switch [P5 Dependencies](http://localhost:18081/#entities/Contracts/ecommerce/1.0.0/Dependencies/Definition/p5/from:p3) to Graph, select S5 and refresh. The page returns to List. Preserve lens and selection in the deep link. The 48 relationships include structural containment, technical dependencies and state lineage. Offer category filters and identify the count as relationships.

9. **Repeated labels hide scope.** [Topic Scaling Dependencies](http://localhost:18081/#entities/Contracts/banking-msk/1.0.0/Dependencies) offers “target · target”. [Orders Agreement](http://localhost:18081/#entities/Contracts/orders/1.1.0/Agreement) says “Orders · 1.0.0 · Orders · 1.1.0” without mapping versions to states. Use human-readable state names, show each subject once and list version pins under the corresponding states.

## Coverage

Read-only Chromium checks on the running local catalog at 1440 × 1000. Opened Architecture, Agreement, Specification, Dependencies and Impact on all 14 stored revisions, including three superseded revisions. All 70 rendered the main canvas without browser exceptions. A render check verifies page availability only. Switched List to Graph on each of the four Ecommerce and three Banking scenario targets. Additional probes covered Roadmap Contracts, Agreement shortcuts, baseline acceptance, scenario options, revision switching, graph selection and refresh. This pass did not submit edits, execute external actions, or validate every possible filter or node permutation.
