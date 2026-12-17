# Atlas governance

## Architecture agreements

The [Orders agreement](api/explorer/orders-data-modernization.yaml) defines sign-off and evidence obligations in the specification. Its governance JSON contains four append-only collections. These entries do not create graph records. External systems own assessments and authorization.

Send a JSON body to `POST /api/entities/ArchitectureContract/orders-data-modernization/1.0.0/reviews` using the current audit sequence. An illustrative external receipt follows.

```json
{
  "expected": 1,
  "collection": "evidence",
  "entry": {"requirement": "ER-03", "reference": "EXTERNAL-123", "result": "Passed"}
}
```

All entries require a reference. Use `approvals` with an approval requirement ID and decision, `evidence` with an evidence requirement ID and result, or `exceptions` and `certifications` with status. The server stamps recorded time and the specification digest. Agreement approvals count only for the matching digest and obligation. Outcome acceptance is separate. No receipt executes a test, waives a finding automatically or promotes a snapshot.

## Other catalog records

Each revision carries its own `governance` object in PostgreSQL. The prototype configures required approval domains when authoring records. The Blueprint fixtures require Architecture. An empty `requiredDomains` array means “Not required”. Architecture, Security, Operations, Engineering and Business are available for any entity type.

## Recording evidence

Append to `POST /api/entities/{kind}/{id}/{version}/reviews` with the concurrency token from the record. The decision fields below illustrate renewal of a Core certification using synthetic evidence.

```json
{
  "expected": 1,
  "type": "certification",
  "domain": "Engineering",
  "status": "Approved",
  "actor": "Example Engineering",
  "reference": "EXAMPLE-345",
  "effectiveOn": "2026-12-16",
  "reviewBy": "2027-12-16",
  "notes": "Revalidated the Terraform module for Auto Scaling."
}
```

- Choose `review`, `certification` or `exception`. Each has an independent append-only history. The legacy Blueprint action defaults to an Architecture review.
- Each entry records an Approved, In review, Rejected or Withdrawn decision. An effective date may be today or earlier, in UTC. A next review date is optional for reviews and required for certifications and exceptions. It must follow the effective date.
- The latest entry in each domain and history wins. Backdating before that entry fails. On the same effective date the later append wins.
- Atlas records the UTC timestamp and SHA-256 digest of the authored specification encoded as Go JSON with sorted object keys. Editing metadata preserves the digest. Editing the specification leaves evidence intact and flags outdated decisions. Changing a dependency's evidence affects the dependency check independently.
- Entering a reviewer records a claim about an external decision. Authentication, authority checks and deployment enforcement are outside this prototype.

## Reading the results

`GET .../eligibility` returns `approvalStatus` for the requested revision, individual required domain statuses and advisory findings. Approval requires all required domains to have current approval. The most serious outstanding result determines the label, ordered from Rejected, Withdrawn, Expired and Specification changed to In review and Not reviewed. Approved evidence remains current through its review date.

The eligibility check follows composition, membership, specialization, implementation, specification, requirements, consumption, binding and connectivity links from Memgraph, retrieving governance from the catalog. Each missing or noncurrent required review and each noncurrent certification produces a finding with a path and available evidence. A current exception on the same record and domain accompanies the finding for human assessment. Exceptions never silently clear findings. Any finding sets `eligible` to false. All actions remain available subject to normal record validation.

`GET .../impact` follows the same dependencies in reverse. Both traversals choose one deterministic breadth-first path per reachable record. Embedded nodes appear along the path. Scoped connections belong to their specific snapshot so another snapshot sharing the same endpoint cannot inherit those connections. Inspect direct relationships to see all individual bindings.

In the December 2026 example, Private API 1.0.0 has Architecture approval. Its path through Compute reaches Auto Scaling Core, whose Engineering certificate DEMO-ASG expired after January 1, 2025. The Blueprint keeps its own approval and reports the Core finding. Opening the Core’s impact shows the reverse path. A fresh Engineering certification on that Core resolves that finding across consumers without changing their reviews.
