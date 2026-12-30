# Telemetry capture, validation and storage profile

Current local acceptance and enablement are recorded in [durable spool optimization](telemetry-spool-optimization.md). The failed measurements below are historical.

Date: 2026-12-17 UTC. Local development container, Node 22.24.

**Do not enable telemetry:** the final representative workload still exceeds the
performance budget. Accurate timestamps, complete lifecycle records, privacy
validation and FULL durable acknowledgments remain required.

## Measurements and changes

Explicit diagnostic runs used the real 64-tile cache/production/sharing workload
with separate CPU profiles for the collector, admin and source main threads and
their telemetry storage workers. The opaque peer was also profiled as a control.
These profiled runs are excluded from acceptance. Offline summaries distinguish
self/inclusive stacks and thread CPU usage where available. Inclusive span stacks
contain application work; native SQLite samples also include blocking I/O time.

| Measured target                 | Change and evidence                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repeated capture filtering      | Prepare a private sanitized copy of span metadata once, sanitize each stage's extra fields once, and retain capture-time timestamps. A five-round isolated 12,000-record diagnostic measured generic/prepared CPU medians of 55.108/49.487 ms and elapsed medians of 48.498/36.939 ms. This does not establish whole-service overhead.                                        |
| Collector validation copies     | Replace sanitize/rebuild/compare with strict allowlist checks, retaining context, scalar, frame, unknown-field and 4 KiB checks. Reject custom serializers and sparse frame arrays. Diagnostic collector contract stacks fell from 38.39 ms to 15.39 ms sampled time in the final 64-tile profile (an intermediate sample was 13.07 ms).                                      |
| Duplicate storage serialization | Pass the exact validated, size-checked JSON plus minimal index metadata to the storage worker. Keep original event bodies and action/error/trace context; support older raw-event ingestion and existing journals.                                                                                                                                                            |
| Transaction commit frequency    | Coalesce validated requests for at most 100 ms, flush at eight requests, and admit at most 32 queued/in-flight requests. Commit together with FULL durability and split receipts by original request offsets, including overlapping duplicate retries. Producers retain their durable spool until acknowledgment. Final acceptance used 220 commits for 359 requests.         |
| Rollback-journal churn          | Tested DELETE versus reusable PERSIST with FULL durability. Median producer transaction elapsed time was 128.13/165.10 ms; collector elapsed was 200.86/233.67 ms. PERSIST reduced diagnostic CPU but worsened latency, so **production remains DELETE/FULL**. PERSIST is an explicit diagnostic constructor option only, with a bounded journal reserve inside the file cap. |
| Worker timestamp fidelity       | Preserve the worker's capture timestamp through its owner's relay, rather than restamping on receipt after event-loop delay. Ordinary emitters still timestamp their own observations. Owner instance sequence assignment and all causal IDs remain intact.                                                                                                                   |

The final collector storage profile still showed about 537 ms in native SQLite
transaction stacks during the 64-tile run, versus about 750 ms before these
changes; its thread CPU was about 190 ms. This is a diagnostic observation,
including blocking time, not a precise speedup claim. Producer spool commits and
remaining capture, transport, serialization and storage work still consume a
material amount of total workload CPU and shared filesystem capacity.

No application payload is cloned/recomputed for telemetry, and application
handlers do not await telemetry I/O. Required lifecycle records remain distinct
and unsampled. Existing queue, retry, ingestion and retention bounds remain in
force. The collector's short commit queue does not widen the producer's 100 ms
capture-to-spool schedule; a collector crash leaves unacknowledged records in
the producer spool for replay.

## Final representative acceptance

Same workload and gate as the previous report: five rotated disabled/enabled/
collector-down rounds, 32 real indexed level-12 tiles per case. Cold EC2 fetching
is timed separately; processing includes real disk/memory cache access, mesh
workers, numerical validation, durable inventory/publication and Mesh v1 synchronization (historical wire version 3). No profiling, builds or tests ran concurrently with acceptance.

| Measurement (median of five runs)          | Disabled | Enabled | Collector down |
| ------------------------------------------ | -------: | ------: | -------------: |
| End-to-end tiles/sec                       |    7.384 |   7.063 |          7.029 |
| Two-tile operation p95, ms                 |   389.79 |  448.77 |         397.89 |
| Sharing duration, ms                       |   881.26 |  925.09 |         908.57 |
| Cold download duration, ms                 |   505.89 |  557.49 |         542.00 |
| Aggregate CPU per 32-tile run, ms          |  4539.82 | 5198.98 |        4926.01 |
| Sum of three service process peak RSS, MiB |   881.70 |  928.02 |         907.11 |

Enabled throughput loss is **4.35%** (limit 2%). Its p95 increase is **58.99 ms**
(allowance 7.80 ms), and aggregate CPU rose **14.52%**. Collector-down throughput
loss is 4.81% with +8.10 ms p95, also failing. Service peak RSS sums are not
simultaneous container peaks and exclude collector RSS. Timing variation means
component improvements and comparisons with prior runs cannot be treated as a
precise whole-service speedup. The actual acceptance gates still fail.

All 480 shared meshes matched their validated source hashes. All ten injected
enabled/outage errors recovered to their originating request without gaps.
Capture drops, storage failures, collector rejections and enabled transport
failures were zero. Expected outage transport failures replayed successfully.
The collector accepted 23,622 durable records in 1,027 batches over 359 requests,
with 220 FULL transactions. Production journal mode was `delete`, synchronous
level 2 (`FULL`). Local telemetry settings remain unchanged/off.

Nineteen telemetry tests passed, including full span sequences and capture-time
ranges across a 443-record burst, lost acknowledgments, coalesced concurrent
retries, strict serialization/privacy, interrupted-group atomic recovery,
worker timestamps, disk exhaustion and legacy journal retention. Two owning
mesh queue/inventory tests passed; dependency audit found zero violations.

## Evidence and reproduction

- Acceptance: `logs/telemetry/representative-capture-optimized.log`.
- Exported results/summary: `logs/telemetry/capture-optimization/`.
- Container acceptance directory: `logs/telemetry/representative/34adbe7b-2885-4baf-b706-6e74246496cb/`.
- Final tests: `logs/telemetry/capture-final-tests.log`.
- Capture diagnostic: `logs/telemetry/capture-path-comparison.log`.
- Storage diagnostic: `logs/telemetry/storage-journal-comparison.log`.
- Before/final profiles: run directories `80ff74b1-ff28-422e-8f19-6ad974f1836f` / `c822bdbe-6fc9-4aec-9dfc-ebdeec4d5630`, with `profile-summary.json` in each. Intermediate profile: `e02555d9-cf73-4a91-80b5-654df4d7db81`.

Run `node scripts/benchmark_telemetry_representative.js 5 32` in the local dev
container for acceptance. For diagnostics only, set
`FRACTO_TELEMETRY_LOAD_PROFILE=true`, then run
`node scripts/summarize_telemetry_profiles.js <run-directory>`.
The capture/storage diagnostic commands are documented in `scripts/README.md`.

Broader simultaneous-service peak and aged-store acceptance remain unestablished.
No visualization, live mesh/cache, peer configuration, commit or push is included.
