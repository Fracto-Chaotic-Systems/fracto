# Local server telemetry

Current local acceptance: memory-mode correctness passes but performance fails
the unchanged gate. Local emission is disabled pending further optimization;
see [latest private-transport validation](telemetry-transport-validation.md).

When enabled, telemetry is memory-only by default. Durable recording is optional.
The previous durable implementation missed renewed active-tab performance gates;
see [current validation](telemetry-visualization-validation.md). Other installations
remain off by default pending their own acceptance.

The emitter runs in the root, data, asset, tiles, admin, UI server and AI
processes. It emits correlated lifecycle records and resource activity without
changing application response bodies. The server page telemetry tab provides a
bounded React Flow overview and retained event/error drill-down; see
[visualization implementation](telemetry-visualization-validation.md).

## On-demand observation

The startup flag arms the feature; capture starts only when an authorized viewer
opens `/ws/telemetry?viewerId=<uuid>`. At most three viewer IDs are admitted
atomically after authorization. Same-ID overview/trace replacement occupies one
slot. Excess viewers receive HTTP 429 before upgrade. Every read API requires
`X-Fracto-Telemetry-Viewer` matching a currently connected slot; polling cannot
activate collection or bypass the limit. Existing origin/session checks remain. Only telemetry read routes add this viewer
header to their CORS preflight; other services keep their existing header policy.

A private persistent NDJSON control stream per service communicates active demand
and its observation UUID. It uses registered producer credentials and loopback
only. Producers acknowledge readiness before the tab reports Live; activation is
not retroactive. Active leases expire after at most 2.5 seconds, with one-second
renewals and absolute expiry checked in event/worker capture. Idle control streams
heartbeat every 20 seconds without collecting workload/resource data. Losing the
stream stops capture, timers and memory sends. A disconnected last viewer stops
capture as soon as the control update is delivered (or the lease expires).

The UI closes viewing connections on pause, hiding, leaving the tab or unmount.
Observation IDs travel in authenticated local causal context and worker messages.
Records from a previous window are excluded; continued work starts with an explicit
context boundary. An unfinished trace from a stopped window is incomplete. No
unobserved period is replayed as live data. Capture timestamps are never replaced
by batch-send timestamps. Already retained records remain readable only through a
newly admitted viewing connection and within retention. Pausing does not create a
background recording session. Optional durable mode follows the same demand gate.

## Enable and operate

Use Node 22.19 or newer. The collector runs SQLite in a dedicated worker. In
memory mode it uses `:memory:` and memory temporary storage, with no telemetry
journal or filesystem access. Durable mode uses FULL synchronous recording in
workers, never in application handlers. Existing SDK package
links and manifests already cover all seven consumers; no new npm dependency is
required.

Set these startup settings through the existing server configuration mechanism
or deployment environment, then restart the local stack:

```text
FRACTO_TELEMETRY_ENABLED=true
FRACTO_TELEMETRY_DEPLOYMENT_ID=lab182
```

Recording settings (startup/restart required):

- `FRACTO_TELEMETRY_RECORDING=memory` is the default. Producers retain at most
  256 serialized retry batches / 4 MiB each, plus the existing 1 MiB capture queue.
  Oldest retry batches are evicted on pressure; exact lost-event counts produce
  a gap record and increment dropped totals immediately. No required stages are
  sampled or coalesced. Retry preserves original event/batch IDs and timestamps.
- The in-memory collector allows 64 MiB of database pages, plus SQLite/runtime
  overhead. `FRACTO_TELEMETRY_MEMORY_RETENTION_SECONDS=60` retains recent history
  for exactly one minute (the only accepted value is 60), subject to that cap.
  Indexed retention/capacity maintenance reclaims at most 512 correlated records
  per transaction and tombstones partial histories. Acknowledgements explicitly
  say `durable:false`; process restart loses memory buffers/history.
- `FRACTO_TELEMETRY_RECORDING=durable` enables existing producer spools and the
  retained collector journal with FULL acknowledgements. The disk guarantees,
  caps and longer retention below apply only to this option. Durable producers
  reject non-durable acknowledgements. Configure the same mode across services.
