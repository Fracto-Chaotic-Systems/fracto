# Telemetry visualization implementation and validation

Date: 2026-12-17. Scope: root/SDK read APIs and the UI repository. No visualization
code runs in the domain services. No commit, push or remote deployment is included.

## Latest private-transport follow-up

The [private-transport report](telemetry-transport-validation.md) replaces batch
fetch machinery with bounded callback HTTP delivery and fixes an explicit-flush
race. Five-round validation with three protocol viewers passes 800 payload hashes
and 15 complete error recoveries. Three-viewer throughput loss is **6.51%** (limit
2%), p95 increase **5.714 ms** (allowance 8.137 ms). Throughput still fails, so all
seven normal local services remain disabled. All 73 telemetry tests pass;
timestamps, correlated stages and optional FULL recording remain unchanged.

## Preceding group-encoding follow-up

The [group-encoding report](telemetry-group-encoding-validation.md) profiles direct
CPU/allocation cost, removes redundant memory request-group copies, and repeats
five-round validation with three protocol viewers. The retained run passes all
800 payload checks / 15 error recoveries but still fails the existing budget:
three-viewer throughput loss **7.42%**, p95 increase **21.460 ms** (allowance
10.031 ms). All seven normal local services remain disabled. No timestamp,
correlation, validation, retention or durability guarantee is relaxed.

## Preceding demand-driven profiling follow-up

ADR-0019 restricts observation to three connected viewer IDs per server and fixes
memory history at 60 seconds. Inactive/hidden/paused UI views release demand; read
APIs require an admitted connection and cannot activate capture. Seven private
control streams stop capture, resource sampling and scheduling while idle, with
absolute 2.5-second expiry. Readiness and observation-window boundaries are explicit;
late worker records are excluded. Original timestamps and correlated stages remain
unsampled. A request-scoped endpoint classification removes repeated resolution
within signed outbound context construction; there is no stale global config cache.

Diagnostic profile `a261d72b-5797-4be3-80ea-6d6bb89fb76b` ran one round, 32 tiles,
five modes (disabled, armed idle, one viewer, three viewers, ingestion unavailable),
with real tab 5 Live and all seven emitters fresh. All 160 mesh hashes and three
complete error recoveries passed. Profiling timing is not acceptance: idle was an
outlier and the inspector itself adds substantial work. Source main-thread samples
are dominated by synchronous business I/O and garbage collection; inclusive
`TelemetryContext` stacks include application work and cannot establish tracer cost.
Collector validation self time was about 8 ms; its SQLite worker showed about 21 ms
in statement execution for the observed one-viewer mode. These are sampled values,
not isolated overhead measurements. No strict checks or durability semantics were
removed. The clean five-round run and final operational decision are recorded below
once validation completes.

### Clean representative result and operational decision

Run `dee94a87-2b68-4de3-a249-d484b713b888`: five rotating rounds, 32 tiles per
mode, native Node 22.24 / SQLite 3.54.1, default memory recording, no inspector or
experimental Node flags. Actual development tab 5 remained selected and Live with
all seven emitters fresh at start, midpoint and completion. Pause/resume and a
complete cross-service trace handoff/return were also checked in that real tab.
The domain fixture collector uses separate viewer sockets on the same local
resources; benchmark records are not injected into the normal live graph. This
measures service/collector load alongside the real tab, not full browser rendering
of every benchmark record. Fixtures leave real cache/mesh/peer settings alone.

| Mode                                 | Median tiles/s | Median pair p95 ms | Throughput loss | p95 increase ms | Gate |
| ------------------------------------ | -------------: | -----------------: | --------------: | --------------: | ---- |
| Disabled                             |        6.18410 |            466.521 |        baseline |        baseline | —    |
| Armed, no viewers                    |        5.89207 |            482.118 |           4.72% |          15.597 | FAIL |
| One connected viewer                 |        5.63622 |            543.756 |           8.86% |          77.235 | FAIL |
| Three connected viewers              |        5.58320 |            555.725 |           9.72% |          89.204 | FAIL |
| Ingestion unavailable, three viewers |        5.73462 |            532.425 |           7.27% |          65.904 | FAIL |

