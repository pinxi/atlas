# Synthetic Storefront review

Request — Require Okta SSO and mandatory MFA for external user access to Storefront (Application/orders#web), including after internal SSO.

Contract/okta-external v1 — Scope is Application/orders#web only. The sole target requirement is okta-external.

- Description — Require Okta SSO and MFA for external user access.
- Criterion — Deny access until the Okta session satisfies MFA, including after internal SSO.
- Evidence requested — Sign-in test results

Atlas preview — Synthetic catalog sequence 6, baseline 6, no issues. The sole control for Application/orders#web has ID okta-external and status Required.

- Recorded description — Require Okta SSO and MFA for external user access.
- Recorded criterion — Deny access until the Okta session satisfies MFA, including after internal SSO.
- Recorded evidence request — Sign-in test results

Baseline and target both show Application/orders#web invoking Application/orders#api and Application/orders#api invoking Application/billing#api. Bindings and implementations are unchanged.
