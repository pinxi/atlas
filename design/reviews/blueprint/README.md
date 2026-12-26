# Compute specialization

How does Private API relate to Compute? The parent appeared as a peer, and a global catalog picker competed with the local selector.

## Decision

The header carries the variant, version, family, classification and approval status across all Blueprint perspectives. Architecture opens directly on the diagram. Composition retains the link to the abstract parent. The inspector shows the pinned specialization. Consumers holds the platform and Orders snapshot context.

## Mobbin references

These web screens inform the layout only. Atlas supplies the architecture semantics and labels.

- [Zoho CRM](https://mobbin.com/screens/941d8bf5-9eaa-4f6f-9d70-fb291e65d7c0?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows a parent and child path above file details.
- [Langdock](https://mobbin.com/screens/6835ff25-d1f1-4ecc-a7c0-b5d20c77445e?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows the containing library above a folder title.

## Check

Use Variant to switch from Private API to Compute. Confirm consumable is false in YAML and switch to Private Worker to see its architecture. See [technical-check.cjs](../../../web/technical-check.cjs).

[Before](before.png) · [Earlier family navigation](after.png) · [Current Architecture perspective](architecture.png)


## Capability directory

[Browse Blueprints](http://localhost:18081/#entities/Blueprints) and filter to Databases → Relational Database. AWS and on-premises options share the same capability. The hierarchy follows exact Blueprint specialization references. For example, a recovery pattern can inherit through Regional HA. A private API and a VMware API can appear under the same capability without either becoming a variant of the other.

- The provider and hosting filters narrow the visible patterns independently.
- The directory prefers the current revision and offers one link per Blueprint. A version-specific search can surface a different revision.
- The variant selector only appears when the pattern has relatives. Version choices stay local to the selected Blueprint.
- Open the Orders RDS alternative from Ecommerce Roadmap → Changes. The draft preserves the writer and reader paths. Return to the Roadmap to compare with S4, which retains Aurora and increases the reader count.

[Desktop directory](databases-1440.png) · [Mobile directory](databases-390.png)