The unchanged limits are at most 2% throughput loss and at most 9.330 ms p95
increase for this baseline (`max(1 ms, 2%)`). Run-to-run variation is material;
these results neither establish pure idle overhead nor demonstrate a net speedup
from the refinements. No mode qualifies for enablement.

All 800 generated/shared payload hashes and 15 complete correlated error recoveries
passed. Idle mode asserted zero newly accepted records during each workload.
No reported drops, gaps, storage/send failures, rejected batches or viewer failures
were accepted. Collector totals: 34,894 events, 655 requests, 1,627 batches, 505
commit jobs; final retained history 9,451 events / 15,839,232 database-page bytes.
Indexed retention removed 25,443 expired rows. Aggregate measured transaction commit
time was 49.005 ms; journal mode memory, WAL/SHM bytes zero. Database pages are not
total process RSS, and the 64 MiB page cap plus bounded queues remain the limits.

The performance condition failed, so `FRACTO_TELEMETRY_ENABLED=false` was validated
and saved through the existing configuration API (request
`74381c61-9e8a-4c1b-a8a8-d3f0db036a5b`), followed by a local restart. Enablement is
held. Code and documentation remain uncommitted; no push or remote rollout occurred.

Artifacts: `logs/telemetry/demand-active-tab-validation.log`,
`logs/telemetry/demand-final-summary.json`; native result/profile files under
`logs/telemetry/representative/<run-id>/` in the development container volume.
Diagnostic run: `logs/telemetry/demand-active-tab-profile.log` and
`logs/telemetry/demand-profile-summary.jsonl`. Tests and final status evidence follow
below; older measurements retain their original recording/viewer policies.

### Final verification

Final verification: the latest focused native run passes **67 telemetry tests**.
The successful full application rerun passed **38 mesh-coordination tests** and
**734 application tests / 36 skips / zero failures**. The focused
suite exercises real three-viewer concurrent admission, slot-bound reads, zero
idle events, absolute lease expiry, window isolation, accurate timestamps,
causal errors, one-minute filtering before maintenance, memory loss and durable
replay. Existing cross-service error/restart/quota checks remain intact.

A broader initial run exposed an unused text re-export incompatible with existing
standalone catalog tests and an overbroad default CORS header addition. Both are
fixed: existing catalogs evaluate independently, service CORS defaults are
unchanged, and only telemetry read routes advertise the viewer header. All 25
affected integration checks pass; the full successful rerun above includes them.
These fixes do not change event capture, batching or the timed workload path.
Post-timing browser checks also hardened connection failures: disconnected status
probes omit the viewer header, pending upgrades time out, duplicate close signals
cannot multiply retries, and intentional cancellation reports AbortError rather
than a false viewer-limit response. Five added focused regressions cover these
paths. A fresh browser tab 6 shows the correct disabled state; temporary diagnostic
logging was removed. These changes leave connected event rendering and emitter
capture unchanged and do not establish new performance acceptance.

HTTP LAN viewer IDs use secure `getRandomValues` when `randomUUID` is unavailable;
the localhost path used during timing is unchanged and has a regression test.

Final UI lint and production build pass (lazy telemetry 301.51 kB / 100.23 kB gzip;
existing main-chunk size warning remains). Syntax passes for 295 JavaScript files;
dependency audit reports zero violations. The three modified repositories pass
whitespace checks. Final code was restarted with telemetry disabled. Status proof
is restricted to non-secret fields in `demand-final-disabled-status.json` and
`demand-final-disabled-health.json` under `logs/telemetry/`; the browser displays
“Telemetry disabled or endpoint unavailable.”

The API/schema, updated plan, ADR-0019, file inventory and nearest READMEs describe
the as-built demand/retention rules. No commit, push or remote deployment was made.

## Previous memory-first follow-up

[ADR-0018](decisions/0018-memory-first-telemetry.md) makes memory-only the default
when telemetry is enabled; durable recording is an explicit startup option.
Producers retain exact serialized batches in bounded 4 MiB/256-batch retry queues.
The collector uses worker-owned SQLite `:memory:` with memory temporary storage,
a 64 MiB database page cap and five-minute recent retention (configurable
10–3600 seconds). Mode, collector epoch and retention are exposed; the tab and
trace inspector disclose that restart/eviction loses memory history. Existing
disk recordings are neither opened nor deleted in memory mode.

