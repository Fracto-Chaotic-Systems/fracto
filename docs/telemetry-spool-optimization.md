# Durable telemetry spool optimization

Date: 2026-12-17 UTC. Local development container, Node 22.24 / SQLite 3.54.1.

This records the earlier emitter acceptance. Subsequent active-visualization
validation found a regression and added collector WAL/batching optimizations;
the combined budget still fails. See the current
[validation report](telemetry-visualization-validation.md#emitter-only-regression-follow-up)
for measurements and the held rollout decision.

Telemetry is now enabled on this local installation after representative
acceptance passed. Defaults for other installations remain off. Visualization
is outside this change.

## Bottleneck and change

Profiles identified producer SQLite rollback-journal FULL commits as the dominant
remaining storage cost. Three rotated storage diagnostics measured median producer
commit elapsed time of 130.35 ms with DELETE versus 62.47 ms with WAL for 5,940
records; CPU fell from 17.148 to 12.663 ms. These are diagnostic results, not the
acceptance gate. Collector PERSIST was slower; the collector remains DELETE/FULL.

Eligible producer spools now use WAL with **synchronous=FULL**. Each commit still
syncs the WAL; no acknowledgment precedes durable commit. Eligibility requires a
patched SQLite engine, recognized local Linux filesystem, 4 KiB pages, known spool
layout, at least 32 MiB cap and 8 MiB headroom. Unsupported engines/filesystems or
small/full stores retain DELETE/FULL. The Windows host's SQLite 3.50.4 falls back;
the development container's SQLite 3.54.1 qualifies. See SQLite's
[durability settings](https://sqlite.org/pragma.html#pragma_synchronous) and
[WAL constraints and fixed engine versions](https://sqlite.org/wal.html).

The existing 256 MiB producer cap includes an 8 MiB WAL/SHM reserve. Writes contain
at most four 64 KiB batches and four acknowledgments. A 2 MiB checkpoint guard
backs off before further writes if a pinned reader prevents checkpoint progress.
Expired producer rows are reclaimed eight at a time. Required records are never
sampled or combined; capture timestamps, span sequences and original JSON survive
batching/replay unchanged. Persistence remains independent of transport.

An aged empty spool exposed additional overhead. Startup now reclaims free pages
only in a known incremental-vacuum producer store with **no pending batches**,
at least 32 MiB size, at least 90% free pages and sufficient headroom. This is a
single worker-owned startup operation; pending records and metadata are retained.
The representative aged case reclaimed about 206 MiB of acknowledged free pages.

## Representative acceptance

Unprofiled runs rotated disabled, enabled and collector-down modes. Each round
used 32 real EC2 tiles, cold/disk/memory cache paths, actual mesh workers, durable
publication/inventory and Mesh v1 synchronization (historical wire version 3) to an isolated opaque peer. All seven
normal services remained running. Live mesh/cache directories and peer settings
were untouched. Gates are at most 2% throughput loss and p95 increase at most
max(1 ms, 2% baseline), including collector outage.

| Run                     | Rounds | Enabled throughput loss | Enabled p95 change | Outage throughput loss | Outage p95 change |
| ----------------------- | -----: | ----------------------: | -----------------: | ---------------------: | ----------------: |
| Fresh                   |      5 |                   1.58% |           -8.36 ms |                  1.44% |          -9.66 ms |
| Fresh confirmation      |      5 |                  -2.19% |           -5.96 ms |                 -0.13% |          -4.46 ms |
| Aged acknowledged spool |      3 |                  -0.74% |           -6.24 ms |                  0.56% |          -1.62 ms |

All gates passed. Negative losses reflect measurement variation, not a speedup
claim. Across these sets, all 1,248 mesh hashes matched and 26 deliberate errors
resolved to their originating actions after transport recovery. Drops, gaps,
storage failures, collector rejections and enabled-mode send failures were zero.

Aggregate workload CPU remains about 6–10% higher, approximately 0.06–0.10 core at
this load (about 1.3% of this eight-core machine's capacity at the upper end).
Fresh-run median sums of fixture peak RSS were 871/931 MiB and 883/920 MiB
disabled/enabled. This establishes local workload acceptance, not negligible
overhead for every deployment. Revalidate other hardware, workloads and larger
collector histories; this is not a near-quota collector soak.

Raw summaries are in the container under
`/app/logs/telemetry/representative/<run-id>/summary.json`:

- Fresh: `71a45178-baf4-425a-bf0b-9d6b42040b98`.
- Confirmation: `4bf353c8-7b35-4416-9020-209943004ad0`.
- Aged: `30efac79-e10c-4103-9c54-5c25096c3ddb`.

Workspace logs are `logs/telemetry/representative-dominant-spool.log`,
`representative-dominant-confirmation.log` and
`representative-dominant-aged-final.log`. Earlier failed aged/legacy-layout
diagnostics are retained as evidence, not counted as acceptance passes.

## Recovery and activation checks

All 25 native-container telemetry tests passed without skips, including SIGKILL
after WAL commit before checkpoint, exact timestamp/error-context recovery,
disk-full atomicity, pinned-reader backpressure/resume, bounded expiration,
pending-spool preservation, empty-spool reclamation, retries and deduplication.
Dependency audit: zero violations. Final log:
`logs/telemetry/dominant-final-all-tests.log`.

Enabled through the existing configuration API, preserving its revision and CSRF
checks, then restarted the development container. All seven emitters reported
fresh health with zero dropped records, storage failures and send failures;
collector rejection/storage-failure counters were zero. Root readiness and all
six child services were healthy. Startup ID:
`609ede31-cd8e-4f55-b282-8ae0f4598455`.

A live tile read returned 200. A deliberate unindexed tile request returned 404;
its retained trace contained six distinct request/error lifecycle records,
reported complete with no missing spans/parents/receivers, and resolved through
the originating action lookup. Trace ID:
`4ac522925a3b9a1ae50d7c245c55a17a`.

For backups, close the emitter cleanly or use SQLite-aware backup. An active WAL
database includes its WAL state; copying only the `.sqlite` file can omit committed
records. Keep private credentials and telemetry files out of public mounts.
