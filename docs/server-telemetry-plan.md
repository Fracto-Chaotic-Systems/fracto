# Server telemetry emitter plan

Current performance decision: the [private-transport follow-up](telemetry-transport-validation.md)
still fails the unchanged throughput budget with three viewers. All seven normal
local services remain disabled; timestamps, complete stages and durability are preserved.

Current observation policy: [ADR-0019](decisions/0019-demand-driven-telemetry.md)
requires connected viewers (at most three) before capture starts. No viewer means
no event capture or resource sampling. One-minute memory reads preserve original
capture times; observation boundaries remain explicit.

Current recording policy: [ADR-0018](decisions/0018-memory-first-telemetry.md)
changes the default to memory-only, with optional durable recording. Preserve all
separate timestamped/correlated stages. Producers use bounded 4 MiB/256-batch
memory retry buffers; the collector retains a recent one-minute history in a
64 MiB in-memory database (fixed 60 seconds, capacity may shorten it).
Memory ACKs report `durable:false`; restart and eviction lose history explicitly.
Disk spooling/FULL ACKs and 24-hour/seven-day retention described below now apply
only to `FRACTO_TELEMETRY_RECORDING=durable`. Existing recordings are left intact
in memory mode. The performance budget is unchanged; see current validation.

Status: design baseline, implemented starting 2026-12-16. See
[runtime documentation](server-telemetry.md) for actual contracts, defaults,
coverage and observation limits; numeric design proposals below are not all
runtime configuration settings. Visualization remains out of scope.

## Scope

Collect bounded, best-effort telemetry from every Fracto service for a later
visualization of availability, process activity and inter-service traffic. This
phase includes the shared emitter, instrumentation, root collector, topology
contract, read-only stream and simulator. UI design and browser instrumentation
are separate work. Instrumenting the **UI server process and its proxies** is in
scope. Existing API response schemas and authorization must remain compatible.

Confirmed scope: one selected installation, for example lab server `.182`,
including its seven local service processes. Remote lab peers and the EC2 tile
source are opaque external endpoints. Collect the selected installation's side
of those interactions, summarized by endpoint/activity/direction; do not ingest
remote internals or require remote telemetry support. The administrator should
be able to distinguish tiles being fetched, cached, converted into meshes,
stored and shared, and see failures, stalls and backlogs in that flow. This
requires local domain activity instrumentation as well as HTTP/process metrics.
See [ADR-0014](decisions/0014-single-installation-telemetry.md).

Each activity emits separate, promptly delivered lifecycle records, not just a
completion record. Nested work carries causal context back to its originating
action. Error diagnosis requires retained, queryable traces of preceding and
subsequent stages, including successful child work before the failure. This is
required in this phase; see [ADR-0015](decisions/0015-correlated-telemetry-lifecycle.md).
Summaries serve the opaque topology view and never replace the local trace record.

## Refinements to the original proposal

- Seven nodes means seven logical services **per installation**, not seven
  machines. Multiple lab/production installations and process restarts require
  distinct identities.
- A process cannot report its own death. Missing telemetry means stale/unknown
  until supervisor or health-probe evidence establishes that it is down.
- Asynchronous code still consumes CPU, memory and sockets. Replace the absolute
  promise of zero latency impact with bounded work and measured overhead.
- An HTTP request is not necessarily an object transfer. Specify direction,
  streaming completion, bytes, retries and duplicate observations.
- Separate authenticated producer ingestion from read-only subscriber delivery.
  A visualization connection must not be able to submit events.

## Repository findings and ownership

The root supervises six independently versioned service repositories. Shared
functionality belongs in `@fracto/sdk`, consumed through package subpaths; do not
import root or another service's implementation. See
[project guidelines](../PROJECT_GUIDELINES.md) and
[ADR-0002](decisions/0002-separate-repositories-sdk-only-sharing.md).

| Service ID            | Default port | Instrumentation owner / attachment point                                        |
| --------------------- | -----------: | ------------------------------------------------------------------------------- |
| `fracto-root`         |         3001 | Root `index.js`: collector, lifecycle, root HTTP traffic                        |
| `fracto-data-server`  |         3002 | Service HTTP entry point and outbound clients                                   |
| `fracto-asset-server` |         3003 | HTTP entry point, clients and resource streams                                  |
| `fracto-tiles-server` |         3004 | HTTP entry point, clients and mesh peer transfers                               |
| `fracto-admin-server` |         3005 | HTTP entry point, discovery, clients and proxies                                |
| `fracto-ui`           |         3006 | Vite plugin in development; `scripts/serve_ui.js` in production; server proxies |
| `fracto-ai-server`    |         3007 | HTTP entry point, clients and long-running/streaming calls                      |

`sdk/utils/PlatformConstants.js` defines service names, ports and `ALL_SERVICES`.
Resolve effective configuration instead of hard-coding ports; development
normally uses 3101–3107. Root `handlers/health.js` exposes startup/readiness and
`index.js` tracks child lifecycle. Reuse that evidence without changing health
response schemas or adding database queries to telemetry sampling.

