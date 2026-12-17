# Private API record

An architect reviewing Private API needs to see exactly what is approved, understand inherited settings, and follow expired evidence to the affected Core. The old overview conveys service composition well. It compresses nine services into a list with no indication which ones Private API added, gives no way to inspect the approval scope alongside a dependency warning, and mixes authored and inherited values in its YAML. Keep this diagram and the Orders breadcrumb intact, with a Record shortcut into the revision.

## Alternatives reviewed

1. A large settings overlay like [Railway](https://mobbin.com/screens/75fda96f-4125-406d-8dc4-b66d03ecf74f?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) would retain the diagram behind the settings. A second inspector leaves little space on tablets.
2. A dedicated settings page like [Twenty](https://mobbin.com/screens/cc124cf7-e2dd-4d79-8577-23fd2232a3cd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) groups fields with useful labels. That structure suits editing but drops the active architecture context.
3. A dedicated detail view like [Better Stack](https://mobbin.com/screens/98d4583d-af08-4b9a-ae2b-01b6a1180d40?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places sections under the resource name with local navigation. Choose this for revisions. Each perspective gets its own URL, even when reached through a dependency. Keep Atlas controls, AWS assets, colors, density and inspector. Reference products inform structure only.

| Problem | Decision | Reference |
| --- | --- | --- |
| Approval text obscures technical risk | A dedicated Governance section presents the decision and the dependency path. Separate domain summaries from the append form and evidence ledger. | [Better Stack](https://mobbin.com/screens/98d4583d-af08-4b9a-ae2b-01b6a1180d40?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |
| A reader cannot tell which values came from Compute | Give authored settings their own Specification view, isolate data entry and show a preview before saving. Keep value origins in the adjacent inspector. | [Better Stack](https://mobbin.com/screens/98d4583d-af08-4b9a-ae2b-01b6a1180d40?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Twenty](https://mobbin.com/screens/cc124cf7-e2dd-4d79-8577-23fd2232a3cd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) |

Placement of the Atlas inspector, path labels, and YAML controls follows the product requirements. All record types share this layout. The Records directory provides a searchable entry when the desired revision has no existing diagram. The existing specialized canvases retain their contextual inspectors.

## Review

| Viewport | Blueprint context | Record detail |
| --- | --- | --- |
| Desktop | [1440](before1440.png) | [1440](after1440.png) |
| Tablet | [1024](before1024.png) | [1024](after1024.png) |
| Phone | [390](before390.png) | [390](after390.png) |

Run `node entity-check.cjs` from the Compose browser to verify perspective navigation, drill-through to Auto Scaling Core, Back, reload, inspector tabs and draft preview. By default the test sends a malformed candidate followed by the original draft and never saves either. The isolated `just e2e` run also saves a draft, edits metadata and appends governance evidence. `node record-routes.cjs` checks every available perspective for one revision of each of the 17 record kinds at the same three widths. Set `CAPTURE=1` and mount this folder as `/reviews` to repeat the detail captures.

[Before and after board](board.html) · [PNG](board.png)
