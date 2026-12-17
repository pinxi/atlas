# Intended connections

Can the architect verify a connection without losing the selected endpoints? The inspector required reading the YAML to find the protocol alongside verification.

## Decision

Keep the selected row and a compact set of endpoint, protocol, encryption and verification fields above YAML. A standalone record would hide the other candidate connections. The mode switch preserves the selected relationship. All values describe intended configuration.

## Mobbin references

These web screens inform the layout only. Atlas supplies the architecture semantics and labels.

- [Stripe](https://mobbin.com/screens/19e7f5ce-a94b-43a4-addc-dd88fb128182?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) keeps a selected request in the list while displaying its metadata beside the raw body.
- [Resend](https://mobbin.com/screens/150d20dd-d965-4fc1-b750-3e39dda032d4?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) shows a single request with named metadata above the payload.

## Check

Choose Reporting to Order Ledger in Network. Switch to Security and confirm that the reader, TCP 5432 and sslmode=verify-full remain associated. See [technical-check.cjs](../../../web/technical-check.cjs).

[Before](before.png) · [After](after.png)
