# Data Explorer

## Catalog neighborhoods

The [Orders composition view](neighborhood.png) follows outgoing edges for two hops. A center stays fixed when the inspector selection changes. The graph counts neighbors independently of the Records query. On [tablet](shared1024.png) and [mobile](shared390.png), the Shared MSK connectivity view combines parallel occurrences visually and preserves their individual evidence. Use zoom for close reading. Run the capture command below with `catalog-check.cjs` to refresh these images.

## Networking

The main usability risk was an ambiguous empty result. A Service can reach Elastic Load Balancing while failing a direct implementation filter. Atlas keeps direct conditions in Filters and offers a reversible trace through Cores from the empty state. Graph display changes leave the result set intact.

[Records](records.png) identifies the source of each inherited classification through the inspector. [Graph](graph.png) counts context separately. The [implementation trace](trace.png) shares one Product across three paths. [Schema](schema.png) explains why a permitted direct link has zero observations. Selecting a contextual Core preserves the Service list.

| Width | Records | Graph | Schema |
|---|---|---|---|
| 1024 | [Records](Records1024.png) | [Graph](Graph1024.png) | [Schema](Schema1024.png) |
| 390 | [Records](Records390.png) | [Graph](Graph390.png) | [Schema](Schema390.png) |

Reproduce against the running demo from the repository root with `docker compose run --rm -T -e CAPTURE=1 -v "$PWD/design/reviews/data:/reviews" browser node data-check.cjs`.
