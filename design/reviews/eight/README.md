# Eight-entity prototype verification

The [walkthrough](../../../README.md#walkthrough) links to the running examples. Captures use the [Playwright journey script](../../../web/eight-check.cjs).

| Fixture and view | Desktop | Tablet | Phone |
|---|---|---|---|
| Orders 1.0.0 S2 to S3 | [1440](orders-compare1440.png) | [1024](orders-compare1024.png) | [390](orders-compare390.png) |
| Data modernization 1.0.0 | [1440](orders-partial1440.png) | [1024](orders-partial1024.png) | [390](orders-partial390.png) |
| Data modernization 0.9.0 | [1440](orders-production1440.png) | [1024](orders-production1024.png) | [390](orders-production390.png) |
| Ecommerce 1.0.0 P3 | [1440](ecommerce-realizations1440.png) | [1024](ecommerce-realizations1024.png) | [390](ecommerce-realizations390.png) |
| Banking 1.0.0 P3 to P4 | [1440](banking-compare1440.png) | [1024](banking-compare1024.png) | [390](banking-compare390.png) |

## Target review

[Desktop](target1440.png) · [Tablet](target1024.png) · [Mobile](target390.png)

The [Target checks](../../../web/target-check.cjs) cover the partial contract, Reporting's writer-to-reader change, scoped Definition, links to M04 acceptance requirements, Back, reload, deselection, unchanged hosting with changed connectivity, and a Banking consumer-group edit. Contract intent applies to the authored baseline-to-target pair. Other comparisons show observed differences. “Unchanged” makes no claim about how the value was originally authored. Each comparison uses the stored architecture states. This UI does not establish a new baseline or promote selections.

## Recorded checks

- `just test` passed Go vet and TypeScript.
- `just e2e` passed in an isolated project. 653 routes at each of 1440, 1024 and 390 pixels produced zero reported issues. Focused tests also exercised selection, filters, history, state isolation, governance, draft validation and four journeys. The API promotion race produced one success and one stale response.
- `just test-blueprints` passed isolated append, stale write, restart, rollback and rebuild checks. TestPersistedGraph verified 112 records, 484 nodes and 1,585 edges. It compares Private API impact, eligibility and relationships across rollback and rebuild.
- `just up` and `just check` passed. PostgreSQL reported eight managed kinds. The browser script passed again on the local installation at all three widths.

## Boundaries

The historical platform and application URLs use a diagram projection. S and P labels point to embedded states. Technology and shared-service labels on those diagrams are presentation aliases. The record views expose exact pins. Standalone retired records have no independent revision history in the new dataset.

The dataset is synthetic. External service identity across independent contracts is tested with a second agreement in Go. The live Ecommerce and Banking examples deliberately use different brokers. The output type checker uses conventions for named outputs including ARN and port. Production validation resolves partial external endpoints using the combined selections. The rebuild check simulates interruption with transaction rollback. It does not kill a running database. Authentication, assessment execution and infrastructure reconciliation remain outside this prototype.