Timestamping, IDs, per-span sequences, parent/action links, strict validation and
all required lifecycle stages are unchanged. Retry reuses exact batch/event data.
Eviction reports exact lost-event counts immediately and marks affected history;
trace retention tombstones partial history. Memory ACKs report `durable:false`;
explicit durable producers require `true` and retain FULL-durable replay.

The 59-test focused native suite passes, including new mode/eviction/ACK tests
and the existing real process-kill, quota, deduplication and error recovery cases.
UI lint and production build pass (final lazy telemetry chunk 299.25 kB / 99.32 kB gzip;
existing main-chunk size warning remains). The full application suite passed
(59 focused, 38 mesh-coordination checks; main group 734 passed / 36 skipped /
zero failed). Dependency audit: zero violations. Syntax: 293 JS files passed.
The complete active-tab run below fails the unchanged performance gate; local
telemetry is disabled rather than accepted.
The initial memory run (`logs/telemetry/memory-active-tab-validation.log`)
stopped at the first outage mode: a 64-batch count cap evicted 505 events before
the 4 MiB byte cap was full. It failed correctness and is not acceptance. The
count bound is now 256 batches under the same 4 MiB cap; all six memory safety
tests pass after this correction. A clean complete rerun is required.
The next attempt (`logs/telemetry/memory-buffer-active-tab-validation.log`)
passed outage loss assertions but could not recover the diagnostic trace: the
old harness's reconnect helper closed/recreated producer runtimes, discarding
memory queues by design. It is also not acceptance. The harness now injects
HTTP 503 at the collector's ingestion endpoint, then restores ingestion at the
same address without restarting emitters. Ten observer readers remain connected.
This exercises bounded same-process outage/retry; restart loss is tested separately
and explicitly reports unknown history. Workload, correctness assertions and
performance budgets are unchanged. Earlier durable-mode
measurements below remain historical failures, not memory-mode acceptance.

### Completed memory validation and rejected helper experiment

The first complete memory-only run (`802a469d-6053-4d45-8c62-ffb3ba98c91c`)
passed all 640 mesh hashes and 15 error-to-origin recoveries, with no reported
capture gaps/drops/storage failures, collector rejections or viewer failures.
It still failed the unchanged performance gate:

| Mode                            | Median tiles/s | Median pair p95 (ms) | Throughput loss | p95 increase (ms) | Gate             |
| ------------------------------- | -------------: | -------------------: | --------------: | ----------------: | ---------------- |
| Disabled                        |        6.18019 |              492.870 |               — |                 — | Baseline         |
| Emitter only                    |        5.78564 |              513.548 |           6.38% |            20.678 | Fail             |
| Ten viewers                     |        6.03981 |              490.096 |           2.27% |            -2.774 | Fail: throughput |
| Collector ingestion unavailable |        5.37708 |              507.258 |          12.99% |            14.388 | Fail             |

The collector retained 35,567 records in 37,097,472 bytes of memory database
pages; journal mode was `memory`, WAL/SHM zero, with about 60.02 ms total commit
time over the entire run. No telemetry journal persistence occurs. Evidence:
`logs/telemetry/memory-continuous-active-tab-validation.log`.

A subsequent diagnostic profile (`8b920a8b-c058-4b4c-8692-69992bc2bdee`) is
excluded from acceptance. Inclusive application/GC/HTTP stacks are not pure
capture overhead. An experimental full-body helper path passed 61 safety tests
and looked faster in an isolated JSON benchmark, but its representative run
(`bb9610df-e1f3-4d0b-b253-58f30656113b`) failed more severely: emitter-only
12.41% / +116.27 ms, ten viewers 14.83% / +88.24 ms, outage 19.76% / +110.29 ms.
All 640 hashes / 15 error recoveries still passed. The JSON/text experiment
introduced an additional full-body buffer; the helper changes, their experiment
only tests and benchmark switches were removed. The retained implementation is
the one measured by `802a469d`, not this rejected candidate.

