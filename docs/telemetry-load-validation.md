# Local representative telemetry validation

Date: 2026-12-16 (local development container, Node 22.24).

The latest [durable spool optimization](telemetry-spool-optimization.md) records passing acceptance and local enablement. The failed measurements below are historical.

At the time of these historical measurements telemetry remained disabled. This report superseded
synthetic benchmarks as evidence for this workload; it does not establish busy
installation or production acceptance.

## Batching follow-up (2026-12-17)

The follow-up keeps capture-time timestamps, sequence numbers, event IDs and all
individual lifecycle records. It combines up to four existing durable batches
plus a bounded summary batch into one authenticated HTTP request and one FULL
collector transaction. Per-batch receipts preserve replay deduplication. Spool
reclamation shares the next append transaction; a lost acknowledgment or crash
before reclamation safely resends original IDs. Stored batch format and legacy
single-batch ingestion remain supported.

Persistence remains independent at 100 ms, while transport groups quiet traffic
at 250 ms and flushes earlier at 384 queued records. Captured sanitized JSON is
reused for spool storage, avoiding repeated serialization and event-object clones
to the worker. Groups remain within 320 KiB, individual records within 4 KiB,
and the optional summary portion within 60 KiB. Queue bounds and storage/network
backoff remain in force. Volatile-only summaries skip journal writes.

All 15 final telemetry tests passed, including exact capture-time ranges across
a 443-record burst, all 221 correlated spans and sequence records, lost-ack
deduplication, whole-group privacy rejection, atomic disk-full rollback,
persistence during a stalled transport and a near-limit summary/lifecycle group.
Syntax and dependency checks passed with zero boundary violations.

An intermediate five-round grouped-delivery run measured 5.01% throughput loss
and +23.11 ms p95, still failing acceptance. It combined 1,054 batches into 382
HTTP requests (2.76 batches/request); 381 requests needed a durable transaction.
The final serialization reuse and summary-limit fixes were applied afterward.
After serialization reuse, one five-round sample passed enabled throughput/p95
but failed collector-outage p95 (+75.01 ms) and added 13.42% aggregate CPU. Large
timing variation, including a slow disabled round, made that insufficient for
acceptance. A second five-round confirmation used identical final code and
workload without another service restart or concurrent builds/tests.

### Final confirmation: keep telemetry disabled

| Measurement (median of five runs)          | Disabled | Enabled | Collector down |
| ------------------------------------------ | -------: | ------: | -------------: |
| End-to-end tiles/sec                       |    7.030 |   6.773 |          7.031 |
| Two-tile operation p95, ms                 |   394.29 |  424.18 |         420.09 |
| Sharing duration, ms                       |   904.16 |  978.02 |         911.15 |
| Cold download duration, ms                 |   520.70 |  570.73 |         562.57 |
| Aggregate CPU per 32-tile run, ms          |  4815.82 | 5452.89 |        5023.89 |
| Sum of three service process peak RSS, MiB |   869.00 |  946.33 |         937.24 |

Enabled throughput loss is **3.66%**, above 2%. Its p95 increase is **29.88 ms**,
above the **7.89 ms** allowance. Collector-down throughput showed no measurable
regression, but its p95 increase of **25.79 ms** also fails. Enabled aggregate CPU
increased **13.23%**; service peak RSS sums increased 77.32 MiB (collector RSS is
additional). These results do not meet the performance budget. Local settings
remain unchanged with telemetry disabled.

The confirmation processed 480 meshes across all modes, verified every received
file against its validated source hash, and recovered all ten injected errors to
their originating request with no gaps. Capture drops, storage failures,
collector rejections and enabled transport failures were zero. Collector-down
transport errors were expected and replay succeeded. The collector accepted
23,810 durable records in 1,085 batches over 385 requests (2.82 batches/request),
with 384 grouped durable transactions; volatile-only delivery skipped journaling.
Batching reduces request/transaction frequency compared with one request per
batch, but still leaves material per-event capture/validation/storage CPU cost.
Comparisons with earlier runs do not establish a precise speedup given observed
timing variation.

Final container evidence:
`logs/telemetry/representative/f059cd21-b870-4cc7-a179-0fde92572683/`.
Workspace copies are under `logs/telemetry/representative-batching/`; raw stdout
is `logs/telemetry/representative-batching-confirmation.log`. Other final-code
sample: `6ac4f72c-f2cc-42ea-a0ed-6fe7b70fd3bd`; intermediate grouped-only sample:
`05a0c29b-fa61-4891-acaf-c6498cd9a03e`. Full final test output:
`logs/telemetry/batching-final-tests.log` (15 passed).

## Previous result: do not enable

Five rotated rounds (160 tiles per mode, 480 total) produced these medians:

| Measurement                                           | Disabled | Enabled | Collector down |
| ----------------------------------------------------- | -------: | ------: | -------------: |
| End-to-end tiles/sec                                  |    7.265 |   6.689 |          6.873 |
| Two-tile operation p95, ms                            |   381.29 |  412.85 |         402.71 |
| Sharing duration, ms                                  |   884.49 | 1005.14 |         929.79 |
| Cold download duration, ms (excluded from throughput) |   493.03 |  532.83 |         553.45 |
| Aggregate CPU per 32-tile run, ms                     |  4636.74 | 5660.20 |        5118.16 |
| Sum of three service process peak RSS, MiB            |   859.32 |  913.05 |         944.36 |

