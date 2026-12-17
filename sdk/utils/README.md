# Shared SDK utilities

`TelemetryTransport` delivers already serialized private loopback batch groups
over one reusable `node:http` connection. It admits one request, bounds ACK bodies
to 8 KiB, and applies a two-second wall deadline (including stalled bodies). Failed,
partial or malformed ACKs leave retry batches intact. Runtime still checks exact
batch IDs and requires `durable:true` for durable recording before reclamation.
The sender is created on first observed delivery and destroyed on runtime close;
capture, timestamp precision, context propagation and batching cadence are unchanged.

`TelemetryRecording` selects memory-only by default, or explicit durable recording.
`TelemetryMemoryQueue` holds at most 256 serialized batches / 4 MiB per producer,
reporting evicted event counts without filesystem or worker work. The collector
uses `TelemetryDiskWorker` with SQLite `:memory:`, memory temp storage and a 64 MiB
page cap; default recent retention is fixed at 60 seconds.
Both memory and durable paths retain original event timestamps, IDs, span
sequences and distinct lifecycle stages. Memory ACKs report `durable:false`;
durable producers require `true`. Expose mode/epoch/unknown history after restart;
never open or delete old recordings when memory mode is selected.
The persistence, WAL and FULL guarantees below describe **durable mode only**.

`TelemetryRuntime` separates the 100 ms capture persistence cadence from periodic
transport. Durably acknowledged rows use a bounded read-only `pending_many`
exclusion until cleanup can share a capture commit; idle cleanup is bounded and
failed reclamation pauses further draining at 16 acknowledgements. Retained rows
replay safely after restart. `TelemetryDiskWorker.stats` exposes process-lifetime
transaction/append/reclamation counts for diagnostics; FULL durability is unchanged.
`TelemetrySchedule` aligns the existing 100/250 ms deadlines across local
processes, avoiding independently staggered syncs without a coordinator, extra
capture work or longer windows. Callbacks and event timestamps retain actual
observation time. Timers remain unreferenced and cancellation is idempotent.

TelemetryDiskWorker.activities performs a bounded read-only journal rowid scan for UI drill-down; filtering and pagination never mutate events or add maintained indexes. Empty filtered pages can still return a continuation cursor. Original capture records are returned unchanged apart from query cursors.

`Cors.js` provides the common Express-compatible CORS middleware. Responses use
one serialized HTTP(S) origin with `Access-Control-Allow-Credentials: true` for
the configured UI or explicitly enabled `FRACTO_ALLOW_CORS_ALL`; other requests
use `*` without credentials. Malformed/multiple origins and opaque `null` are
never reflected with credential permission. Configured origin URLs normalize
host casing, default ports and the optional trailing slash. Methods, request
headers and exposed headers use validated explicit HTTP token lists; asset
consumers retain their PATCH/range profile and data retains its narrower list.
`public_cors_response()` clears inherited credential permission when public
health routes set wildcard access. This does not authorize API operations or
change mutation-origin checks. A consumer may supply an `additional_origins()`
callback for a bounded, feature-specific allowlist evaluated on each request.
The default is empty; declaring a lab alias alone does not affect other services.
See the Fetch standard's CORS protocol.

Consumers use these modules through exported `@fracto/sdk/utils/*.js` subpaths.
`TelemetryRuntime`, `TelemetryContext`, `TelemetryContract`, `TelemetryFetch`,
`TelemetryHttp`, `TelemetryNodeHttp` and `TelemetryDisk` provide opt-in Node-only
correlated lifecycle capture and bounded worker-owned durable storage. Imports
have no emitter side effects; services explicitly initialize/dispose the runtime.
`TelemetryDiskWorker` owns SQLite and fsync, while consumer services own configuration,
endpoint registration and domain hooks. See root `docs/server-telemetry.md`.
Disabled activity delegates without promise/context wrapping. The runtime caches
event sizing, batches queue removal, avoids repeated empty-spool reads and backs
off failed persistence. Worker retention uses an indexed trace catalog; its
one-time backfill preserves older journals without full-history scans per flush.
The SDK does not import a root/server implementation or own application data.

Telemetry identifiers use a bounded 4 KiB cryptographic entropy pool. Worker SQL
statements are cached with a 64-entry bound; ingestion returns accepted IDs rather
than copying complete events back to the collector. FULL synchronous durability,
privacy validation and unsampled lifecycle records are retained.