Logs: `logs/telemetry/memory-profile-summary.log`,
`logs/telemetry/memory-native-helpers-validation.log`, and the isolated
`memory-json-{pump,native}-diagnostic.log` files. Final regression checks after rejection pass on the retained implementation:
59 telemetry checks, 38 mesh-coordination checks and 734 main-suite tests passed,
36 skipped, zero failed (`logs/telemetry/memory-final-application-tests.log`).
Final syntax checks passed for 293 JS files; dependency audit and whitespace
checks pass.

All 16 existing recording database/WAL/SHM files have identical names, byte sizes
and modification times before and after memory-mode validation/profiling
(`logs/telemetry/memory-recordings-{before,after}.json`). A live memory error
lookup found trace `35c7cf10f7a3c320b282a01d14bf405b`, complete / three errors /
14 correlated records; browser selected-failure drill-down and return to Live
verified the memory-retention disclosure and capture timestamps. The actual tab
remained selected, visible and Live during representative runs; as in the durable
follow-up below, load fixtures use an isolated collector and observer sockets on
the same local resources, rather than injecting benchmark data into the live graph.

The unchanged budget remains unmet. Local telemetry was disabled through the validated configuration API and restart.
All seven runtime scopes report `FRACTO_TELEMETRY_ENABLED=false`, saved/active
values agree with no pending change, and the collector endpoint returns 404
(`logs/telemetry/memory-final-disabled-status.json`).
Final UI text review replaced the old promise that retained traces remain
available after disconnect with a warning that history may be incomplete or
unavailable. Shared plain-JS telemetry text supports both transport tests and JSX
views; four affected UI tests, lint and production build passed after this copy fix.

Broader rollout is held. Optional durable recording retains its safety guarantees,
but this memory-mode work does not certify its performance.

## Implemented behavior

Admin → Servers → the local server page has a **telemetry** tab beside the existing
tabs. Its React Flow renderer loads on first use. Rectangles represent the seven
services, mesh worker, memory cache, tile index, queue/claims, mesh inventory and
logical tile/source/mesh volumes. External EC2 and peers are opaque rectangles.
Dashed directed connectors distinguish API requests, response payloads and local
read/write/dispatch flows. Configured routes remain faint without fresh activity.
Returned payload animation requires observed bytes; a local request failure does
not prove remote processing. Volumes do not imply measured occupancy or mount paths.

The diagram has pan/zoom, an expanded view, an accessible entity list, optional
service API routes and bounded external expansion. Endpoint selection remains
available for endpoints outside the displayed graph. Reduced motion disables
moving dashes. Service controls expose availability and emitter freshness
separately. Selection shows available interval counters and process metrics.

Select an entity/edge to inspect retained events, or switch to errors. Each event
opens its trace, exact captured record and sanitized error details. Trace records
retain capture timestamps, within-span sequence, parent and shared-work links.
Pagination, originating-action lookup, related trace navigation and deep links via
`?telemetryTrace=<trace-id>` are supported. Completeness/retention comes from the
collector, not a guessed total ordering of arrival times. Live arrivals do not
silently relabel a previously queried active trace complete; refresh rechecks it.

## Bounds and performance choices

- React Flow 13.1.0 is pinned in the UI lockfile. The initial production build
  emitted a separate 273.91 kB / 95.80 kB gzip telemetry JavaScript chunk and a
  15.19 kB / 2.75 kB gzip stylesheet. It is not eagerly loaded on ordinary pages.
- Fixed entity positions avoid continuous layout computation. Overview updates
  publish at most four times per second, with at most 1,800 latest summary slots.
  Gauges expire rather than turning unknown observations into zeros. New instance
  health clears obsolete current-state gauges.
- One stream per active viewer: opening a trace freezes the overview and replaces
  its subscription with a selected-trace stream. Return to live topology resumes
  overview snapshots. Hidden tabs,
  page visibility changes, pause and unmount dispose subscriptions and abort
  effect-owned fetches. Access denial stops overview retries; HTTP polling is a
  labeled fallback. Reconnection reloads current state and trace backfill.
