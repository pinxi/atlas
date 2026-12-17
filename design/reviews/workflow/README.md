# Conditional paths

[Before](before.png) · [After](after.png)

After clicking Display rejection, the user needs to recover the decision that led there. A single selected step did not distinguish the upstream branch from the other steps.

## Chosen direction

[Klaviyo](https://mobbin.com/screens/f6465633-16e9-4618-abbb-9e544c3d6e20?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) puts a path beside its branch diagram and outlines the traversed steps. Atlas places a clickable path above the diagram to preserve the inspector and lane labels. Following a step traces its unambiguous predecessor chain. A join stops the trace unless an incoming transition was explicitly selected. The path represents the model, never an observed execution.

## Alternative

[Quo](https://mobbin.com/screens/e7235bad-1e4c-41f2-97ac-2294af29cfc8?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places condition labels directly on the branches. Atlas already does this. Labels alone do not carry the upstream path to a selected outcome.

The Mobbin examples inform layout only. Atlas supplies its own semantics, controls, colors and wording.

## Verification

Open the rejected outcome. The path includes invalid, excludes Persist order and lets the reader return to Validate order. Hiding Decisions hides condition text in both places.

See [functional checks](../../../web/functional-check.cjs).
