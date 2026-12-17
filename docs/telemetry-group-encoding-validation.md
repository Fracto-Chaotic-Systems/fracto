# Telemetry group encoding: profiling and validation

Date: 2026-12-17. Follow-up to the demand-driven memory implementation (ADR-0019).
Normal local telemetry remains disabled while the candidate is measured. This
change does not alter the one-minute history, three-viewer cap, required unsampled
records, capture-time timestamps, causal/error IDs, strict validation, or budget.

## Measured bottleneck

The first CPU/allocation diagnostic is `ad13f62c-f1e0-4538-8a15-495528e2c86b`.
It runs the existing representative workload with real protocol viewers, plus
explicit CPU and 32 KiB allocation sampling (including collected objects). These
runs are diagnostic, not acceptance. Normal local service flags remain false;
only the isolated collector and fixture producers are armed for connected viewers.

In its three-viewer mode, direct producer `TelemetryRuntime` samples total about
30 ms across source/admin main threads, versus about 12 ms in collector contract
validation and about 10 ms in SQLite statement execution. Native async-hooks self
samples also total about 34 ms across those producer threads; that category is not
exclusively telemetry. Causal async-context propagation remains unchanged. Inclusive tracing stacks
also contain large business JSON, compression and filesystem costs; those are not
tracer overhead. Total thread CPU and GC are noisy and must not be read as isolated
telemetry cost.

The source allocation stacks identify two avoidable copies: about 868,240 sampled
bytes flattened while sizing a composed retry-batch string, and 882,808 sampled
bytes flattened inside Undici while sizing a composed request-group string. These
are sampling estimates. They identify producer serialization/assembly as the
largest direct telemetry allocation component rather than durable commits.

## Retained optimization

- Preserve the original per-event and per-batch serializers. No extra JSON
  preparation, field sizing assumptions or per-record loops enter the capture path.
- Expose read-only cached batch strings from the memory queue. Assemble the final
  request group with one join, including any summary batch. Avoid building and
  slicing an intermediate group string that fetch then flattens again.
- Keep the existing `batchesJson` string getter for diagnostics/older consumers.
  Durable spools retain their existing read/ACK/FULL behavior. No lifecycle stages,
  event validation, byte/count limits or timestamp precision are removed.

The retained group-only diagnostic is `90c703ec-f149-492c-831b-b274ee2f112b`.
The fetch request-group flatten copy is absent from its source allocation samples;
the retry-batch sizing copy remains (about 881,056 sampled bytes). Absence of a
sample is not proof of zero overall allocation. Total source/admin thread CPU was
lower in that diagnostic, but includes business work and varies materially, so no
net CPU or budget claim follows from that comparison alone.

A newly trialed fixed-field JSON prefix encoder was rejected after increasing isolated capture CPU.
Blob-backed and dynamic-push variants were also removed. A preallocated batch
builder removed the other sampled flatten copy in profile
`035b14f0-0aaf-42bb-aa7e-c2ccf7c1355c`, but its clean five-round acceptance run
`8e0b548f-f44d-402e-9514-4a3f435acb21` failed: three-viewer throughput loss 15.21%,
p95 increase 126.956 ms. All 800 hashes / 15 error recoveries and no-loss checks
passed. That batch-builder variant was removed too; these timing results are not
acceptance for the retained group-only code. Different runs cannot establish
causality from their timing difference alone.

The retained code uses ordinary strings and the existing transport/schema. The
isolated 10,000-record capture/encoding diagnostic stays approximately within
baseline variation; it is not an end-to-end performance result.

## Correctness and acceptance

The native focused suite passes 69 tests. Both legacy and reduced-copy paths run
the near-limit group test, which checks compact JSON byte identity, event bounds,
strict validation and complete summary/lifecycle delivery. The fast-path test
throws if transport accesses the legacy group-string getter. UTF-8 queue accounting
and snapshot immutability are checked separately. Existing timestamp, correlated
error, outage, restart, quota and durable replay tests remain enabled.