Useful seams include SDK service clients and `sdk/utils/HttpProxy.js`, but direct
service-owned fetch/HTTP calls need a coverage inventory too. SDK-only hooks will
miss them. Existing `sdk/utils/WindowedMetrics.js` provides aggregate log metrics;
preserve their behavior and avoid parsing log text as a telemetry protocol.

Root currently removes `FRACTO_INTERNAL_SERVICE_TOKEN` from the UI child. Give
the UI server its own scoped emitter credential. Never expose credentials through
Vite/browser configuration, bundles or URLs.

## Identity and topology

- `deploymentId`: configured stable installation ID, distinct across machines
  and environments; not solely an IP, port or editable display name.
- `nodeId`: stable `${deploymentId}/${serviceId}`.
- `instanceId`: UUID generated on process boot. A restart creates a new instance.
  Supervisor registration binds the active instance to its private credential;
  late events from an old instance cannot replace current health.

V1 collects all seven local services at their local root. Configured peer calls
reference opaque external endpoints, including remote Fracto installations;
there is no remote service inventory, health collection or collector federation.
Lost remote contact describes the local interaction outcome, not machine death.

Generate deterministic `topology.json` from effective configuration, the service
inventory and a reviewed call-site manifest. Do not scan arbitrary hosts or infer
every edge from imports. Record source-file/symbol evidence and repository
revisions. SDK is a library, not a node: SDK HTTP calls create edges; local SDK
calculations do not create network edges. Local activity stages are a separate
topology layer, described below. Separate `application`, `health`, `auth` and
`orchestration` edges. Dependencies mean services this source may call, not startup
ordering. External dependency references live on external edges, not in the
local-service dependency list.

Proposed shape (illustrative subset; generated local topology contains all seven
nodes and every verified edge):

```json
{
  "schemaVersion": 1,
  "deploymentId": "lab-a-dev",
  "topologyVersion": "configuration-and-manifest-content-hash",
  "nodes": [
    {
      "id": "lab-a-dev/fracto-root",
      "serviceId": "fracto-root",
      "name": "Root",
      "role": "orchestrator",
      "host": "127.0.0.1",
      "port": 3101,
      "dependencies": ["lab-a-dev/fracto-data-server"]
    },
    {
      "id": "lab-a-dev/fracto-data-server",
      "serviceId": "fracto-data-server",
      "name": "Data",
      "role": "data",
      "host": "127.0.0.1",
      "port": 3102,
      "dependencies": []
    }
  ],
  "edges": [
    {
      "id": "root-data-health",
      "source": "lab-a-dev/fracto-root",
      "target": "lab-a-dev/fracto-data-server",
      "kind": "health",
      "protocol": "http",
      "method": "GET",
      "route": "/healthz",
      "evidence": ["index.js:wait_for_health"]
    }
  ]
}
```

Implementation must ship JSON Schemas and validation for unique IDs, valid ports,
resolved references and supported versions. Publish configuration changes with a
new topology version. Extend the shape with `externalEndpoints` and
`activityStages`; these do not count toward the seven service nodes. External
endpoints have stable configured IDs, a safe display label, a kind such as
`mesh_peer` or `tile_source`, and `opaque: true`. For example, `.182` may have
`external/mesh-peer-lab-a` and `external/ec2-tile-source`. Edges can reference
these IDs but never invent remote service nodes or remote processing stages.
Use configuration-derived endpoint identity, not raw request URLs. Other external
database/storage/AI dependencies follow the same opaque model. Unknown destinations
use bounded `external/unknown` classification. Validate references across all
topology collections and publish no credentials or full private configuration.

## Local resource activity and external summaries

The topology must describe both service connections and the resource workflow.
Define a finite `activityStages` catalog with `id`, `ownerNodeId`, `resourceType`
and supported operations; stage edges use `kind: resource_flow` and do not imply
an HTTP call. Storage/cache stages represent logical resources, not additional
processes. Derive actual owners and transitions from reviewed call sites; the
following is the required activity vocabulary, not a claim that every operation
runs in the tiles service:

| Activity        | Required observations                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Tile lookup     | Memory/disk hit, miss, in-flight request reuse and local authoritative-source read                                                        |
| Tile fetch      | Fetch from configured EC2/remote source: queued/in-flight, completed, timeout/error and bytes received                                    |
| Tile cache      | Cache read/write, validation/decode failure, write failure, bypass and eviction where implemented                                         |
| Mesh production | Work queued/claimed/waiting, build begun/completed/failed, canceled/expired work and validation                                           |
| Mesh storage    | Existing mesh hit, publication begun, durable file/inventory commit completed, skipped/failed publication                                 |
| Mesh sharing    | Outbound/inbound mesh counts and bytes per opaque peer, preparation/validation, acknowledged success, partial success, retry/skip/failure |

