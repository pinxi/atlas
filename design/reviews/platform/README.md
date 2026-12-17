# Map selection

[Before](before.png) · [After](after.png)

An architect needs to see which applications exchange Transaction Completed and where the exchange binds. A thin line changed color on selection, but the opposite endpoint stayed unchanged. The same problem appeared around Orders API on the application map.

## Chosen direction

Choose the in-canvas selection cue from [Databricks](https://mobbin.com/screens/f9a2edde-9428-4233-b890-43e46cb8413f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp). It shows where to start when nothing is selected. Atlas keeps the map in place and names the selected item or relationship in the same space. Adjacent endpoints receive an outline and active lines gain weight. Clear selection returns to the whole map. Compact layouts keep the same labels.

## Alternative

[WRITER](https://mobbin.com/screens/39cd0c63-a965-4b59-ad49-039a5968a19d?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) emphasizes a routed path across a whole diagram. Extending emphasis beyond immediate neighbors would suggest a transitive relationship, particularly through the shared broker.

The Mobbin examples inform layout only. Atlas supplies its own semantics, controls, colors and wording.

## Verification

Select Transaction Completed and check both application endpoints, then clear. Select Orders API and locate the related Order Record. The proposed payment exchange keeps its proposal status.

See [functional checks](../../../web/functional-check.cjs).

## Commercial Banking perspectives

The shared header holds the platform, application and component counts, and snapshot picker. The selection cue now appears only when an item is selected. Information flow and Connectivity open directly on the diagram. Shared resources lists connected components alongside the technology and impact count. Selecting a resource carries through to the other perspectives that display it.

[Information flow before](flow-before.png) · [After](flow-after.png) · [Shared resources before](resources-before.png) · [After](resources-after.png)
