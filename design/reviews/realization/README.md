# Technical realization

Which logical component does this specification describe, and which Blueprint does it pin? Every row repeated the same specification label.

## Decision

An inspector-only mapping would require opening every row. Use aligned fields for the subsystem, logical component and Blueprint. Put the revision and logical address beside the component. Preserve its key on the Blueprint link.

## Mobbin references

These web screens inform the layout only. Atlas supplies the architecture semantics and labels.

- [Zapier](https://mobbin.com/screens/a9e1cc70-7cfd-44f8-8c92-f910ed095fbd?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows integration version and platform version separately.
- [Modal](https://mobbin.com/screens/2988dfe5-56b1-46b2-a042-d9b73a8de152?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) distinguishes deployment version from client version.

## Check

Open Order Ledger in S3 and follow its Regional HA pin. Check that the URL retains the database component. See [technical-check.cjs](../../../web/technical-check.cjs).

[Before](before.png) · [After](after.png)