- Trace history uses one shared 2,000-record buffer for backfill and live arrivals,
  displayed 100 per page, plus one selected-failure record. Recent
  journal pages return 50 records; details serialize the complete captured JSON
  only when opened. Display caps are distinct from collector retention/expiry.
- The activity endpoint scans at most 512 indexed-rowid journal entries, or 50
  for an unfiltered page. It performs no capture-path write and adds no maintained
  index. Each page exposes its scan continuation even when filters match nothing.
- Identical requests share a serialized response for two seconds in a bounded
  32-entry cache. At most two uncached scans are admitted concurrently. All reads
  retain the existing authorization; private producer/context tokens never enter
  browser configuration. Development CORS and production WebSocket proxy support
  use existing origin/session rules.

The bounded scan replaces the plan's proposed maintained activity index. It is
deliberately a recent-event browser with explicit older-page scanning, not an
exhaustive indexed time-window or free-text search. Summary counts describe the
latest reported interval, not cumulative counters, unique meshes, exact rates or
p95. External returned HTTP payloads and incoming mesh production are distinct.

## Functional verification

The initial native-container telemetry suite passed 26/26 without skips, including
the new authorized filtered journal/CORS test and the existing WAL/FULL crash,
quota, timestamp, correlation and recovery tests. Targeted UI/model/stream/tab
tests passed; the final regression counts are recorded below after the last run.
Initial React lint and production build passed. Boundary audit reported zero
violations, and the root syntax check passed 288 JavaScript files before final
fixture additions.

Live browser review used `http://localhost:3106/admin`: selected the local server,
opened telemetry, observed seven fresh emitters and the rectangular React Flow
graph, opened retained errors, then followed trace
`62320cc66419e2517b18e921b62dba6e` to action
`1b15097b-e27a-4337-83a6-bd3ac9c59d49`. The complete trace showed five distinct
issued/context/headers/failure/response records for HTTP 403. Switching back to
general closed the telemetry view's active subscriptions. Browser review caught
and corrected an unset-error-ID selection badge; a render regression covers it.

Logs are under `logs/telemetry/ui-*`. Tests use isolated telemetry directories;
representative domain fixtures do not edit live caches, meshes or peer settings.

## Representative viewer-load validation

The representative command exercises real configured EC2 tile downloads,
disk/memory cache hits, mesh workers, validation, durable publication/inventory and
Mesh v1 synchronization (historical wire version 3). It checks hashes, no capture loss and error-to-origin recovery
after collector outage. Gates remain at most 2% throughput loss and p95 increase
at most max(1 ms, 2% baseline). Earlier emitter acceptance is not automatic proof
that a new viewer workload meets these gates.

An initial run interrupted by the required stack restart is excluded. The first
completed three-round one-viewer run failed: 23.46% throughput loss and +70.78 ms
p95. A five-round ten-viewer run failed: 7.90% loss and +15.37 ms p95; outage
throughput loss was 4.14%. These failed logs are retained. Their clients also
parsed/read telemetry in the collector's process, unlike real browser clients.

The corrected harness runs the explicit `telemetry_viewer_load.js --serve-fixture`
client in a separate process. It rotates disabled, emitter-only, emitter plus ten
viewers and collector-down modes, separating server CPU from client parsing and
exposing the incremental viewer cost. Viewers use real WebSockets and a bounded
activity read every five seconds, more frequent than the UI's manual event reads.
This is delivery/read validation; it does not measure browser paint cost or prove
a thirty-minute browser memory soak. Final results and rollout limits follow.

Final corrected run: five rotated rounds of 32 tiles per mode, 640 meshes with
matching hashes, 15 error-to-origin recoveries, zero capture gaps/drops/storage
failures/collector rejections and zero viewer failures. All producer spools used
eligible WAL/FULL; the collector remained DELETE/FULL. No durability, timestamps
or required records were relaxed.