Not every tile follows the same path: cache hits skip fetching; local-source mode
skips EC2 and may bypass persistent tile cache; an existing mesh skips building;
sharing can trigger source fetch/validation. Emit actual executed transitions,
including bypass/skip reasons, rather than simulate a fixed pipeline.

Use `activity` events with the common trace envelope plus `operationId`,
`stageId`, `operation`, `resourceType`,
`phase` (`queued | started | completed | failed | canceled | skipped`), fixed
`reason`, `itemCount`, nullable measured `bytes`, and terminal `durationMs`.
Operation IDs are ephemeral observation IDs, not tile codes, file names or user
identities. Trace/span links below are required at instrumented local boundaries;
never maintain an unbounded resource-ID lookup. Emit queued/started/terminal
records when the transition happens, even if work takes seconds or minutes.
Shared fetches/builds remain one actual operation, with explicit waiter links
rather than duplicated work. HTTP lifecycle events
and domain events may describe the same work; link them with trace/span IDs and
keep their totals separate so they are not added together as extra tiles/bytes.

Every 2 seconds emit fixed-cardinality `activity_summary` windows keyed by
stage/operation/resource type/outcome and, for external interactions, configured
endpoint/direction. Include completed/failed/skipped/retried item counts, measured
bytes and unknown-byte counts, duration count/sum/max, current queued/in-flight
counts, oldest queued/in-flight age and last-progress time. Report source
measurement freshness and explicit unavailable/null gauges when not measurable.
Distinguish idle, waiting for work, capacity-limited, blocked and active with
bounded reason codes. This lets a future view detect a growing queue or stopped
progress without assuming silence is success. No fabricated zero-depth queues
or expensive filesystem scans to reconstruct totals.

Stage gauges come from current owning-service state, not replay of lossy start/end
events; a missing completion must not leave a permanent active operation. All
local lifecycle events enter the durable trace path below. Keep latest summaries
in bounded replacement slots alongside health, include them in snapshots, and
update them independently of trace replay. Gaps/lost windows are reported; do not imply
complete history when capture or storage failed.

External interactions are summarized from local evidence only. For sharing,
distinguish bytes sent from peer-acknowledged accepted meshes; partial batches
report accepted/rejected/skipped counts separately. Incoming peer traffic must
produce local receive/store summaries even without a remote caller emitter.
For EC2 tile downloads, retain request caller/callee direction while explicitly
recording resource flow as **EC2 source to local tile/cache stage**. External
topology stream contains these window summaries and bounded current progress,
not remote internal events. The diagnostic trace retains the individual locally
observed fetch/share lifecycle and child stages, with opaque endpoint IDs. Apply
the same redaction rules to live detail delivery, trace queries and snapshots.

Instrument the local tile-loader/cache, production admission/completion,
validation, durable publication and sharing acknowledgement boundaries. Existing
remote-source configuration in `sdk/utils/TileRemote.js`, source-mode helpers in
`sdk/FractoTileSource.js`, and service terrain production/sharing code are review
seams. Storage success means the owning persistence path has completed, not just
that computation finished or a write was queued.

Browser mesh workers require a precise observation boundary: the local service
can report claims, waiting/lease state, uploads and accepted results. A claim
does not prove that browser computation began, and accepted upload does not
measure browser CPU build time. Label inferred worker stages as server-observed;
use authoritative existing progress callbacks where available. Direct browser
fetches to EC2 that bypass this installation cannot be measured by server emitters.
Inventory such paths and state the coverage gap explicitly; do not imply they
were observed. Adding browser telemetry or routing those requests through a
server would require a separate scope decision.

## Transport and collector contract

Use bounded HTTP producer batches in v1; UDP and persistent producer WebSockets
are unnecessary alternatives for now. Root's own emitter enters the same bounded
validation path in-process, without loopback traffic.

