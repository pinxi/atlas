# Atlas interface guide

Use the existing React components and the CSS in [enterprise](../web/src/enterprise). Reuse Lucide for controls and the local AWS icons for technology. The shell defines ink, dim, line and accent as CSS variables. Navy identifies navigation, blue identifies actions and selection, and gold identifies information objects. Keep text or line weight alongside color cues.

| Region | Convention | Implementation |
|---|---|---|
| Rail | Group directories by business, architecture and technology. Search spans all groups. | Explorer, FindEntity |
| Header | Breadcrumb, entity name, platform snapshot and actions, then perspectives. | Explorer, shell.css |
| Directory | Search and filter above named columns. Keep history scoped to the list entry. | Directory |
| Map | Active edges and immediate neighbors stay visible. Clear selection returns to the full graph. | Maps, maps.css |
| Inspector | Start with YAML. Give evidence and effective values their own controls where available. Escape dismisses overlays. | Inspector, Workflow, Orders, BankingPreview |
| Journey | Separate logical flow and technical binding. Scope enterprise results to selected pins. | ObjectDetail, Orders |

At narrow widths the rail and inspector become overlays. Keep the snapshot beside the entity, show the immediate parent in breadcrumbs and stack dense rows. Exercise keyboard search, empty results, absent snapshots and Back at desktop and mobile sizes.
