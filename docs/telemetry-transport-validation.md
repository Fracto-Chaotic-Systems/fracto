# Telemetry private transport: profiling and validation

Date: 2026-12-17. Follow-up to the
[group-copy optimization](telemetry-group-encoding-validation.md). Normal service
telemetry stays disabled during isolated measurements. ADR-0016/0018/0019 budgets,
memory history (60 seconds), demand gating and the three-viewer limit are unchanged.

## Evidence and change

Fresh baseline CPU diagnostic `26a29afd-6af5-4d91-ac83-f26536b14e17` uses the
existing workload, one round of 32 tiles and three protocol viewers. In the source
producer's three-viewer profile, Runtime self samples total 33.06 ms, native Undici
17.88 ms and async-hooks 17.70 ms. Admin Undici samples total 60.60 ms but include
business fetches. Async-hook samples also include business context propagation;
these categories cannot all be attributed to telemetry. The next avoidable
delivery hotspot is the general fetch/stream machinery around small private batch
requests. Capture/JSON assembly remains material. Collector storage is smaller
than these producer categories; durability is not weakened to address them.

The SDK's `TelemetryTransport` now sends already serialized batch-group strings
using a single reusable `node:http` connection. It avoids private batch fetch's
stream/promise machinery without adding a worker or changing application fetch.
There is one in-flight send, an 8 KiB ACK bound and a two-second wall deadline.
Malformed, interrupted, oversized or failed responses retain the original batches
for retry. Runtime still validates exact ordered batch IDs and durable ACKs.
No application path awaits delivery. Idle demand streams retain their existing
implementation; the sender is allocated lazily only for actual delivery.

Validation also exposed an existing explicit-flush race. An explicit caller could
persist a new batch while an older send was active, then return after that older
send without delivering the newly persisted records (the capture queue was already
empty). Explicit waiters now recheck delivery after the active send; ordinary
periodic flushes keep their previous cadence. A controlled blocked-send test proves
both traces' terminal records are delivered before the explicit wait returns.

Event capture and serialization are unchanged: original capture-time timestamps,
span/trace/action/error IDs, distinct unsampled stages, byte bounds, demand expiry
and observation-window rules remain. Optional durable spools/collector still use
FULL commits. Only private telemetry batch delivery changes.

The isolated delivery diagnostic alternates five rounds of 200 groups per sender
after warm-up, with identical 35,056-byte bodies and byte-exact receive/ACK checks.
Median fetch CPU is 170.614 ms versus 81.026 ms for the callback sender (52.5% less).
Median wall time is 124.883 ms versus 60.997 ms (51.2% less). CPU includes the
identical local endpoint; these numbers are delivery diagnostics, not workload
acceptance. All 2,060 warm-up/measured requests are checked.

Candidate diagnostic `7f16cb9d-dcbc-48ee-af12-423ad74b6bc2` repeats the same native
one-round representative profile. Source Runtime self samples are 28.55 ms and
async-hooks 7.83 ms; Undici falls below the summary's top 30 source file categories
(the persistent control stream still uses fetch). Admin Undici remains 60.18 ms,
consistent with business HTTP work remaining there. Source/admin total thread CPU
is 1,488.542/669.609 ms versus baseline 1,672.472/768.638 ms, but includes all business
work and noise. This is supporting profiling evidence, not a causal speedup claim
or permission to enable telemetry. Profile runs never establish acceptance.

## Validation

All 73 focused telemetry tests pass, including real viewer admission/error recovery,
exact delivery, failure/retry handling, the explicit-flush race and FULL durable ACK
semantics. All 38 mesh-coordination checks pass. Required checks report zero
dependency violations, 298 JavaScript files passing syntax, and 26 migration files
validated. The general regression run reports 720 passed / 36 skipped / 14 failed
with inherited container deployment settings; all 34 tests in the four affected
startup/inference/authorization files pass when deployment variables are removed
from the test subprocess. No normal server settings were changed. This is not a
single green `npm run check`; detailed evidence is in `transport-check.log` and
`transport-env-recheck.log`.

Clean run `310f0b09-66b9-41ca-aa90-2054456d86e4`, five rotating rounds / 32 tiles:

| Mode | Median tiles/s | Pair p95 ms | Throughput loss | p95 increase ms | Gate |
| --- | ---: | ---: | ---: | ---: | --- |
| Disabled | 7.11773 | 406.842 | baseline | baseline | — |
| Armed idle | 6.99318 | 414.255 | 1.75% | 7.413 | PASS |
| One viewer | 6.84969 | 413.558 | 3.77% | 6.716 | FAIL |
| Three viewers | 6.65434 | 412.556 | 6.51% | 5.714 | FAIL |
| Ingestion outage, three viewers | 6.27790 | 473.888 | 11.80% | 67.046 | FAIL |

The throughput limit is 2%; this baseline's p95 allowance is 8.137 ms. Active
three-viewer latency passes, but throughput fails. One-viewer throughput and both
outage gates also fail. All active modes therefore fail acceptance. Absolute
baselines vary between runs; the difference from the previous 7.42% result does
not establish a causal end-to-end improvement. The isolated delivery CPU benefit
and reduced producer samples justify retaining this smaller sender, but do not
qualify it for enablement. Remaining capture/JSON work and asynchronous context
cost remain material; application work inside tracing stacks must not be counted
as tracer cost. No context propagation or required records were removed.

All **800 payload hashes** and **15 complete correlated error recoveries** pass.
There are zero viewer failures, recovered-trace gaps, rejected events or storage
failures. Existing capture/queue no-loss assertions pass; ingestion outage retries
successfully. Collector totals are 34,673 accepted events, 573 requests, 1,432
batches and 432 commit jobs. Final memory history contains 9,732 events /
18,481,152 database-page bytes, with 24,941 expired rows removed. Aggregate measured
commit time is 40.258 ms; SQLite 3.54.1, journal mode memory, no WAL/SHM bytes.
Page bytes exclude other runtime/process memory; all existing caps remain.

**Telemetry remains disabled in all seven normal local services.** Fresh status
confirms active/saved false, all seven scopes false and no pending application;
root is ready, all six children healthy, collector read endpoint returns 404. No
normal flags were enabled or services restarted. Sanitized status/health evidence
is saved alongside the run log.

The representative harness uses three separate-process protocol viewers consuming
real WebSocket frames and bounded periodic activity reads in fan-out/outage modes,
plus disabled, armed-idle and one-viewer controls. It exercises fetching, cold/disk/
memory cache reads, mesh generation, file storage and Mesh v1 synchronization (historical wire version 3), with
payload hash and complete causal error recovery checks. It does not measure three
React Flow browser renderers; normal UI/server telemetry remains disabled. No
profiler, builds or tests overlap clean acceptance. The gate remains at most 2%
throughput loss and p95 increase at most max(1 ms, 2% of baseline).

Evidence is under `logs/telemetry/`: `transport-baseline-profile.log`,
`transport-baseline-profiles.jsonl`, `transport-candidate-profile.log`,
`transport-candidate-profiles.jsonl`, `transport-isolated.jsonl`, and
`transport-final-tests.log` (superseded by the final 73-test phase in
`transport-check.log` after the explicit-flush fix). Also see
`transport-race-recheck.log`, `transport-env-recheck.log`,
`transport-validation.log`, `transport-summary.json`,
`transport-disabled-status.json` and `transport-disabled-health.json`.
Native run directories contain detailed profiles.
No commits, pushes or normal service enable/restart are part of this follow-up.