| Mode                         | Median tiles/s | Median pair p95 | Throughput loss vs disabled | p95 increase vs disabled |
| ---------------------------- | -------------: | --------------: | --------------------------: | -----------------------: |
| Disabled, no viewers         |         4.6968 |       618.23 ms |                    baseline |                 baseline |
| Emitter only                 |         4.2284 |       754.17 ms |                       9.97% |                135.95 ms |
| Emitter + ten viewers        |         4.5482 |       751.55 ms |                       3.16% |                133.32 ms |
| Collector down + ten viewers |         4.6717 |       636.09 ms |                       0.53% |                 17.87 ms |

Median server/fixture CPU was 7,025.84 / 8,562.33 / 8,213.42 / 7,798.05 ms in that
order, excluding the separate simulated client process. Viewers did not add a
median throughput/p95 regression relative to emitter-only in this run; that is
not evidence of a speedup. Emitter-only performance also failed to reproduce the
earlier accepted emitter baseline. Timing varied substantially between runs;
background contention was observed but is not established as the sole cause.

**The combined performance gate failed.** The ten-viewer p95 allowance was
12.36 ms, well below the measured 133.32 ms increase. This implementation is a
local reviewable UI; it has not been pushed or approved for broader rollout.
Existing local emitter enablement is unchanged. Ordinary pages do not load the
graph or open its subscriptions. Reproduce and profile the emitter-only regression
under controlled load, then rerun the unchanged four-mode workload before broader
rollout. Do not increase the budget or weaken capture/durability to obtain a pass.

Evidence: `logs/telemetry/ui-representative-isolated-clients.log`; container summary
`/app/logs/telemetry/representative/0bbd1aed-34b5-46ba-91ab-39ad2047941c/summary.json`.
Earlier failed run IDs are `d58557c8-ec93-4f5b-93c6-b18e9518873d` and
`aa18c5ac-6b09-45e7-bae1-ce54802eeb71`.

Initial UI implementation native regression suite: **40 passed, zero failed/skipped**
(`logs/telemetry/ui-final-native-tests.log`), including cache coalescing, two-read
admission, safe error selection, restart gauge reset, stream cleanup and existing
durability/correlation recovery. Boundary audit: zero violations. Root syntax:
289 JavaScript files passed. See the final build/lint logs for the last UI changes.

Final UI-only suite: 13 passed, including a deferred React state-updater test that
verifies complete captured batches survive clearing the transport buffer. React
lint passed. Production build passed with the existing large-main-chunk warning;
telemetry remains lazy-loaded. Selected failures are fetched directly so an error
outside the first trace page is visible immediately while earlier context paginates.
Final local restart: `4a7b3407-64bf-4ae0-9e40-644aaf31739f`; root ready and all six
child services healthy. Live browser review also verified expanded topology and
pause/resume after the final restart.

After refreshing the development Vite watcher, final live review verified switching
from overview to trace-only subscription, immediate selected-failure context
(trace `fe2096ccce2771079c5ac9ad7000e5ab`, complete / one recorded error / five
records), and Return to live topology. Hidden views unload the graph; paused views
stop animation while retaining manual diagnostic inspection.

Final reload verification found and fixed an existing Vite emitter handoff defect:
Vite configures the next server before closing the previous one. The plugin now
starts on HTTP listening and awaits durable shutdown after HTTP drains, so the
next generation receives its own live emitter. Two lifecycle regression tests
pass; two real consecutive config reloads produced distinct fresh instances
`0f19a8e4-680d-41c3-9f94-61d28b022e07` and
`e6723fae-2160-49d5-ba94-a0f3a131a645`, with zero reported drops/storage failures.
Evidence: `logs/telemetry/ui-vite-reload-check.json`. UI-server requests during the
earlier stale-emitter period were not captured and cannot be reconstructed;
the isolated representative benchmark journals were unaffected. This functional
fix does not supersede the failed performance gate above. Final lazy telemetry
bundle: 279.14 kB / 97.29 kB gzip; production build and React lint passed.

## Emitter-only regression follow-up

Profiled run `19fc2151-061d-46f9-96d4-6a28c6e61359` separates collector,
coordinator, source and opaque peer main/storage threads. SQLite durable commits
dominated telemetry-specific cost. Inclusive tracing stacks include application
work; source async-context self time was about 19 ms versus about 66 ms in
telemetry capture/HTTP helpers. The one-round profile is diagnostic, not acceptance.

