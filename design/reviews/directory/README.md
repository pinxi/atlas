# Narrow a directory

[Before](before.png) · [After](after.png)

An architect searching for API needs to distinguish Orders and Transaction Processing. The old directory could search text but lost it on browser Back.

## Decision

[Twingate](https://mobbin.com/screens/8f788643-fe7a-4273-81c2-59186cff8008?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) puts scope filters next to search with a result count. Atlas filters the existing Context column and retains both fields on the current browser history entry. Clear restores the full list. [Substack](https://mobbin.com/screens/3f840df9-6945-4ad4-bcc5-7929c3e3a5f2?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows a separate rule editor. One context field covers the present catalog and needs less space. These references inform layout only.

## Check

Choose Components, set context to Orders and search API. Open Orders API and go Back. The remaining row and both filters should still be present. Clear them and verify all contexts return.

## Blueprint families

Group variants by family and keep revision links in descending version order within each variant. The chevron controls visibility independently of the parent record link. Families without their own record use a disclosure button. Search and family filters expand matching groups.

[Desktop](families-1329.png) · [Tablet](families-1024.png) · [Mobile](families-390.png)

## Horizontal streams

Service revisions store stream and capability in metadata. Cores inherit the pair through the Service that includes them. The API provides [the two streams and their allowed capabilities](../../../api/explorer/streams.json). Core refers to the POSING stream here. The Implementation column separately identifies a certified Terraform Core. Product appears beneath the service name so identically named database engines remain distinguishable.

Each Service has one primary bucket. Systems Manager supports configuration automation in Pipelines, Object Lock supports retention in Governance, and security groups control access in Security. Empty buckets remain visible with zero results in the capability picker. Classification changes leave the graph and Core records untouched.

[Desktop](streams-1329.png) · [Tablet](streams-1024.png) · [Mobile](streams-390.png)