| Endpoint                                   | Proposed behavior                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /internal/telemetry/v1/batches`      | Producer-only versioned batches; validate before acceptance. Lifecycle batches receive a durable acknowledgement only after journal commit; summary batches are explicitly volatile. Return the batch ID and acknowledgement mode. |
| `POST /internal/telemetry/v1/batch-groups` | Same authorization; validate up to five batches / 320 KiB before one durable transaction. Return all batch IDs only after commit; retain per-batch replay receipts and original event timestamps.                                  |
| `GET /api/telemetry/v1/topology`           | Authorized read-only topology with versions.                                                                                                                                                                                       |
| `GET /api/telemetry/v1/snapshot`           | Authorized bounded latest health, activity/external summaries, active instances, availability evidence, counters and stream cursor.                                                                                                |
| `GET /api/telemetry/v1/traces/:traceId`    | Authorized paginated retained lifecycle/error records, root action, causal links, active/terminal state, completeness and retention metadata.                                                                                      |
| `GET /api/telemetry/v1/errors`             | Authorized bounded error index with trace IDs, fixed error codes/stages and time filters; no raw exception search.                                                                                                                 |
| `/ws/telemetry`                            | Authorized read-only WebSocket upgrade; initial topology/snapshot, then bounded frames every 100 ms when data exists; lifecycle detail is a separate authorized filtered subscription.                                             |

Use per-service, per-boot private emitter credentials registered by the supervisor;
bind each credential to its node/instance. Enforce producer authentication even
when ordinary lab APIs permit anonymous access. No remote ingestion in v1.
Subscriber access follows the existing administrator policy, including explicitly
configured lab exceptions; validate WebSocket Origin against an allowlist and use
TLS outside trusted local transport. Do not let read authorization grant writes.

Document `400` invalid batch, `401/403` missing/invalid or mis-scoped credential,
`413` oversized, `429` rate-limited and `503` overloaded. Reject unknown major
versions; allow documented additive optional fields. Bound strings, label sets,
nesting and numeric ranges before allocating collector state.

Initial configurable limits, with validated values and enforced hard ceilings:

- Producer persistence: 100 ms; transport: 250 ms or a 384-event burst.
  Align periodic deadlines across local producers to those wall-clock boundaries
  without rounding capture timestamps or extending either maximum timer interval.
  At most 100 events / 64 KiB per batch, 4 KiB per event; one in-flight group
  combines up to four durable batches and one summary batch within 320 KiB.
  Durable acknowledgment timeout: 2 seconds. Timestamp events at capture, never
  at flush. Periodic transport must not force extra persistence commits between
  the 100 ms persistence ticks. Explicit flush/close and capture-pressure flushes
  may persist earlier. Reclaim acknowledged spool rows with the next append
  transaction, using a bounded read-only transport exclusion until deletion.
  Idle cleanup reclaims four rows per two seconds; stop draining at 16 retained
  acknowledgements on cleanup failure. Collector FULL acknowledgements precede
  exclusion; process restart safely replays retained rows with their original IDs.
- Producer memory queue: 1,000 events / 1 MiB, separate latest-health slot.
  Lifecycle records drain to a bounded asynchronous disk spool; do not expire
  them after 5 seconds or silently replace them with summaries.
  Latest-summary replacement slots share a separate 256 KiB cap per producer,
  with at most 256 catalog-approved keys; report overflow instead of growing maps.
- Admission: 40 requests/second/producer; global ceiling 200 requests/second,
  with at most five bounded batches per group.
  Registered producer/state counts are bounded by the configured inventory.
- Collector detail ring: 10,000 events / 8 MiB / 60 seconds, whichever bound
  is reached first, used only for live delivery, not diagnostic retention.
  Health and summaries replace previous samples for registered
  keys, with the same per-producer summary cap and a global 2 MiB summary cap.
  Paginate snapshot data into bounded frames using the same handoff cursor.
- At most 10 subscribers, 64 KiB/frame and 256 KiB pending/client. Disconnect
  slow readers and require a new snapshot. Bound upgrade rates and idle/ping
  timeouts. Subscriber backpressure must never block ingestion.

Live delivery and summaries remain best effort. Lifecycle delivery uses a local
producer spool, at-least-once retry and idempotent durable ingestion. Persist a
batch ID and immutable event IDs before sending; retain until durable ack. Retry
ambiguous lifecycle batches with the same IDs, using jittered backoff from 250 ms
to 10 seconds and bounded `Retry-After`. Deduplicate durably before counting or
publishing events, including after collector restart. Dedup keys follow the spool
retry horizon, not the 60-second live ring. Keep old-boot spools replayable under
supervisor-authorized recovery credentials; never treat replay as active health.
Summary batches need no durable spool/retry. Health and summaries must remain
sendable while an old trace backlog drains, within overall rate/memory limits.

The root owns a platform telemetry journal and indexes under a configured local
telemetry directory, independent of application data-service availability. Journal
commit and acknowledged indexing must survive collector restart; recover/rebuild
indexes from committed records. Expose storage health/backlog/last durable ack.
Persist error, trace completeness and dedup metadata with their records. A
subscriber disconnect does not delete the diagnostic trace. Collector restart
changes the live stream epoch but preserves retained trace IDs/history.
Snapshot/live handoff uses an epoch/sequence cursor so clients detect gaps and
resynchronize. Retrieve older records through trace queries, not unlimited WS replay.

Eligible producer spools and collectors use bounded WAL/FULL on patched SQLite and recognized local Linux filesystems; unsupported, small or nearly full stores retain DELETE/FULL. Producers reserve 8 MiB inside their cap. Collectors require at least 512 MiB, completed trace/expiry indexes and a 256 MiB WAL/SHM reservation inside their configured cap. Ingest is bounded to 40 batches of 100 records, each at most 4 KiB. Collector maintenance removes at most 512 correlated records per transaction and tombstones partial history before deletion. Checkpoint guards, native crash/quota/backpressure tests and FULL acknowledgements preserve durability. Old index migration finishes in rollback mode before WAL is eligible on the next open. See [runtime details](server-telemetry.md), [earlier producer acceptance](telemetry-spool-optimization.md) and [current validation](telemetry-visualization-validation.md).

Proposed retention/resource budgets, to validate with measured workloads:

- Per-producer spool: 256 MiB and a 24-hour retry horizon; delete only acked or
  explicitly expired records. Disk I/O is asynchronous with bounded concurrency.
- Collector trace journal/indexes: 2 GiB total. Retain successful completed traces
  for 24 hours and failed/incomplete traces for 7 days, subject to this disk cap.
  Retain the **whole locally captured trace**, including pre-error successes and
  late descendants, not just the error event. Tag failed traces for preferential
  retention as soon as any child fails, even when a parent recovers by retrying.
- Bound active trace indexes to 10,000 traces / 100,000 spans; spill records to
  the journal, paginate queries, and report index-capacity failures explicitly.
  No maximum request duration is inferred from a short live-ring window.

Required lifecycle boundaries are not sampled. A failure cannot recover earlier
records that were never captured, so error-only sampling is insufficient. Optional
high-frequency progress can be coalesced with an explicit coalesced count; starts,
stage transitions, links, errors and terminal records must remain distinct.
Capacity eviction removes whole completed traces, successful first, with bounded
retained tombstones indicating expiry/eviction. Never return a truncated trace as
complete. Running traces that exceed storage/index/age budgets are marked incomplete
with an explicit reason; a time limit does not manufacture a completion event.

Non-blocking capture cannot guarantee losslessness during process termination,
disk failure or sustained overload. Reserve capacity for error/gap diagnostics,
record missing sequence ranges and capture/storage failures where possible, and
mark crash-affected/open spans `interrupted` or `unknown`, never successful. After
a hard crash the exact lost tail may be unknowable; say so in completeness metadata.
Every trace query returns `active | complete | incomplete | expired | unknown`,
known missing ranges, redactions/truncations, retention deadline and relevant
producer/collector discontinuities. `complete` requires accounted-for terminal
spans/links and acknowledged producer coverage, not merely a root response.
Once all producers/spools recover, retained durable records must be reconstructible
despite temporary collector outages. Do not promise unlimited recovery beyond
retention or known instrumentation boundaries.

## Event and transfer semantics

Every event has `schemaVersion`, `type`, UUID `id`, `nodeId`, `instanceId`,
per-instance monotonically increasing `sequence` and Unix-ms `timestamp`.
Collector adds `receivedAt` and stream epoch/sequence. Gaps are legal. Use monotonic
elapsed time for durations/freshness; clocks across hosts are not a total order.
Older sequence numbers cannot overwrite current health.

### Causal context and lifecycle records

Every request/activity lifecycle record also carries `traceId`, `actionId`,
`spanId`, nullable `parentSpanId`, `spanSequence`, `stageId`, `phase` and
`elapsedMs` since that local span began. A trace groups an originating action and
its descendants; a span represents one actual operation, and each transition is
a different event ID. The immutable root action descriptor contains an allowlisted
action name, initiating local node/entry route and start time, with no user/session
identity or arbitrary request object. Each event carries `actionId` so the origin
remains identifiable even before root records arrive. Missing parents stay explicit.
The originating action is the earliest instrumented local entry point (HTTP
ingress, scheduled job, CLI or worker dispatch). A browser click preceding ingress
is not observable without the separately scoped browser bridge.

Use [W3C Trace Context](https://www.w3.org/TR/trace-context/) trace/span ID formats
and `traceparent` propagation for trusted local service calls. A receiver creates
its own server span parented to the caller's client span; it does not reuse that
span ID. Validate context and trust independently of authentication. At untrusted
browser/external ingress create a new local root action unless a separately
authorized context bridge exists. Do not accept arbitrary baggage or let supplied
IDs grant trace-query access. Do not forward trace context to opaque peers/EC2
by default or rely on their participation.

Carry context through asynchronous execution using the SDK's explicit context
helpers and [Node async context](https://nodejs.org/api/async_context.html).
Explicitly serialize validated operational context at local HTTP, worker/job,
queue and lease boundaries; async context alone cannot cross processes or recover
a restarted job. Detached background jobs retain a causal link to their initiating
action but have their own lifecycle and can outlive the request response.

Persist explicit span-open and span-close metadata. A child's start record,
including its parent/action IDs, registers that child; do not emit redundant
parent-side registration records. Additional shared-work parents use explicit
link records. Check for missing parents when recovering a trace;
terminal records include the final `spanSequence`. Reconcile producer sequence
coverage against durable batch acknowledgements, including records arriving out
of order. A trace closes only when the root and all registered descendants have
terminal coverage and no pending registered work remains. Detached descendants
keep the trace active; interrupted spans make it incomplete. This metadata is
subject to the same durability/bounds as events, not an unbounded in-memory tree.

Each actual request attempt has its own client span; retries share `operationId`
and `actionId` but use distinct span IDs and increment `attempt`. Parallel child
tile loads/builds have distinct spans. Deduplicated shared work has one owning
span plus explicit `span_link` records from **every** waiter (including other
traces); do not assign the work exclusively to the first request. Preserve linked
records for the diagnosis retention window, or mark dangling/evicted links.

Emit records at the actual observed boundary, without waiting for completion:

| Observer             | Separate required records                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local caller         | `request_issued`, `response_headers_received`, `response_completed`, or a terminal `failed`/`canceled`                                                                         |
| Local receiver       | `request_received`, optional `request_body_completed`, `processing_started`, `processing_completed`, `response_started`, `response_completed`, or terminal `failed`/`canceled` |
| Nested resource work | `queued` where applicable, `started`, each catalog-defined stage transition, optional rate-bounded `progress`, and one terminal `completed`/`failed`/`canceled`/`skipped`      |

For example: action A -> client C `request_issued` -> server S `request_received`
-> S `processing_started` -> tile-load child T `started` -> remote-fetch child F
`request_issued` -> F `response_completed` -> cache-write child W `started` -> W
`completed` -> T `completed` -> S `processing_completed` -> S `response_started`
-> S `response_completed` -> C `response_completed`. Every arrow is causal
structure, not a claim that timestamps across processes are perfectly synchronized.
Each named transition is a distinct telemetry record, usually batched for transport.

Do not fabricate receiver records for an opaque external destination. A locally
received remote request creates local receiver records under a new local action.
Caller and receiver records are different observations, not duplicates: count
network attempts once from client spans and processing once from server spans.
Server `response_completed` means response bytes were handed to local transport;
it does not prove the client consumed them. Streaming processing/output may
overlap, so lifecycle order follows real boundaries rather than a rigid sequence.
Distinguish headers, processing completion and body/stream completion. Emit one
terminal record per observed span across finish/error/close races; propagated
errors on parents remain separate linked observations.

An `error` record includes trace/span/action context, failing stage, `errorId`,
fixed error code/category, retryability, attempt, measured timing/partial bytes,
`causeErrorId`/linked failing span when known, and bounded safe diagnostic fields.
Preserve error causes across service error translation without changing public
response bodies; use trusted operational context or journal links. Capture
sanitized message templates, source module/symbol and build revision, plus a
bounded sanitized stack/cause chain (proposed 8 frames / 4 causes within 4 KiB).
Redact tokens, paths, identifiers and request data **before** serialization/spooling;
mark omitted/truncated diagnostics. Complete context means the causal operational
record, not raw payloads/secrets/personal data. Trace IDs must never become stable
user identifiers or metric label dimensions.

Errors are queryable by trace/action/error ID, returning the origin, ancestors,
siblings, child work, retry attempts and subsequent recovery/termination records.
Preserve parent causes even if an error is handled and a response succeeds.
Emit live errors promptly; diagnostic readers can query an active trace repeatedly
as more records arrive. Required boundary delivery target is within 250 ms under
normal collector availability, independent of the operation's eventual duration.

Example HTTP completion record (other lifecycle records use the same IDs for
this span with different event IDs, phases and increasing `spanSequence`):

```json
{
  "schemaVersion": 1,
  "type": "request_lifecycle",
  "id": "a72f0998-460e-4bc4-822c-52dbd7a6c520",
  "nodeId": "lab-a-dev/fracto-asset-server",
  "instanceId": "5ef0eea3-03cf-424e-afb5-e76762190457",
  "sequence": 23,
  "timestamp": 1797465600000,
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "actionId": "6ff27325-9b50-4b2b-a92b-8ca2c7d0c003",
  "spanId": "00f067aa0ba902b7",
  "parentSpanId": "b9c7c989f97918e1",
  "spanSequence": 3,
  "stageId": "asset.data-request",
  "phase": "response_completed",
  "elapsedMs": 42,
  "source": "lab-a-dev/fracto-asset-server",
  "target": "lab-a-dev/fracto-data-server",
  "operationId": "39b13872-96a3-496a-8715-cec5b049295d",
  "attempt": 1,
  "kind": "application",
  "route": "/api/environment-catalog/:id",
  "method": "GET",
  "objectType": "environment_catalog",
  "requestBytes": 0,
  "responseBytes": null,
  "byteMeasurement": "unknown",
  "status": 200,
  "outcome": "success",
  "durationMs": 42
}
```

- Source is the caller, target the callee. Response bytes travel in the opposite
  direction; downloading does not reverse the call edge.
- Caller and receiver own their respective lifecycle records. Retries share
  `operationId` and increment `attempt`; proxy hops are separate edges and spans.
  Derive transfer totals once from caller attempts, receiver totals from server
  spans; inbound remote requests are locally traced even without a remote emitter.
- Use static route templates and allowlisted object types. Never emit query
  strings, object IDs, file paths, bodies, headers, cookies, credentials, user
  identities or raw exceptions. Outcomes are fixed codes: `success`, `http_error`,
  `timeout`, `network_error`, `aborted`. Status is null without a response.
- Duration ends at response-body completion or terminal failure, not receipt of
  headers. Emit exactly once across finish/error/close races. Long streams also
  maintain bounded in-flight counts and aggregate byte progress. Trace context
  propagation is required between instrumented local services while telemetry is
  enabled; malformed or missing context never fails the application request and
  instead creates a new root with an explicit context-discontinuity marker.
- Bytes mean HTTP body bytes at a documented observation point, excluding
  headers/TLS overhead. Label measurement `observed`, `declared`, `mixed` or
  `unknown`; unknown sizes are null, never zero. Preserve partial observed bytes
  on failure. Document compression effects. Do not clone, buffer or drain bodies
  solely for measurement, or add flowing listeners that change backpressure.
- Cache hits and the resource stages above are required local activity, never
  fabricated network transfers. Unrelated local SDK calculations remain optional.
  Browser-origin requests create local receiver traces and inbound aggregates;
  the UI server process does not represent all browsers.
- Exclude telemetry ingestion/snapshot/stream traffic to prevent recursion.
  Separate health/auth control calls from resource traffic. Avoid global
  monkey-patching of fetch/HTTP APIs.
- Keep fixed-cardinality count/error/duration/byte aggregates per 2-second window
  alongside unsampled required lifecycle records. Publish optional progress
  coalescing and capture-loss counts. Byte totals cover measured bodies
  and include unknown-size counts; they are not wire accounting.

## Health and availability

Sample every 2 seconds with startup jitter and one sampler per process:

- Process CPU percent = CPU-time delta / monotonic elapsed time; 100% means one
  busy core and values can exceed 100. This is not host CPU utilization. See
  [Node CPU semantics](https://nodejs.org/download/release/v24.12.0/docs/api/process.html#processcpuusagepreviousvalue).
- Process RSS, heap used and heap total in bytes, explicitly labeled. Host total
  memory is separate context, not the denominator of heap usage or a reliable
  container limit. Unsupported metrics/limits are null. See
  [Node memory accounting](https://nodejs.org/download/release/v24.12.0/docs/api/process.html#processmemoryusage).
- Event-loop delay p95/max in milliseconds for the sample window, reset each
  window; feature-detect runtime support. Worker counts are separate service-owned
  measurements, not substitutes for loop delay.
- Uptime, in-flight counts, bounded traffic aggregates and emitter counters.
  External inference/conversion child processes are not included in parent CPU/RSS;
  mark them unmeasured in v1.

Separate readiness from telemetry freshness. Service readiness is
`starting | healthy | degraded | stopping`, based on existing evidence and fixed
reason codes. Proposed collector freshness: `fresh` through 6 seconds, `stale`
through 15 seconds, then `unavailable`. Missing samples alone imply **unknown
service availability**, not `down`. Child exit or existing failed-probe evidence
can establish down; a normal stop is stopped. Include evidence source/time. New
instances start without inherited metrics. Lost root contact only establishes
collector unavailability to subscribers.

## Failure isolation and configuration

SDK helpers must be Node-only explicit subpath imports with no import-time timers
or sockets and no Node modules leaking into browser bundles. Services own explicit
initialization/disposal. Vite reloads must dispose timers/hooks. Register inbound
middleware before routes and cover reviewed SDK, fetch, HTTP, proxy and stream
seams without changing application behavior.

Crash recovery includes committed spool/journal records and explicit incomplete
spans. Group asynchronous journal commits to keep overhead bounded; do not await
fsync in an application handler. Define and measure the uncommitted capture-loss
window (proposed maximum 100 ms under normal load) and expose commit latency.

Provide `FRACTO_TELEMETRY_ENABLED` (off by default for rollout), private collector
URL/credentials, deployment identity and validated bounds. Root passes private
configuration to children; standalone services require explicit scoped credentials
or keep telemetry off. Invalid telemetry configuration disables telemetry with a
rate-limited diagnostic, without aborting startup or weakening authentication.

Application hooks do bounded synchronous metadata/enqueue work and never await
telemetry. Serialize/send in bounded background turns. Catch sync/async failures
locally. Sampling must not run expensive probes or inventories. Unref timers,
abort sends on disposal and cap shutdown flush at 250 ms without delaying exit.
Rate-limit diagnostics and count suppression/drops.

## Delivery and acceptance

1. Inventory every service entry point, outbound/client/proxy path and configured
   peer edge, tile/cache/build/storage stage and browser bypass path. Publish a
   coverage matrix with observation authority, exclusions/unknowns and repository
   revisions. Implement JSON Schemas, fixtures and deterministic topology validation.
2. Implement SDK primitives and root ingestion/snapshot; integrate root plus one
   service first and verify failure isolation. Include context propagation,
   producer spooling, durable deduplication, trace indexes and paginated recovery
   queries before claiming error-context recoverability.
3. Integrate remaining services, both UI server modes and streaming paths. Update
   owning READMEs and package/lockfiles; verify SDK consumers and boundaries.
4. Add read-only WebSocket delivery and `scripts/simulate-telemetry.js`. Simulator
   writes to **producer ingestion**, not the subscriber socket. Require an explicit
   target and isolated test deployment/credentials; default only to a local fixture.
   Provide seeded, finite, rate-limited scenarios for bursts, failures, partial
   streams, restarts, clock skew, sequence gaps, outages and slow clients. Include
   cold EC2 fetch/cache/build/store, warm cache/existing mesh, local-source bypass,
   inbound/outbound sharing, partial acknowledgement, failed cache/store writes,
   worker lease expiry and stalled queues. Include multi-second requests with
   nested parallel work, cross-trace shared work, handled failures and late children.
5. Compare enabled/disabled telemetry under identical isolated workloads. No
   deployment or visualization implementation is part of this plan.

Required checks:

- Validation/version compatibility, credential scoping, unauthorized reads/writes/
  upgrades, route redaction and bounded topology/label cardinality.
- Successful/error/timeout/abort/retry calls, proxy hops, byte measurement modes
  and exactly one completion for streamed responses.
- Required stages are separate live records before a slow request completes.
  An injected tile-fetch/cache/build/store error reconstructs its root action,
  caller/server phases, all prior child stages and propagated causes through
  retained trace queries. Cover concurrent requests without context leakage,
  async queues/jobs, retries, shared work/waiter links and child work outliving
  a response. Deduplicate batch replay without collapsing distinct lifecycle stages.
- Recover a pre-error trace after temporary collector outage and collector restart;
  test old-instance spool replay, commit-before-ack crash, producer crash/lost tail,
  disk-full, retention expiry and truncated diagnostics. Queries must distinguish
  complete, active and incomplete histories. No individual lifecycle boundary is
  sampled away; opaque external summaries do not erase the local diagnostic trace.
- A tile workflow fixture produces the executed fetch/cache/build/commit/share
  transitions, with stage counts reconciled against owning-service results.
  Cache hits/bypass/deduplicated work do not fabricate downloads/builds. Missing
  detail does not corrupt current gauges; failures and oldest-work age remain
  visible in summaries. Opaque peers/EC2 expose local summaries only, including
  inbound activity without remote telemetry, with no remote readiness claims.
- Collector outage/recovery, queue overflow, slow readers, stale batches, instance
  replacement, root restart, snapshot/live handoff, recursion prevention and Vite
  disposal. Missing telemetry must not fabricate healthy/down readiness.
- Correct identities and expected traffic edges for all seven services; compatible
  API responses and streamed content in development and production server modes.
- Proposed overhead target: no more than 2% throughput loss and p95 latency
  increase of `max(1 ms, 2% of baseline)` in repeated steady-load comparisons,
  including collector-down runs. Verify memory/queue ceilings and event-loop
  overhead under bursts. Record workload/hardware/repetitions/results and include
  CPU time per request plus memory growth across all telemetry worker threads.
  Treat these as rollout gates on the representative workload, including aged
  storage, cache-hit/miss, build/store/share, disk-full and collector-down cases.
  Optimize capture or coalesce optional progress when budgets fail; do not sample
  away required lifecycle boundaries or claim zero overhead. Request hooks must
  have bounded work independent of payload size and retained history. See
  [ADR-0016](decisions/0016-telemetry-performance-budget.md).

Deliver exact changed files by repository, coverage matrix, generated topology,
JSON Schemas, configuration/auth/units documentation, simulator usage, focused
test results and overhead measurements. Store benchmark logs under `logs/`.
Run relevant code checks when implementing and restart affected services to load
the emitter. Enabling collection requires the documented startup configuration.

## Decisions to confirm before implementation

Single-installation collection, opaque remote endpoints and local resource-flow
coverage, separate causal lifecycle records and recoverable error traces are
confirmed scope. Remaining implementation choices include stable
installation IDs, approved private topology exposure, representative performance
workloads and exact measurable worker-progress seams. Transport/bound defaults
remain proposals. Validate spool/journal budgets, retention periods and capture-loss
window against the required diagnostic window and workload before implementation.
Local cross-service tracing and bounded diagnostic retention are now in scope.
Cross-installation tracing/federation, long-term analytics, host/container/accelerator
monitoring, browser emitters and UI design remain later work.

## Demand-driven profiling refinement (2026-12-17)

ADR-0019 adds a hard three-viewer cap per installation and capture only while an
admitted viewing WebSocket exists. HTTP reads require that viewing slot. Hidden,
inactive and paused tabs disconnect. Private bounded control streams stop producer
capture, health sampling and scheduling while idle, with fail-closed 2.5-second
leases. A capture-window UUID isolates stale local/worker context; readiness is
explicit and pre-observation work has incomplete coverage. Default memory history
is exactly 60 seconds, filtered using original capture times. Required stages stay
unsampled. Keep the ADR-0016 budget and validate idle, one viewer, three viewers and
collector ingestion outage with the real tab active before enabling.
