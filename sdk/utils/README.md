# Shared SDK utilities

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
local Linux filesystems; other stores and the collector use DELETE/FULL. The
8 MiB WAL/SHM reserve stays within the cap. Four-batch/four-ack transactions and a
2 MiB checkpoint guard bound growth; pinned readers cause retry backoff. Expired
producer rows are pruned eight at a time. Startup incremental vacuum reclaims only
large, mostly free, empty acknowledged spools and preserves pending records.
Diagnostic PERSIST remains explicit. See root docs/telemetry-spool-optimization.md.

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
