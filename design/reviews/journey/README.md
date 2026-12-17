# Transaction handoff

[Before](before.png) · [After](after.png)

A reader needs to distinguish Event Publisher → Transaction Completed → Settlement Worker from the underlying MSK binding. The broker and consumer group sat inside the logical exchange lane.

## Chosen direction

[Amazon Web Services (AWS)](https://mobbin.com/screens/664cccf0-615d-48dd-a761-f4853293f09a?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) EventBridge Pipes aligns the stages horizontally above their technical details. Keep the two direct declarations and event together, then show the broker, topic and consumer group in a full-width binding section below. Selecting Shared MSK retains the platform snapshot. Reading direction does not change the stored CONSUMES relationship.

## Alternative

[Clay](https://mobbin.com/screens/e9abc561-b1b1-4c22-9a00-607f779ff2cd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) uses a vertical graph and a side panel for workbook details. The Atlas inspector already occupies that side. Narrow layouts stack the handoff before the binding.

The Mobbin examples inform layout only. Atlas supplies its own semantics, controls, colors and wording.

## Verification

Follow P4 into Shared MSK on a phone-sized screen and check the route. Compare the displayed group with the selected snapshot. Direct declarations supply no workflow lineage.

See [functional checks](../../../web/functional-check.cjs).