- Switching to memory does not open, replay, delete or modify earlier recordings.
  Switching back to durable reopens them under their existing retention rules.
  Stop/restart the stack to switch modes; the UI reports mode, and collector
  epochs distinguish restarts. Do not interpret missing/expired history as complete.

See [ADR-0018](decisions/0018-memory-first-telemetry.md). Memory mode changes crash
recovery guarantees, not event timestamps, correlation or lifecycle boundaries.

Choose a stable, non-personal installation label. Telemetry is off by default.
Root generates per-service ingestion credentials and a separate private context
signing key, including for the UI server. None belongs in browser/Vite variables.
Standalone services additionally require a private `FRACTO_TELEMETRY_TOKEN` and
loopback `FRACTO_TELEMETRY_COLLECTOR_URL`. Trusted local correlation requires the
same private `FRACTO_TELEMETRY_CONTEXT_TOKEN` on both services. Context headers
contain a short-lived destination/method-bound HMAC proof, never that signing key.
Remote peer/EC2 calls receive no generated local trace proof.

For durable recording, root sets an absolute `FRACTO_TELEMETRY_DIRECTORY`, defaulting to `logs/telemetry`
in its checkout. It contains the collector database and separate service spools.
In Docker this uses the existing persisted logs volume. Restrict filesystem access
as for private operational logs. Do not put spools on a public static-files mount.
Invalid emitter configuration disables emission without stopping the service.

For stable opaque peer names, optionally configure the private
`FRACTO_TELEMETRY_EXTERNAL_ENDPOINTS` JSON array with entries containing a private
`origin`, a safe `name` such as `LabA`, and an ID such as `external/mesh-peer-lab-a`.
At most 64 aliases are accepted. Only IDs/names enter telemetry, not origins.
Without aliases, configured peers use sorted inventory indexes; those labels can
shift if the peer map changes. EC2 uses `external/ec2-tile-source`.

Root's existing supervisor states accompany the snapshot. Per-process samples
report CPU (100% = one core), RSS/heap in bytes, loop delay in milliseconds,
uptime and transport/capture counters. Readiness without supervisor evidence stays
unknown; missing telemetry alone never means a remote peer died.

In durable mode, eligible producer spools and collectors use bounded WAL/FULL on patched SQLite
and recognized local Linux filesystems; unsupported, small or nearly full stores
retain DELETE/FULL. Producers reserve 8 MiB inside their cap. Collectors require
at least 512 MiB, completed trace/expiry indexes, and a 256 MiB WAL/SHM reservation
inside their existing cap (1.75 GiB data allowance for the default 2 GiB cap).
Collector WAL ingest admits at most 40 batches of 100 records, each at most 4 KiB.
Checkpoint backpressure bounds growth; FULL acknowledgement and replay semantics
are unchanged. Retention/capacity transactions remove at most 512 correlated
records, tombstoning partial history before deletion so it cannot appear complete.
Old collector index migration runs in rollback mode; WAL becomes eligible on the
next open after successful migration. Empty acknowledged producer spools may
reclaim free pages once at startup. See [durable spool acceptance](telemetry-spool-optimization.md)
for the earlier producer-only acceptance; the visualization validation report
records the subsequent collector optimization and performance gate.

## Endpoints and trace context

