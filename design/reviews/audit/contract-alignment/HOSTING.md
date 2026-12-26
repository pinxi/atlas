# Alternative hosting acceptance

Both drafts pin the published S2 architecture and remove their own cluster and placement bindings. Each retains the other storage, access and information responsibilities. The Enterprise Compute selection remains available to the other consumer.

## Market Risk

[Review the Batch proposal](http://localhost:18081/#entities/Contracts/risk-batch/1.0.0/Impact/Definition/target/from:S2). SFTP intake hands a completed upload to the snapshot function. The workflow branches to rejection on incomplete, stale or inconsistent inputs. Verified close data and positions feed the calculation. The profile keeps the snapshot ID, source and positions checksums, model version, simulation seed and close time.

S2 requests four concurrent Kubernetes workers of 512 GiB each. A pool of eight nodes offering 496 GiB each has 3,968 GiB total, yet cannot host one worker. Atlas checks whole workers per node and then checks the node count. The Batch proposal retains the request and changes submission and authorization. The external capacity and replay report must demonstrate concurrency, rejection before submission, reproducible outputs and the absence of out-of-memory failures.

## Corporate ERP

[Review the Fargate proposal](http://localhost:18081/#entities/Contracts/erp-fargate/1.0.0/Impact/Definition/target/from:S2). S2 requires restricted placement. The private Fargate service retains a one-day inbox and a 60-minute privileged session limit. Security Engineering must verify expiry, revocation, log redaction and zero unauthorized reads from Risk with synthetic data.

Both drafts require independent ER-02 evidence and AP-03 acceptance. Published approvals do not certify a new hosting arrangement. Atlas records the requested controls and reports missing evidence. The assessments run externally.

Run `go -C api test ./explorer -run '^Test(ComputeSelection|AlternativeHostingObligations|BlueprintProposals|PlatformPlanSettings)$'` to replay the model checks.
