# Orders agreement

The overview resolves both columns from snapshot pins. Filtering M04 on Traceability expands its criteria, shared evidence and relevant approval obligations. The complete YAML view preserves the record envelope and supports downloading the revision.

| Width | Overview | Traceability | Complete record |
|---|---|---|---|
| 1440 | [Overview](agreement1440.png) | [M04](traceability1440.png) | [YAML](yaml1440.png) |
| 1024 | [Overview](agreement1024.png) | [M04](traceability1024.png) | [YAML](yaml1024.png) |
| 390 | [Overview](agreement390.png) | [M04](traceability390.png) | [YAML](yaml390.png) |

Run `docker compose run --rm -T -e CAPTURE=1 -v "$PWD/design/reviews/agreement:/reviews" browser node agreement-check.cjs` against the running app. The browser test previews the draft without saving.
