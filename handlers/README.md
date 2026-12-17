# Main server handlers

Telemetry GET /api/telemetry/v1/activities provides authorized bounded reverse-journal event scans (512 examined / 50 returned), with original correlation/timestamps, explicit scan cursors and a shared two-second/32-entry cache. Only two uncached reads are admitted concurrently. It adds no capture-path index/write. Browser read routes use the existing credentialed CORS policy.

`telemetry.js` owns private producer ingestion, authorized topology/snapshot/error/
action/trace queries and collector lifecycle. `telemetry_stream.js` provides the
bounded read-only WebSocket transport. They use SDK validation/durable workers;
subscriber access follows existing administrator/explicit lab operator policy.
See `docs/server-telemetry.md` in the root repository.

Telemetry ingestion accepts legacy single batches and bounded batch groups with
the same loopback/scoped-producer authorization. Group validation precedes an
atomic FULL journal commit; only then are batch IDs acknowledged. Latest-only
health/summary groups skip durable storage. Requests/batches/commit counters
allow workload validation to measure the batching effect.
The collector coalesces validated producer requests for up to 100 ms, flushing at
eight requests and admitting at most 32 queued/in-flight requests. A single FULL
transaction returns per-request receipts only after commit; overlapping retries
cannot suppress publication of the first accepted records. Producers retain
their durable spools throughout this wait. Shutdown drains the bounded queue.

Public health/readiness responses use the SDK's public CORS profile: one `*`
origin and no credential permission, including after credentialed middleware.
Other main-service responses use the validated SDK `create_service_cors` policy.

Application routes belong to their service repositories. The root mounts only
platform/supervisor endpoints; asset catalog routes are owned by the asset service.

Health contract version 1 also includes an additive, non-personal `startup_id`
UUID, stable across this main process's health/readiness requests and replaced
when it restarts. The host benchmark observer uses it to avoid duplicate runs.

The files in this directory implement request handlers mounted by the root
Express server in `index.js`. The server starts the Fracto services, while
these handlers provide its HTTP endpoints and route-level authentication
checks.

## Files

- `auth.js` implements the main server's authentication endpoints and
  middleware. It starts the OpenID Connect authorization flow, validates the
  callback, provisions or loads the user through the data server, creates and
  renews server-side sessions, reports the current session, and handles
  logout. Its middleware distinguishes a valid session from a user enabled by
  the deployment's access policy. It also records non-secret login lifecycle
  events and enforces trusted request origins for mutations. For load
  measurement, it records aggregated duration and outcome counts for the
  internal user-record lookup without logging session or identity values.
- `health.js` builds the `/healthz` and `/readyz` response handler. It reports
  contract version, the configured `FRACTO_SERVER_NAME`, uptime, service
  states, and optional build information. Callers use `GET /healthz` for status
  and identity; `/readyz` returns HTTP 503 until every tracked service is
  healthy. Both read-only endpoints allow cross-origin browser reads without
  credentials so other Fracto main-server UIs can monitor this service.
- `logs.js` implements `/logs`. It validates the requested service selector,
  collects that service's log records (or all services), and formats them for
  the response. Unknown selectors return HTTP 400.
- `main.js` provides the `/status` placeholder response. The route is protected
  by enabled-user middleware when authentication is required.
- `status.js` provides the public root (`/`) welcome/status response.

Keep route registration and startup orchestration in the root `index.js`; keep
request-specific behavior in these handlers.

- `clients.js` provides `GET /clients`, an administrator-only, uncached snapshot
  of unexpired authenticated login sessions. It includes display name, role,
  browser user agent and creation/activity/expiry timestamps. Opaque session
  tokens, cookies, provider subjects and email addresses are excluded. The
  existing explicit lab read-only bypass also permits this GET when auth is
  disabled. An empty list in that mode is expected: anonymous tabs are not
  tracked. Sessions disappear on logout, expiration or process restart.

The centralized log handler also accepts the `ai` service selector.

`server_configuration.js` owns the root configuration inventory and validated overrides API. Explicit anonymous lab sync mode grants local-browser access without pairing; authenticated deployments require an enabled administrator. Verified mesh peers receive redacted read-only snapshots through the private service channel. See `deploy/SERVER_CONFIGURATION.md`.

Telemetry collector defaults to bounded memory-only history (`:memory:`, 64 MiB database pages, five minutes). `FRACTO_TELEMETRY_RECORDING=durable` opts into the existing FULL journal. Snapshot/trace responses disclose mode, epoch and retention; batch ACKs report actual durability. Memory restarts lose history; old disk journals are untouched. See `docs/server-telemetry.md`.

Telemetry profiling now requires an admitted connected viewer (maximum three per
installation); HTTP reads carry its viewer ID. `TelemetryDemand` and the collector
observation manager use private persistent control streams with fail-closed leases,
readiness and capture-window isolation. Idle producers skip capture, timers and
resource sampling. Memory history is fixed at 60 seconds; timestamps/stages remain
unsampled. The representative harness checks disabled, armed-idle, one-viewer,
three-viewer and ingestion-outage modes against the unchanged performance budget.
`test/telemetry_demand.test.js` covers real atomic admission, idle capture, window
boundaries and absolute lease expiry. See docs/server-telemetry.md and ADR-0019.