Changes preserve capture timestamps, IDs, all required lifecycle boundaries,
100 ms persistence, 250 ms transport and FULL durable acknowledgement:

- Acknowledged spool rows are excluded by a bounded read-only filter until their
  deletion shares a capture commit. Idle cleanup is bounded; failed cleanup stops
  draining at 16 acknowledgements. Retained rows safely replay after process death.
- Persistence and transport share wall-clock 100/250 ms deadlines across local
  producers, allowing cross-process sync/request coalescing without longer waits.
  Capture times remain unrounded. Scheduler tests cover shared deadlines, drift,
  actual callback observation time and disposal.
- Periodic transport no longer cuts a partial persistence window short. Explicit
  flush/close and capture-pressure flushes still force immediate persistence.
- Producer WAL's emergency growth guard is above normal automatic checkpoints,
  avoiding forced truncation of a reusable log while keeping its 8 MiB reservation.
- Native async body iteration observes exact byte counts and completion without
  an extra stream/Response pump. Cancellation, errors, demand, locks and resumed
  iteration preserve their context and capture-time boundaries.
- Eligible collectors use WAL/FULL with a 256 MiB reservation inside their existing
  cap, 40-by-100-record / 4 KiB admission bounds and checkpoint backpressure.
  Retention and capacity removal use indexed, 512-record transactions, tombstoning
  partial traces before deletion. Old index migration finishes in rollback mode
  before WAL eligibility on the next open. Unsupported/small/nearly full journals
  keep rollback FULL. The default 2 GiB collector allows 1.75 GiB for database pages.
- Trace rows and completeness metadata use one atomic read snapshot, preventing
  a retention race from reporting partial history as complete.

The pre-collector-optimization clean run
`f29a46b1-44b7-4013-8609-995b878048e3` still failed: emitter-only 3.22% throughput
loss / +8.36 ms p95, ten viewers 6.75% / +4.87 ms, outage 8.30% / +44.55 ms.
The earlier `0bbd934a-d694-4330-a528-f1f5a96c20f9` run overlapped tests in its
opening modes and is diagnostic only. Logs are retained.

A lossless worker-side compression candidate reduced serialized spool bytes by
about 86%, but failed representative gates (`8f89972d-2a92-463b-8082-7ebc2fb1a0c4`):
emitter-only 5.78% / +33.73 ms, viewers 5.37% / +39.32 ms, outage 5.08% / +65.49 ms.
Its writer was removed. New writes retain their existing plain format; a bounded
read-only decoder preserves recovery of the isolated experimental spools.

Commit counters in that run measured about 4.8 seconds of collector rollback
commits. The subsequent rotated collector storage diagnostic measured median
DELETE/FULL versus WAL/FULL total time 200.52 / 114.67 ms and durable commit time
162.54 / 76.47 ms, with similar CPU. This isolates a meaningful cost reduction;
it does not establish representative acceptance. Evidence:
`logs/telemetry/ui-regression-collector-storage.log`.

Final regression suite: **55 passed, zero failed/skipped**
(`logs/telemetry/ui-regression-aligned-tests.log`). This includes actual collector
process-kill recovery with exact events/error/action indexes and durable receipts,
pinned-reader backpressure, actual quota failure with retained error context,
large/short-trace bounded retention, old-index migration and atomic diagnostic reads.
The dependency audit passed with zero findings; final root syntax checked 291 JS files.
UI production artifacts and lint are unchanged from the passing build above.

The real local collector has been migrated to WAL/FULL with its retained journal.
The live React Flow tab is used alongside the same five-round, 32-tile four-mode
workload and ten independent observer clients. The tab observes the real local
seven-service collector; load fixtures use their own isolated collector/journals
and real observer sockets/reads, sharing local resources without polluting the live
server's topology. This validates active-tab coexistence and server fan-out; it
does not measure browser paint CPU or certify a browser memory soak.

