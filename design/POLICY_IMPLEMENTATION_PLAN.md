# Atlas implementation and verification

The [architecture model](ATLAS_METAMODEL.md) is the guide to the working catalog. The prototype uses one Explorer and a fresh PostgreSQL journal. It starts with a Released version `0`, four released [Fraud Detection agreements](ATLAS_METAMODEL.md#fraud-assessment-and-alert-delivery), [Atlas Foundation](ATLAS_METAMODEL.md#atlas-and-the-architecture-catalog) and 13 example proposals. Older volumes remain separate. The examples are selectable Contracts in the existing views.

## 1. Graph resolution and architectural correctness

**Implemented.** The shared registry maps seven relationship types to record fields and embedded nodes. A flat binding has a source and target, with a local ID only when the choice needs a name. The resolver checks capability support at the selected boundary. Inheritance protects mandatory inputs, fixed values and constraints. Blueprint advisories keep distinct subjects and paths.

**Verified.** `TestDecisionSeparateExposurePaths` removes Reporting's old dependency while moving Order Ledger to Enterprise Database. Reporting never reaches that provider. `TestDecisionBlueprintSharedWarnings` and `TestDecisionBlueprintMultipleOrigins` check shared pins and path retention. `TestDecisionStorage` changes a pin without changing relationship counts and checks recovery from PostgreSQL.

**Limit.** Missing definitions or ambiguous offerings need clarification. Atlas has no confidence score. The graph describes architectural intent. Observed network traffic falls outside the model.

## 2. Policy and requirements

**Implemented.** Reusable Policies compose with `INCLUDES`. `REQUIRES` records input and output conditions and `SCOPES` limits their applicability. Providers declare visibility. The graph identifies who must satisfy each condition through their selected connection. A direct selection can carry both provider and consumer duties. The API compares changed, replaced and removed conditions and retains the original path. The Inspector shows effective requirements and capability coverage.

**First journey.** Open [Orders Secrets Rotation](http://localhost:18081/#entities/Contracts/orders-secrets/1/Dependencies). Workload v1.0.1 requires Workload Security v2, which includes Dynamic Secrets v2. The proposed maximum drops from 24 hours to one hour. No other team is repinned. Follow the source links, review the required Security sign-off and preview a lifetime in the Contract's binding configuration.

| Declared lifetime | Review |
|---|---|
| Omitted | Unknown. The production baseline explicitly records the gap. |
| 24 hours | Conflict with the one-hour limit |
| 1 hour | Required. External validation still applies. |

**Verified.** `TestDecisionSecrets` covers publication, adoption and an independently effective rule. `TestDecisionScopedContractPolicy` checks provider and consumer placement and scope. `TestDecisionOfferingConditions` limits Billing's idempotency requirement to the relevant consumer. `TestDecisionDirectSelectionRoles` keeps a direct need off the shared hosting path. `TestDecisionInformationStorage` and `TestDecisionInformationPublication` trace employee data and exercise permitted transformation, redistribution and missing lineage.

**Limit.** Atlas describes required checks and approver roles. Actual authorizations, tests and artifacts remain external. A declared requirement or an allowed transformation is not proof of compliance.

## 3. Contract changes and release

**Implemented.** An architect authors a delta against a captured baseline. Inline removal, configuration patches and replacement have distinct semantics. The journal preserves the agreement at Build and rechecks it at Validate and release. A frozen agreement cannot point to an editable draft. Stale writes and incompatible concurrent changes leave production untouched. The review distinguishes its original baseline from the state immediately before release.

**Verified.** `TestDecisionIndependentReleaseOrder` compares final selections and graph edges after both release orders for Reporting Isolation and Enterprise Database RDS Adoption. Only Reporting needs lag reassessment. Billing has technical exposure. `TestDecisionFlatBindings` adds and removes the recovery ledger without changing callers. `TestDecisionCombinedRoadmap` keeps GPU and high-memory alternatives separate. `TestDecisionLifecycle` and `TestDecisionImmutablePins` cover the freeze, revisions and mutable pins.

**Limit.** Only a new agreement can change Released production. A metadata edit that would invalidate it is rejected. Performance parity, workload compatibility and settlement reconciliation require external assessment. Production is the sole environment modeled.

## 4. Existing Explorer

**Implemented.** Roadmap uses Contracts, Changes and Map. Contract Architecture compares the selected states. Impact separates architectural impact and technical exposure, while Dependencies explains applicable conditions and supporting paths. Agreement shows criteria, gaps and the YAML editor. Preview and saving keep the architect on the selected perspective. Data Explorer shares its selection and filters across Records, Graph and Schema.

The same catalog supports Orders, Commercial Banking, Market Risk and Corporate ERP. The browser checks exercise deep links, refresh, Back, node toggles, the Inspector, Blueprint variants, provider navigation, combined previews and isolated releases. See [engineering checks](ENGINEERING.md) for how to verify the current catalog.
