# Find an entity

[Before](before.png) · [After](after.png)

An architect who knows the name Order Record previously had to know which directory held it. The active rail entry could also jump to Information objects while the page still described Orders.

## Decision

Use a shared Find entity action. [GitLab](https://mobbin.com/screens/e66beb5a-230b-4e43-813d-8b85ea0eec45?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows a sidebar shortcut. [LangChain](https://mobbin.com/screens/6a57382d-e087-4a8e-a985-463d655be513?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) and [Langdock](https://mobbin.com/screens/ccc23b42-9e5c-4e43-bc47-89f37bcf9ae7?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) group search results by purpose and support keyboard selection. Atlas groups by entity type, shows context and opens the result in the selected platform snapshot. The inspector stays available beside the diagram. The underlying entity stays selected in the rail as the tabs change.

A second navigation tree like [Airtable](https://mobbin.com/screens/b487b5fd-b8cf-4dd9-a7a6-f3f1582ae5b1?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) would take space from the diagram. Instead the existing tabs stay in the center. [Webflow](https://mobbin.com/screens/984f1e36-c161-4bb9-a323-97efd23170dd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places the branch selector by the project name. Atlas puts its snapshot selector beside the entity title. These references inform layout only.

## Check

Open [search](find.png) with Ctrl K or Command K, enter Order Record and press Enter. Select P2. Search for Orders API and check that it opens in P2. Escape closes the search independently of the inspector. See [workbench checks](../../../web/workbench-check.cjs).