| Endpoint                                             | Access and result                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /internal/telemetry/v1/demand`                  | Private loopback/scoped producer NDJSON control stream; state/window/absolute lease expiry only, no workload data.                                                                                                                                 |
| `POST /internal/telemetry/v1/demand-ready?id=<uuid>` | Same private producer authorization; acknowledges current observation readiness, 204 or 409.                                                                                                                                                       |
| `POST /internal/telemetry/v1/batches`                | Loopback plus scoped producer credential. Versioned batch ID and events. `202` after memory ingestion (`durable:false`) or FULL journal commit (`durable:true`); duplicate replay does not double count.                                           |
| `POST /internal/telemetry/v1/batch-groups`           | Same producer authorization; up to five batches / 320 KiB total. Validate the entire group before ingestion; acknowledge all batch IDs with actual recording durability. Durable mode uses one FULL journal transaction.                           |
| `GET /api/telemetry/v1/topology`                     | Administrator or explicitly enabled existing anonymous lab operator policy. Seven services, local resource stages and opaque configured external endpoints.                                                                                        |
| `GET /api/telemetry/v1/snapshot`                     | Same read authorization; latest health/summaries, freshness, supervisor availability, collector counters, epoch/cursor.                                                                                                                            |
| `GET /api/telemetry/v1/errors`                       | Same authorization; latest 50 error records, `cursor` pagination and optional `before` timestamp.                                                                                                                                                  |
| `GET /api/telemetry/v1/errors/:errorId`              | Find an error and its trace/action context.                                                                                                                                                                                                        |
| `GET /api/telemetry/v1/actions/:actionId`            | Resolve a retained originating action to its trace IDs.                                                                                                                                                                                            |
| `GET /api/telemetry/v1/traces/:traceId`              | 50 records per page; follow `next` with `?after=`. Includes completeness, missing records/receivers, linked trace IDs and interruption evidence.                                                                                                   |
| `/ws/telemetry`                                      | Read-only authenticated WebSocket, allowed Origin only. Topology, chunked initial snapshot, then health/activity summaries every 100 ms. `?traceId=` selects individual lifecycle records for one diagnostic trace. No ingestion over this socket. |

WebSocket sessions recheck read access every 30 seconds. Clients send only bounded
ping/pong/close control frames; application messages close the connection. At most
3 clients, 60 KiB output frames and 256 KiB socket backlog. Slow readers reconnect
and reload a snapshot or query retained traces. Live cursors reset on root restart.

HTTP ingestion uses at most 100 records / 64 KiB per batch and 4 KiB per event.
Authentication precedes parsing. Invalid body/version/fields return 400, oversized
bodies 413, unauthorized producers 403, rate limits 429 and storage overload 503.
Grouped delivery combines up to four existing durable spool batches (240 KiB)
and one latest-summary batch; its body limit is 320 KiB and 500 records maximum.
Per-event capture timestamps, monotonic elapsed times, IDs and sequences remain
unchanged across grouping and replay. Quiet transport flushes every 250 ms, with
an earlier flush at 384 queued events.
All local producers share wall-clock flush deadlines. Persistence uses
shared 100 ms deadlines, allowing filesystem syncs and collector requests to
coalesce across services without extending either interval. Events keep their
actual capture timestamps; timestamps are never rounded to a flush boundary.
Periodic transport waits for in-flight persistence and never forces a partly
filled capture window to commit early;
explicit flush/close and capture-pressure flushes still persist immediately.
Independent 100 ms persistence keeps the previous capture-to-spool crash window;
neither timer blocks requests.
Durable acknowledgments are reclaimed with the next append transaction. A crash
before reclamation safely replays the same IDs. Acknowledged rows are excluded
from transport using a bounded read-only filter, then deleted with the next
capture commit. Idle cleanup reclaims up to four rows every two seconds; transport
stops draining at 16 retained acknowledgements if cleanup fails. This avoids
acknowledgement-only fsyncs during steady capture without extending the capture
persistence interval. Worker serialization avoids
reparsing complete events on the emitter main thread. Each event's sanitized
capture serialization is also reused for spool writes, avoiding a second full
serialization/structured clone of all event objects. Its weak cache follows the
bounded queued/latest/in-flight event lifetimes. Summary portions are limited to
60 KiB so they cannot overflow or block a group of durable batches. Volatile-only summaries
do not write the journal. The durable HTTP acknowledgment deadline is 2 seconds.
Admission is 40 requests/second per producer and 200 globally. No arbitrary
producer identities or third-party destinations are registered through the API.

An action is the earliest observable local request/job/dispatch. All child
operations retain its action ID and trace ID. Spans have distinct IDs and parent
links, separate queued/start/stage/error/terminal records and monotonic elapsed
times. HTTP caller and receiver spans are distinct; records include issued,
received, processing, response headers/start and stream/body completion. Retries
in the mesh transport share an operation ID and carry attempt numbers. Shared
tile loads have explicit waiter links; follow `linkedTraceIds` for work owned by
another trace. Arrival order and wall-clock timestamps are not a global causal
ordering.

Only source-defined route templates are emitted, after Express resolves the route;
dynamic mount prefixes and query values are omitted. Error context includes fixed
codes, linked observed causes and up to eight allowlisted module/line frames.
Raw messages, stack paths, bodies, user/session IDs, credentials and arbitrary
headers are omitted before spooling. `diagnosticsOmitted` makes this explicit.
Topology stage IDs are owner-qualified; match an event's `nodeId` and `stageId`
to the catalog's `ownerNodeId` and `operation`, rather than treating a stage as a
new process.

## Durability and completeness

Performance is an acceptance requirement: request hooks operate on bounded
metadata and must not change tile/mesh algorithmic complexity. Disabled activity
returns the original result/promise directly. Event sizes are measured once and
reused during batching; a batch removes queued records together. Empty spools are
probed at most every 2 seconds, and failed persistence backs off from 250 ms to
10 seconds independently of network backoff. Pending-batch and receipt-expiry
lookups are indexed. A small indexed trace catalog supports retention/eviction
without rescanning all events each minute; older journals build it once in the
storage worker. No application payload copy/recalculation or telemetry I/O is
added to application handlers. See [ADR-0016](decisions/0016-telemetry-performance-budget.md).
Each child's start record is its parent registration; redundant parent-side
records are omitted. Explicit links remain for shared work. Trace queries check
missing parent spans as well as missing lifecycle sequence numbers. Collector
validation compares allowed scalar values directly and still rejects unsafe
nested fields, without serializing each field for comparison.

Lifecycle boundaries are unsampled. Capture enqueues without awaiting I/O. Memory mode stages serialized retry
batches in memory; durable mode commits spool groups in a worker independently
of network sends. All producers, including
root, use the same bounded HTTP validation/acknowledgement path; telemetry endpoints
are excluded from HTTP instrumentation to prevent recursion. Producers retry
unchanged batch/event IDs until acknowledgement of the configured kind. In
durable mode only, spools survive process/root restarts, including old
instance records replayed under the new credential for the same service. Current
health is separate from replayed lifecycle history. Latest health/summaries use
bounded replacement slots and do not occupy the diagnostic journal.

Durable-mode defaults: 1,000 events / 1 MiB producer memory, 256 MiB per-service spool, 24-hour
spool retry horizon, 2 GiB collector database, 24-hour successful trace retention
and 7-day failed trace retention. Storage caps can shorten these windows. Whole
traces are evicted with tombstones; failed traces are preferred over successful
ones. Persistence failures do not stop ordinary requests. After overflow, expired
spools or supervisor-observed interruption, affected histories are marked
incomplete/expired. Storage/capture counters remain available to operators.

Trace states describe **captured local boundaries**: `active`, `complete`,
`incomplete`, `expired`, `unknown`. Completeness checks terminal spans, per-span
sequence coverage, child links, expected local HTTP receivers and known capture
gaps. A hard crash can lose the uncommitted capture tail, including registrations
not yet journaled; queries explicitly identify that limitation. A root response
does not by itself close detached child work. No remote internals or unlimited
historical recovery are implied.

## Visualization read contract

GET `/api/telemetry/v1/activities` uses the same read authorization as trace queries.
Optional `nodeId`, comma-separated `stages` (at most 12), `target`, `errorsOnly=true`
and positive integer `cursor` filter retained events. Each request examines at most
512 journal rows in reverse arrival order and returns at most 50 matching original
records with cursors. Follow `next` even on an empty page; no complete time-window
search is implied. `basis` is `retained_journal_arrival_order`; `windowComplete` is
false. Late replay is historical evidence, never proof of live activity.

No additional maintained index or capture writes are introduced. Identical reads
share results for two seconds with a 32-entry cap; at most two uncached scans run
at once, otherwise 429. Refresh/scan controls drive reads; the UI does not poll
whole traces in the background. Disabled/unavailable routes and forbidden access
are labeled distinctly where the endpoint can establish the difference.

## Instrumentation coverage

| Area                           | Implemented observations                                                                                                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seven service entry points     | Inbound request phases and terminal status; UI production host and development Vite middleware with disposal.                                                                                                                                              |
| Explicit service fetch clients | Root auth/configuration, admin chat/config/users/transfers/mesh, AI engines/construction, asset data/registry/publication clients, data peer sync and tiles automation/jobs.                                                                               |
| Streaming transports           | Shared HTTP proxy; explicit Node HTTPS tile downloads and AI peer client; fetch headers and completion when the application consumes/cancels the body. Native fetch counts application-visible response bytes; Node streams use declared sizes or unknown. |
| Tile lifecycle                 | Lookup, memory hit, disk hit/miss/error, authoritative source read, remote fetch, cache publication and shared-fetch waiter links.                                                                                                                         |
| Mesh lifecycle                 | Production/job queue, server-observed browser lease, claim, result receipt, build/validation worker, publication, inventory commit, inbound accepted items, sharing preparation/acknowledgement and retries.                                               |
| Background execution           | Production jobs persist safe originating context; browser claim callbacks bind enqueueing context. Queued worker records return through the owning process spool, without worker credentials.                                                              |

Opaque external topology summaries are derived from local observations; local
diagnostic traces retain fetch/share boundaries and accepted/skipped/failed work.
Mesh bytes and HTTP body bytes are separate accounting domains. No duplicate
object count is implied by observing caller, receiver and storage stages.

Known observation limits: browser CPU execution and direct browser-to-EC2 requests
are outside the server emitter boundary. A lease is server-observed work, not proof
of browser CPU start. External child-process CPU/RSS is not parent process usage.
Unconsumed fetch bodies remain open; the emitter never drains/clones them to invent
a completion. Explicitly cloned responses are not independently traced. Source
templates can omit dynamic mounted-route context, intentionally. External peers
are configuration-indexed opaque IDs; keep peer configuration stable when comparing
historical labels. Storage quotas and collector outages can create explicit gaps.

## Tools and validation

`npm run telemetry:topology` writes `docs/topology.json` using the explicit
deployment ID and effective port/source/peer environment. The checked-in file is
an **example-local** inventory, not a live lab address map. Runtime topology is
computed from current configuration. Evidence references are a reviewed potential
call-site inventory; a resource-flow edge does not assert that every tile takes it.
Contracts are `telemetry-event.schema.json`, `telemetry-batch.schema.json` and
`telemetry-topology.schema.json` beside this document.

`scripts/simulate-telemetry.js <loopback-collector> [count]` requires an isolated
`simulation-*` deployment and scoped tiles-service credential. It produces finite,
deterministic warm/cold tile, build/store/share and failure scenarios. It never
creates credentials or targets a live deployment by default.

`npm run test:telemetry` runs context/stream/privacy, seven-identity process fixtures,
durable restart, outage/replay/dedup and WebSocket access/isolation checks. These
fixtures use the SDK npm interface and HTTP, without importing service internals.
Existing mesh, sharing, server configuration, proxy and AI streaming tests cover
compatibility with telemetry disabled. Full application startup still requires
the normal local database, tile source and Docker permissions.

`node scripts/benchmark_telemetry.js [rounds] [light|mesh]` saves an enabled/disabled/outage
comparison under `logs/telemetry/benchmark/`. It is exploratory, not proof of the
plan's production performance target. Inspect drop/send/storage counters as well
as latency, process CPU time/request (including its workers), and RSS changes.
Default: three rounds with rotated mode ordering and separate producer spools.
The `mesh` case runs the SDK terrain builder on an isolated generated 256x256 tile;
`light` uses a short fixed CPU loop. Both use synthetic read/commit delays and do
not substitute for live cache/sharing validation.
Representative lab-load, aged storage, sustained burst and filesystem-specific
acceptance must be measured before enabling telemetry in a busy installation.

## Implementation validation (2026-12-16)

- Full `npm run check`: 805 passed, 9 skipped across telemetry, coordination and
  main suites; zero dependency violations, syntax and migration validation passed.
- UI production build passed; no telemetry runtime or private trace-key references
  were found in browser assets. Actual Vite startup with telemetry enabled verified
  its SQLite worker in an isolated container fixture.
- Additional focused checks covered mesh production, sharing, configuration,
  proxies, tile-source retry/persistence, AI streaming and storage exhaustion.
  Current-source container recovery fixtures passed separately.
- Container synthetic run: disabled/enabled throughput 36.88/36.44 requests/sec,
  p95 17.79/18.43 ms, zero capture drops/storage failures. Collector-down p95
  18.14 ms with traces spooled. This single run is not representative lab acceptance.
- Local development container restarted; root readiness and all six children
  healthy, UI HTTP 200. Telemetry settings remain unchanged/off by default.

Exact modified/new files by repository are listed in
[telemetry-files.json](telemetry-files.json). No commits or deployment were made.

## Historical performance review (superseded)

The [durable spool follow-up](telemetry-spool-optimization.md) supersedes the rollout decisions in this section.

The latest [capture/validation/storage profile](telemetry-capture-profile.md)
prepared sanitized span metadata, reused strictly validated JSON in storage,
preserved worker capture timestamps and combined concurrent FULL commits.
Nineteen telemetry tests passed. The final representative gate still failed:
4.35% throughput loss, +58.99 ms p95 and +14.52% aggregate CPU. **Local telemetry
remains disabled.** Profiling is diagnostic; it does not replace the acceptance
workload or justify relaxing timestamps, complete events, privacy or durability.

Latest [batching validation](telemetry-load-validation.md#batching-follow-up-2026-12-17)
kept timestamps and all lifecycle records, grouped delivery/durable commits,
reclaimed acknowledgments with producer writes, and reused captured JSON.
Fifteen telemetry tests passed. The final five-round confirmation still failed:
3.66% throughput loss, +29.88 ms p95 and +13.23% aggregate CPU; collector-down
p95 also failed. **Telemetry remains disabled.** Its 1,085 batches shared 385
requests; batching alone has not established acceptable overall overhead.

Earlier [representative load validation](telemetry-load-validation.md)
used real EC2 tiles, disk/memory caching, Production workers, durable storage and
Mesh v1 synchronization (historical wire version 3). Before grouped batching, five rotated rounds
still failed acceptance: 7.92% throughput loss, +31.57 ms p95 and +22.07% aggregate
CPU. **Telemetry remains disabled on the local development installation.** The
synthetic results below do not override this rollout decision.

The follow-up review removed disabled-path promise/context wrapping, cached event
sizes, replaced repeated queue shifts with batch removal, added independent
storage-failure backoff, reduced idle polling, indexed batch/receipt lookups and
retention metadata, removed redundant child-registration records, and replaced
repeated JSON-based field comparisons with strict scalar validation. Required
lifecycle stages and shared-work links remain distinct and unsampled.

Three rotated container rounds produced these medians:

| Workload                                     | Disabled / enabled requests/sec | Disabled / enabled p95 | Disabled / enabled CPU ms/request |
| -------------------------------------------- | ------------------------------- | ---------------------- | --------------------------------- |
| Light synthetic request                      | 37.27 / 36.59                   | 17.26 / 18.13 ms       | 7.08 / 9.46                       |
| SDK 256x256 terrain build with synthetic I/O | 30.22 / 30.09                   | 25.20 / 24.66 ms       | 23.22 / 21.68                     |

Both workloads had zero capture drops/storage failures, including collector-down
runs. The mesh result shows no measurable p95 regression in this sample; lower
measured CPU is not evidence that telemetry reduces computation. The light case
still adds about 2.4 ms aggregate CPU/request, so latency/throughput alone are not
enough to claim universally negligible overhead. CPU includes collector/emitter
workers in the benchmark process. These are synthetic medians, not peak-load or
production acceptance. Collection remains opt-in/off until the representative
CPU, latency, throughput, memory and failure budgets are verified.

Validation for this review: 11 telemetry tests (including missing-parent recovery,
legacy journal retention, privacy, backoff and idle behavior), 51 tile/mesh tests,
zero dependency violations. Reports are under `logs/telemetry/performance-review-*`.