Enabled throughput loss is **7.92%**, above the 2% limit. Its p95 increase is
**31.57 ms**, above the 7.63 ms allowance. Collector-down loss is 5.40% with a
21.42 ms p95 increase, also failing. Aggregate enabled CPU cost increased 22.07%;
service peak RSS sums increased 53.72 MiB (collector RSS is additional). This is
not acceptable evidence for enabling collection, even with bounded memory and
unchanged application algorithm complexity. Local telemetry settings remain off.

Every run verified 32 received meshes against source hashes and validated
inventories. All ten injected enabled/outage errors were durably traced to their
originating request, with no gaps. Capture drops, storage failures and collector
rejections were zero; enabled transport failures were zero. Outage transport
failures were expected, and replay succeeded after reconnection. The final
collector accepted 23,712 records and occupied 24,768,512 bytes.

Raw container evidence: `logs/telemetry/representative/42d8c271-ce58-47ea-aac4-88d948c8c218/`.
The stdout copy is `logs/telemetry/representative-acceptance.log`; exported results
and summary are also available in the local workspace under
`logs/telemetry/representative-acceptance/`.

Remaining work before rollout is to reduce aggregate emitter/collector CPU and
durable batch transport/storage cost while preserving the required lifecycle
records, privacy validation and error recovery. Repeat these gates after those
changes, then perform the broader soak described below. No visualization changes
were made.

## Workload and isolation

Run `docker exec fracto-fracto-dev-1 node scripts/benchmark_telemetry_representative.js 5 32`.
The root launches declared admin and tiles fixture executables, respecting
service boundaries. They use the actual service modules in the development
container while its seven normal services remain running. They do not change
live mesh ownership, cache contents, peer configuration or telemetry settings.

Each mode uses a fresh isolated directory and the same 32 indexed level-12 tiles:

- Download actual compressed tile data from the configured EC2 source and cache
  it on the development server's filesystem; record cold download time separately.
- Release decoded tiles, reload 32 from disk, and exercise 64 memory hits.
- Generate meshes using the actual Production queue, reusable Compute worker,
  numerical validation, durable publication and SQLite inventory.
- Transfer 32 meshes (23,909,240 bytes) through the actual Mesh v1 paged synchronization (historical wire version 3)
  implementation to an isolated loopback peer; verify validated inventory records
  and identical SHA256 hashes for every received mesh.
- Inject a handled ENOENT beneath a server request; retrieve its persisted error,
  parent span and originating action. Collector-down runs resume transport and
  require the complete error-to-origin chain to become recoverable without gaps.

Five rounds rotate disabled, enabled and collector-down ordering. Cold downloads
are excluded from processing throughput to avoid masking overhead with Internet
latency. Throughput includes disk/memory access, generation, storage and sharing.
Latency is p95 across 16 two-tile disk/memory/build operations per run; sharing is
also timed separately. Each operation travels through authenticated fixture HTTP
controls, including an admin-to-tiles control hop. CPU covers the admin, source,
peer and collector/orchestrator processes and their worker threads. RSS includes
service process maxima; sums of maxima are not simultaneous container peaks.

Raw stdout logs are `logs/telemetry/representative-{validation,optimized,final,acceptance}.log`.
Each container run also writes `logs/telemetry/representative/<run-id>/results.json`;
the current runner writes `summary.json` with throughput/latency gates. Profiling
uses optional `FRACTO_TELEMETRY_LOAD_PROFILE=true` and writes fixture-local profiles;
profiled runs are excluded from acceptance measurements.

## Optimizations and checks

The first three-round comparison measured a 6.00% median throughput loss. Targeted
changes then pooled cryptographic trace/span entropy in a fixed 4 KiB buffer,
cached up to 64 prepared SQLite statements per worker and returned only accepted
event IDs from ingestion rather than cloning complete event objects back to the
collector. Lifecycle records remain unsampled, privacy checks remain enforced and
SQLite retains FULL synchronous durability. No application algorithm changed.

An exploratory optimized three-round comparison measured a 4.00% throughput loss.
These short comparisons vary between runs; the difference alone is not proof of
a precise speedup. CPU profiling confirmed bounded telemetry serialization and
emission work alongside the existing cache, publication and mesh worker workload.

Telemetry durability/privacy/lifecycle tests passed (11), with the new entropy
refill/uniqueness regression passing separately. Dependency audit: zero violations.

## Acceptance limits

The rollout requires at most 2% throughput loss, p95 growth at most the greater of
1 ms or 2% of baseline, and no significant CPU/memory regression. Dropped events,
storage errors or broken error recovery also block acceptance. The runner reports
the numeric throughput/latency gates and asserts data/recovery/counter invariants;
it never changes deployment configuration automatically.

This is a bounded real-path local workload, not an all-seven-service simultaneous
peak soak. It does not establish near-capacity aged-journal performance, long-term
RSS behavior, remote-peer network latency or browser-side computation overhead.
Those are additional rollout requirements if these local gates pass.
