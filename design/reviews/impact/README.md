# Consumer scope

Does an empty Orders state mean no one uses this definition? The original diagram answered only the Orders question.

## Decision

A single filter would hide one scope. Use two named breakdowns together. Enterprise resolves the graph consumer list against both platform pins. Orders retains all five scenarios. Service and Core views match the Blueprints containing that service. Compute includes its specializations.

## Mobbin references

These web screens inform the layout only. Atlas supplies the architecture semantics and labels.

- [Plausible Analytics](https://mobbin.com/screens/12f15104-9505-43e2-9338-3a790d5e3afd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) separates related breakdowns in named panels beneath common filters.
- [Toggl Track](https://mobbin.com/screens/a934aa38-4926-435a-8b35-8d62ff59821d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) groups project and member rows within a single breakdown.

## Check

Open Private Worker consumers. Follow Settlement Worker into its contract. Check that Auto Scaling Core also surfaces Transaction API and Orders API. See [technical-check.cjs](../../../web/technical-check.cjs).

[Before](before.png) · [After](after.png)