The first WAL/FULL run (`85d70a9e-f932-4f9e-8409-3ddb14eaba46`), before timer
alignment, still failed: emitter-only 9.72% / +60.17 ms, viewers 10.41% / +48.08 ms,
outage 12.07% / +62.51 ms. Collector commit time nevertheless fell to about 2.33 s
for the complete run; this did not prove the combined budget.

An isolated Node 22 AsyncContextFrame experiment passed 54 telemetry tests and
reduced transport diagnostic CPU/time, but its three-round trial still failed
(`70e03766-97d3-4ada-a86b-5194d86be1a2`): emitter-only 2.27% / +5.76 ms, viewers
4.91% / +34.20 ms, outage 6.67% / +28.82 ms. It was not enabled in live services.
[Node's documentation](https://nodejs.org/download/release/v22.23.0/docs/api/cli.html#--experimental-async-context-frame)
labels that backend experimental and calls for application behavior checks.
The final implementation retains the existing Node backend.

The complete application suite passes with the aligned scheduler on that existing
backend (`logs/telemetry/ui-regression-aligned-application-tests.log`). Tests run
with fixture-owned deployment policy/ports, preserving test flags and read-only
tile infrastructure. Earlier broad attempts inherited the development stack's
operator settings into mocks; the authorization failure reproduced without the
experimental backend. Live authentication/configuration and test assertions were
not changed. The isolated launcher is retained as an ignored diagnostic artifact
at `logs/telemetry/run-isolated-tests.mjs`.

The clean aligned-scheduler run on the existing Node backend
(`081f9d57-3248-4998-af25-53170e27b96c`, five rounds, 32 tiles, ten viewers,
visible live telemetry tab) still fails the unchanged budget:

| Mode           | Median tiles/s | Median pair p95 (ms) | Throughput loss | p95 increase (ms) | Gate             |
| -------------- | -------------: | -------------------: | --------------: | ----------------: | ---------------- |
| Disabled       |        6.80364 |              420.938 |               — |                 — | Baseline         |
| Emitter only   |        6.41701 |              429.195 |           5.68% |             8.257 | Fail: throughput |
| Ten viewers    |        6.34434 |              458.174 |           6.75% |            37.236 | Fail             |
| Collector down |        6.27550 |              473.401 |           7.76% |            52.462 | Fail             |

Allowed throughput loss remains 2%; allowed p95 increase in this run is
8.419 ms (max of 1 ms and 2% of baseline). All 640 output hashes and 15
error-to-origin recoveries passed, with no reported drops, capture gaps, storage
failures, collector rejections or observer failures. The collector committed
35,298 accepted events in 353 ingest commits; total durable commit time was
about 1.85 seconds, with no forced checkpoints. Evidence:
`logs/telemetry/ui-regression-aligned-active-validation.log`.

These optimizations reduce measured component costs but do not fix the complete
representative regression. Broader rollout remains held. Existing local review
emitter flags are unchanged; no additional deployment is enabled by these results.

A final fixture-only trial combined aligned batching with the experimental
context backend (`68abe1ac-ea89-4d53-a5c7-2f41647032d4`, five rounds, 32 tiles,
ten viewers, real tab visible/live). Its 53 focused safety tests passed, but all
performance gates failed: emitter-only 11.14% / +44.09 ms, viewers 7.62% /
+18.88 ms, outage 10.01% / +43.41 ms. All 640 hashes and 15 error recoveries
passed, without reported loss/storage/rejection/viewer failures. This candidate
was rejected; live services never received the experimental option. Evidence:
`logs/telemetry/ui-regression-aligned-context-tests.log` and
`logs/telemetry/ui-regression-aligned-context-validation.log`.

Final live review confirms the selected telemetry tab is visible and Live, with
all seven emitters fresh, six child services healthy and zero reported producer
drops/storage/send failures or collector rejections/storage failures. Retained
trace `fe2096ccce2771079c5ac9ad7000e5ab` remains complete with five records and
one error. Root/UI whitespace checks pass. No budget was relaxed, no stages were
sampled away, and neither the existing persistence interval nor FULL durability
was weakened. The remaining end-to-end regression is unresolved; these results
are not an acceptance or enablement approval.