The clean five-round, 32-tile representative run uses three protocol viewers in
the fan-out and ingestion-outage modes, with the existing disabled, armed-idle and
one-viewer controls. No profiler, tests or builds run alongside acceptance. The
throughput limit remains 2%; p95 may increase by at most max(1 ms, 2% of baseline).
All payload hashes, complete error recoveries and no-loss assertions remain enabled.
The three viewers are separate-process protocol clients consuming real WebSocket
frames and bounded periodic activity reads. This is server-side fan-out/load
validation; it does not measure three browsers rendering React Flow. The normal
local installation stays disabled throughout this isolated fixture run.

### Retained-code result

Run `4a9c0210-c811-441e-b187-25fd14d024b9`, five rotating rounds / 32 tiles per mode:

| Mode                            | Median tiles/s | Pair p95 ms | Throughput loss | p95 increase ms | Gate |
| ------------------------------- | -------------: | ----------: | --------------: | --------------: | ---- |
| Disabled                        |        5.95545 |     501.550 |        baseline |        baseline | —    |
| Armed idle                      |        6.05762 |     506.242 |          -1.72% |           4.693 | PASS |
| One viewer                      |        5.43559 |     557.678 |           8.73% |          56.128 | FAIL |
| Three viewers                   |        5.51356 |     523.010 |           7.42% |          21.460 | FAIL |
| Ingestion outage, three viewers |        5.43266 |     539.946 |           8.78% |          38.396 | FAIL |

The p95 allowance for this baseline is 10.031 ms; throughput loss must be at most
2%. All active modes fail. Absolute baselines vary between runs, so differences
from earlier percentages do not establish a net speedup. The retained change has
measured allocation benefits, but does not qualify for enablement.

All **800 payload hashes** and **15 complete correlated error recoveries** pass.
No capture/queue drops, reported gaps, unexpected rejected records, storage failures
or viewer failures pass unnoticed. Injected ingestion failures retry successfully.
Collector totals: 34,918 accepted events, zero rejected, zero storage failures;
657 requests, 1,636 batches, 498 commit jobs. Final memory history: 9,517 events /
15,728,640 database-page bytes; 25,401 expired rows removed. Aggregate measured
commit time: 42.876 ms. Journal mode memory, WAL/SHM bytes zero. Page counts exclude
other process/runtime memory; existing queue and 64 MiB collector caps are intact.

**Telemetry remains disabled in all seven normal local services.** Active/saved
flags are false, no pending setting exists, root is ready, all children are healthy,
and the collector read endpoint returns 404. No normal server flag was enabled or
service restarted during this follow-up. Evidence: `dominant-disabled-status.json`
and `dominant-disabled-health.json` in `logs/telemetry/`; neither includes secrets.

The allocation optimization is retained as a smaller internal change; discarded
variants are absent from production source. Final verification: 69 focused telemetry tests and 38 mesh-coordination checks
pass. The full application group reports 733 passed / 36 skipped and one missing
catalog-document failure: the concurrently edited UI catalog references
`docs/mesh-flight-plan.md`, present on the host but absent from the container's
image snapshot. Copying that existing document into the container (without editing
its source) resolves the issue; all six catalog checks pass on recheck. No telemetry
failure remains. Syntax passes for 296 JavaScript files; dependency audit reports
zero violations. Logs: `dominant-full-tests.log`, `dominant-catalog-recheck.log`,
`dominant-syntax.log`, and `dominant-boundaries.log`.

No UI bundle/source changes are part of this follow-up. Source and documentation
remain uncommitted. The normal local feature stays off; a future enablement still
requires a new passing representative/active-tab acceptance run.

## Artifacts

Under `logs/telemetry/`: `dominant-three-viewer-profile.log`,
`dominant-profile-summary.jsonl`, `dominant-byte-length-stacks.jsonl`,
`dominant-final-profile.log`, `dominant-final-profile-summary.jsonl`,
`dominant-final-byte-length-stacks.jsonl`, `dominant-final-safety.log`,
`dominant-three-viewer-validation.log` (rejected batch-builder variant),
`dominant-retained-safety.log` and `dominant-retained-validation.log`. Full native CPU/heap profiles and JSON
results are under the corresponding representative run directories in the local
development container volume. No commit, push or remote rollout is included.
