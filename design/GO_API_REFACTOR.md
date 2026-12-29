# Refactor the Go API and add OpenTelemetry

[OBJ-4](http://localhost:18081/#tasks/OBJ-4) combines T-1 and T-2. Start with Explorer startup. Measure the existing path, instrument it, then change one cost at a time. Keep the current HTTP and storage contracts. Dashboards and observability UI are outside this objective.

## What a request does today

1. [Explorer startup](../web/src/enterprise/start.ts) calls GET /api/explorer. [atlasAPI.routes](../api/explorer/main.go) sends it, health, entity operations and Contract requests to [decisionAPI](../api/explorer/decision_http.go). Its 15-second context starts before the first storage call. Lock waits now consume that budget. Mutex acquisition itself cannot be cancelled.
2. [decisionHistory](../api/explorer/decision_store.go) loads the latest architecture and historical summaries for Explorer. Other decision operations still load full revisions. It seeds only an empty journal and asks Memgraph to check the current projection before returning, even for health. A graph failure allows a journal answer and a later retry. A successful journal append remains committed if projection fails.
3. On a healthy graph, projection builds edges and a fingerprint. [searchDecisionCatalog](../api/explorer/decision_catalog.go) builds edges again and filters the slice in place. It also uses the first revision's examples and historical Contracts. A head-only query would lose records. [explorerResponse](../api/explorer/decision_response.go) adds conditions, coverage, history and current state before encoding.
4. Contract preview and release share [proposal](../api/explorer/decisions.go) and [enrichment](../api/explorer/decision_types.go). Preview skips the append. Release advances the selection only after validation and a successful sequence check. Historical release replay compares against the preceding selection using the captured baseline.
5. [Tasks](../api/explorer/work.go) uses separate PostgreSQL transactions without the decision lock. Share HTTP instrumentation while retaining its replay, version and repeatable-read behavior.

## Step 1 baseline

Run `just benchmark-api` from the repository root. It creates and removes a disposable PostgreSQL and Memgraph project. [HTTP regression tests](../api/explorer/decision_http_regression_test.go) exercise the registered routes, JSON and cache headers, readiness, Explorer history, Orders filtering and incident edges, preview isolation and stale sequence rejection. They also run alongside TestDecisionStorage before API startup in `just e2e`.

[Go benchmarks](../api/explorer/decision_benchmark_test.go) used Go 1.26.2 on Linux arm64 with GOMAXPROCS 5. The table reports the median of three runs per operation at seed sequence 7. Decoding uses serialized revisions without database I/O. Catalog assembly includes edge construction, so the rows overlap.

| Operation | ms/op | Bytes allocated/op | Allocations/op |
| --- | ---: | ---: | ---: |
| Decode journal | 14.92 | 6,897,330 | 155,172 |
| Build current edges | 2.13 | 1,068,107 | 12,546 |
| Assemble unfiltered catalog | 3.28 | 1,972,273 | 22,026 |

Explorer ran over loopback HTTP against the Go handler with real storage and no web proxy. Each case warmed the projection before 80 timed full-body reads, split evenly among readers. Sequence 21 adds 14 synthetic edit snapshots without changing the visible selection or Contract history.

| Sequence | Readers | Median ms | p95 ms | Bytes/response | Errors |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 7 | 1 | 36.78 | 47.86 | 635,633 | 0 |
| 7 | 8 | 297.7 | 315.2 | 635,633 | 0 |
| 21 | 1 | 73.36 | 93.30 | 635,634 | 0 |
| 21 | 8 | 572.9 | 683.5 | 635,634 | 0 |

A fresh run of `just benchmark-api` completed another 320 reads without errors. Single-reader medians were 38.99 and 73.60 ms respectively. Eight-reader medians were 289.3 and 549.9 ms.

Tripling history nearly doubled median latency with essentially the same payload. Eight readers increased latency about eightfold with little change in throughput. Steps 1 through 4 used a temporary journal on one connection. Step 5 repeats the comparison with the normal pool.

## Step 2 telemetry

[Export configuration and tests](ENGINEERING.md#export-api-telemetry) cover the three OTLP signals. A disposable API and OpenTelemetry Collector 0.123.0 received successful Explorer and Tasks traffic and a malformed preview. The collector counted the 400 once. With Memgraph stopped, a save returned 200, PostgreSQL advanced from sequence 7 to 8 and the collector recorded the projection warning with `committed=true`. Shutdown flushed the final metrics. The [receiver tests](../api/explorer/telemetry_test.go) decode OTLP protobuf, check trace and log correlation, and verify a save and read while export is unavailable.

Repeat the step 1 HTTP benchmark with and without `-e OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318` on the disposable Compose tools run. Substitute a reachable test collector. The default `just benchmark-api` run keeps export off. Each mode completed 320 timed reads without errors.

| Sequence | Readers | Export off, median / p95 ms | Export on, median / p95 ms |
| ---: | ---: | ---: | ---: |
| 7 | 1 | 41.66 / 54.19 | 38.67 / 107.5 |
| 7 | 8 | 310.0 / 342.5 | 307.2 / 328.7 |
| 21 | 1 | 77.42 / 129.1 | 69.94 / 78.9 |
| 21 | 8 | 644.8 / 761.1 | 527.5 / 590.6 |

The seed single-reader p95 spike prompted two more runs per mode. With export enabled p95 was 62.90 and 38.07 ms. With export disabled it was 46.53 and 40.74 ms. The ranges overlap. These runs do not establish a stable overhead estimate.

## Step 3 separation

The [request and test map](ENGINEERING.md#follow-an-explorer-request) identifies the HTTP, response, journal and projection code. The storage tests use instance-specific dependencies. Closing one pool returned 503 for its health check while the other instance continued serving Explorer. Historical replay, graph repair, Tasks transactions and telemetry checks passed.

With export off, 320 reads completed without errors. The seed response remained 635,633 bytes and the longer journal response remained 635,634 bytes. At sequence 7 the median and p95 were 36.49 and 39.41 ms with one reader, then 280.2 and 306.9 ms with eight. At sequence 21 they were 67.51 and 75.14 ms with one reader, then 542.7 and 609.4 ms with eight. This single run checks for regressions. The locking and query strategy are unchanged.

## Step 4 journal optimization

With eight readers the longest span was `decision.lock.wait`. With one reader the largest cost inside the lock was `decision.journal.read`. At sequence 21 its median was 51.57 ms, compared with 9.33 ms for catalog assembly, 5.40 ms for encoding and 4.58 ms for projection checks. The optimized query omits historical architecture snapshots from the response PostgreSQL sends to Go. It still visits earlier rows to extract Contracts. No cache, schema change or lock change was needed.

The table shows the first comparison in milliseconds. Each value pair runs from the full journal to the summary query. Journal and lock times are median Collector span durations. HTTP measurements cover the full response body.

| Sequence | Readers | Journal | Lock wait | HTTP median | HTTP p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 7 | 1 | 19.11 → 5.52 | <0.01 both | 38.93 → 24.38 | 50.25 → 31.95 |
| 7 | 8 | 18.27 → 5.44 | 263.34 → 171.97 | 302.0 → 196.8 | 348.9 → 214.4 |
| 21 | 1 | 51.57 → 9.04 | <0.01 both | 73.51 → 30.29 | 87.96 → 46.61 |
| 21 | 8 | 52.97 → 9.12 | 528.79 → 221.00 | 604.2 → 253.8 | 871.1 → 297.1 |

Both runs used the step 2 OTLP benchmark with 80 timed reads per case. We repeated the comparison in reverse order, using a temporary Go build overlay to select the full journal for the control. At sequence 21 the repeat medians were 67.54 → 28.43 ms with one reader and 548.3 → 240.7 ms with eight. All four cases improved at both median and p95 in both comparisons. All 1,280 reads succeeded with the same response sizes. The single-connection fixture and synthetic history limit extrapolation to production.

[TestDecisionStorage](../api/explorer/decision_store_test.go) compares the entire response from both queries at a fixed date for a single seed and for mixed Contract and record revisions. It also checks that older summaries carry no architecture. At eight readers the remaining lock wait still dominates, so assess request ownership and concurrent reads next.

## Step 5 concurrent requests

The [store](../api/explorer/decision_store.go) serializes a journal read and its projection check together. It also serializes the conditional append and projection update together. Between those operations, [Contract preparation and comparison](../api/explorer/decision_contract.go) and response assembly use request-owned data. No client holds the mutex while receiving a response. A write can have two `decision.lock.wait` spans.

The [concurrency test](../api/explorer/decision_concurrency_test.go) timed out against the old handler while an Explorer response was paused. With the narrower lock, a second read completed and two validated releases against the same sequence returned one 200 and one 409. The paused response retained the old snapshot. Direct reads confirmed that the journal and graph matched the winner before another HTTP read could repair the graph.

The benchmark now uses a private PostgreSQL schema and the normal pool. Both sides used the same OTLP collector and 80 timed reads per case. Values are milliseconds from the first comparison, from the handler lock to the storage lock.

| Sequence | Readers | Median lock wait | HTTP median | HTTP p95 |
| ---: | ---: | ---: | ---: | ---: |
| 7 | 1 | <0.01 both | 25.07 → 24.34 | 28.21 → 26.84 |
| 7 | 8 | 171.89 → 69.74 | 195.9 → 100.7 | 216.9 → 116.9 |
| 21 | 1 | <0.01 both | 29.30 → 28.30 | 33.58 → 31.94 |
| 21 | 8 | 193.28 → 87.04 | 221.4 → 119.4 | 229.4 → 178.7 |

The reverse-order repeat used a temporary Go build overlay to restore the handler lock. Eight-reader medians were 200.8 → 100.8 ms and 232.5 → 122.0 ms. Corresponding p95 values were 348.9 → 147.7 ms and 246.8 → 149.3 ms. All 1,280 timed reads succeeded with unchanged payload sizes. Journal and graph work remains serialized within one API process. These results cover synthetic histories on the local disposable stack.

Fifteen focused tests passed under the Go race detector, including storage recovery, frozen Contract terms, preview isolation, Tasks replay and [commit tracing](../api/explorer/telemetry_test.go). The trace check distinguishes a successful append followed by a failed projection from a stale append with no projection attempt.

## Delivery order

| Step | Change | Evidence to move on |
| --- | --- | --- |
| 1 · T-1 | Capture representative Explorer, filtered catalog, health and preview responses in focused tests. Add Go benchmarks for history decoding, edge construction and catalog assembly using fixed synthetic inputs. | Record time and allocations. In a disposable stack, record median and p95 for sequential and eight concurrent readers at the seed size and with a longer journal. Record sequence, payload size and errors for each run. |
| 2 · T-2 | Wrap the mux for request duration, count, status and errors. Start timing before lock acquisition. Trace lock wait, journal read, projection check or rebuild, catalog assembly and encoding separately. | A test collector receives OTLP metrics, spans and structured logs for a success and a failure. Compare identical runs with export disabled and enabled to quantify overhead. |
| 3 · T-1 | Extract the Explorer response builder from decisionAPI in the same package. Pass history and comparison date explicitly. Separate journal loading from projection coordination, retaining call order and locking initially. Give the handler explicit database and graph dependencies instead of having tests swap globals. | Test the builder without storage. Verify response fields, headers, status codes, historical scopes and graph recovery against step 1. Update the request map and test pointers in [engineering guidance](ENGINEERING.md). |
| 4 · T-1 | Use step 2 measurements to choose the first optimization. If edge work dominates, build once per current selection per request and give filtering a private slice. If journal decoding dominates, try loading the head plus required examples and Contract summaries from one consistent snapshot for Explorer only. | Compare the same fixtures and concurrency levels. Keep a change only for a repeatable improvement beyond run variation with equivalent results and no material tail latency or error regression. Revert each unsuccessful optimization independently. |
| 5 · T-1 and T-2 | If queue time is material, first move encoding of proven request-owned data outside the lock. Keep seed and projection ordering protected. Extend tracing to preview, append and Tasks transactions. Separate Contract preparation, comparison and persistence from HTTP parsing in small changes. | Run race checks and isolated competing releases. Verify one winner and a stale 409, no preview append, frozen terms, historical replay, Tasks replay and recovery after a graph outage. Confirm spans distinguish committed writes with projection failure from failed writes. |

## Operating limits and completion

- Use bounded route templates and operation names. Correlate logs with trace and span IDs. Exclude raw paths, query strings, request bodies, SQL parameters and credentials. Keep record IDs and sequence numbers out of metric labels.
- Configure the OTLP collector endpoint outside application code. Bound queues, export time and shutdown flushing. Exercise an unreachable collector and verify requests and commits still succeed without waiting for export. Keep graph failures visible even when HTTP returns 200.
- Preserve health readiness and projection repair until a separate behavior change is agreed. Avoid a shared mutable cache, background projector or package-wide rewrite in the initial pass.
- Start with `go -C api test ./explorer -run '^(TestDecisionCatalog|TestDecisionLifecycle|TestDecisionIndependentReleaseOrder|TestWorkValidation)$' -count=1`. These four tests passed during review. Use the [isolated checks](ENGINEERING.md) for persistence and concurrency. Never run storage test flags on the active stack.
- All five steps have implementation and verification evidence above. The [engineering guide](ENGINEERING.md) maps the current request path to tests and explains the single-process projection boundary.
