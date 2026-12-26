# Design backlog

The [core alignment plan and verification](reviews/audit/core-alignment-plan.md#verification) cover architectural consistency, Contract completeness and interface simplification from the [core model review](reviews/audit/core-alignment.md).

The [five-phase implementation plan](reviews/audit/PLAN.md) covers all 41 findings from the [end-to-end Atlas review](reviews/audit/README.md). See [verification and captures](reviews/audit/after/README.md).

Two data decisions remain open. Confirm the accountable owners of agreements marked **Owner unconfirmed**. Ask Billing's business owner whether invoice issuance is measured independently of payment authorization before adding another capability.

The [decision log](DESIGN_DECISIONS.md) records the completed workbench and perspective passes. The original [diagram critique](../DIAGRAM_REVIEW.md) is the baseline.

## Further evaluation

- Observe an architect tracing an unseen application without the walkthrough. Record where they need help distinguishing an exchange from its binding. The current checks exercise synthetic examples.
- Test the workflow view with a join and more than one incoming path. The current trace stops when a predecessor is ambiguous.
- Evaluate duplicate entity names in a larger catalog before adding advanced filters. The current directory filter uses one context.
- Review field-level lineage separately if the model acquires explicit transformation evidence. Workflow sequence alone is insufficient.