The producer persists every 100 ms independently of 250 ms grouped delivery;
bursts trigger earlier draining at 384 queued events. Up to four serialized
spool batches share an HTTP request and one collector transaction. Acknowledged
rows are reclaimed with the next append transaction; ambiguous replies replay
the original event/batch IDs. Capture timestamps and sequences never change.
Volatile-only summaries avoid journal writes. See the batch-group schema and
runtime limits in the root telemetry documentation.

Prepared span emitters retain private sanitized base metadata and filter each
stage's extra fields once. Strict collector validation uses an allowlist pass
and can return the same size-checked JSON for storage, avoiding a second complete
event clone/serialization. Ordinary `emit` timestamps its own observation;
`relay` is reserved for local worker records that already carry capture time.
Eligible producer storage uses bounded WAL/FULL on patched SQLite and recognized
local Linux filesystems; ineligible stores use DELETE/FULL. Eligible collectors
require completed trace/expiry indexes, a minimum 512 MiB cap and a 256 MiB journal
reservation inside that cap. Their FULL ingestion is bounded to 40 batches of
100 records / 4 KiB per record; retention/capacity reclaim 512 correlated records
per transaction, marking partial history with a tombstone. Collector automatic
checkpoints use 2048 frames with a 64 MiB emergency guard. Producer rules follow.
The
8 MiB WAL/SHM reserve stays within the cap. Four-batch/four-ack transactions and a
4 MiB emergency checkpoint guard bound growth; normal 512-frame checkpoints can
reuse their roughly 2 MiB WAL without forced truncation. Pinned readers cause retry backoff. Expired
producer rows are pruned eight at a time. Startup incremental vacuum reclaims only
large, mostly free, empty acknowledged spools and preserves pending records.
Diagnostic PERSIST remains explicit. See root docs/telemetry-spool-optimization.md.
Spool writes remain plain text. A read-only gzip compatibility path recovers
records from the rejected isolated compression experiment without changing IDs,
timestamps or introducing compression on the capture path.

`AuthRequestOrigin.js` checks mutating request origins against the configured UI.
`ServiceAuthorization.js` provides common internal-token headers/verification and
enabled-user authorization using the root's documented `/auth/session` endpoint.
It preserves the existing authorization policy and bounded session-lookup timeout;
moving it here does not expand any API's personal-data authorization.
The root's old utility modules are compatibility exports through the npm package.

Other utilities in this directory provide shared file/stream algorithms; callers
own their input paths, storage lifecycle and service-specific policies.

`SyncPeers.js` resolves configured synchronization peers and authenticates
pair tokens. Its optional replication selector accepts only keys already
present in that map. The selection supplies initial defaults for peers with
no saved local policy. Authentication reports all keys matching the supplied
token so the admin service can disambiguate shared lab credentials.

`SyncPeers.mesh_level_peers()` resolves the explicit `FRACTO_MESH_LEVEL_PEERS` selection from the existing trusted registry. Missing configuration retains the full-registry default; invalid, duplicate or unknown selections fail closed. It does not select members by health or change database/replication peers.

Telemetry profiling now requires an admitted connected viewer (maximum three per
installation); HTTP reads carry its viewer ID. `TelemetryDemand` and the collector
observation manager use private persistent control streams with fail-closed leases,
readiness and capture-window isolation. Idle producers skip capture, timers and
resource sampling. Memory history is fixed at 60 seconds; timestamps/stages remain
unsampled. The representative harness checks disabled, armed-idle, one-viewer,
three-viewer and ingestion-outage modes against the unchanged performance budget.
`test/telemetry_demand.test.js` covers real atomic admission, idle capture, window
boundaries and absolute lease expiry. See docs/server-telemetry.md and ADR-0019.

Memory retry queues expose an immutable `batchBodies` snapshot for transport.
Runtime flattens those cached batch strings into the final request once, without
constructing an intermediate `batchesJson` string. The existing string getter is
retained for older consumers/diagnostics; durable spools use their existing path.
Per-event JSON serialization, timestamp capture, bounds, ACK checks and FULL
recording semantics are unchanged. See the [group-encoding validation report](../../docs/telemetry-group-encoding-validation.md).
