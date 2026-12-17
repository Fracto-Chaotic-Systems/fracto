# Endpoint-based service test support

`TelemetryWalFixture.js --serve-fixture` is a private IPC executable for killing a producer after committed WAL writes but before checkpoint. `TelemetryAgedSpool.js` prepares an isolated acknowledged spool with reusable free pages for aged-load validation; cleanup compacts only fixture-owned stores after shutdown. Neither runs in normal service startup.

`TelemetryFixture.js` is an executable loopback-only test service using shared
telemetry/HTTP contracts. Root telemetry tests launch it under seven independent
identities; it is not a production service and does not import consumer internals.

`TelemetryLoadProfile.js` supports explicitly invoked benchmark executables only.
With `FRACTO_TELEMETRY_LOAD_PROFILE=true`, it records separate main-thread and
telemetry storage-worker CPU profiles and thread CPU usage where available.
Profiling is never initialized by normal service startup; profiled measurements
are diagnostic and excluded from performance acceptance. Adding
`FRACTO_TELEMETRY_LOAD_ALLOCATIONS=true` samples allocations (including collected
objects) into `allocation.heapprofile` alongside CPU profiles. This option has no
normal startup entry point and requires the explicit profiling flag. Allocation
stacks can contain business work beneath tracing wrappers; use direct frames and
specific copy sites rather than treating inclusive totals as tracer overhead.

`ConstructionBuilds.js` defines synthetic calibrated catalog descriptors and
representative component batches shared across owner tests: plain floor, wooded
path, crossing-path meadow, refinement and remembered-direction comparisons.
Facts are fixtures, never calibration for real assets. Callers supply UUIDs.
`ConstructionMetrics.js` expands seeded instances and independently scores full
footprint clearance, extents, counts and scale against explicit scene criteria.
Its correction proxy counts failed criteria, not human edits or learned quality.

`ServiceFixture.js` launches a service-owned test executable using an explicit
`--serve-fixture` flag and a random private token. Readiness returns one loopback
URL. All test operations then use bounded JSON HTTP requests; fixture processes
never expose arbitrary module loading or function execution. Synchronous requests
support existing state assertions while the target runs in its own process.
`InstrumentClientFixture.js` implements the instrument fixture's explicit state,
restart, lookup and ownership-check contract. `InstrumentFixtures.js` generates
synthetic library files and catalogs in owned temporary directories.

Fixture controls are not production endpoints. Each owner declares its operation
allowlist in a CLI-only fixture; normal service entrypoints do not import these
executables. Cleanup closes the fixture and its owned child processes. These tools
must never point at a production library, database or service token.

The control protocol uses `POST /__fixture/:operation`, `X-Fixture-Token` and
JSON limited to 8 MiB. Unknown operations return 404; bad tokens return 403;
operation errors return their bounded error code and status. Each owner defines
its explicit operation allowlist. Operations include instrument state/restart,
mesh state/lock conflicts, correction preview/approval/apply/rollback and auth
configuration. Chat and Newton fixtures expose their normal endpoint contracts.
Readiness is a single `@@fixture {"url":...}` stdout line containing a literal
loopback HTTP endpoint. Startup has a 60-second bound and fixture control requests
have a 120-second bound: composite operations must have enough time for their
bounded production peer exchanges. Both `request(operation, body, { timeout_ms })`
and `sync(operation, body, { timeout_ms })` honor explicit shorter deadlines.
Synchronous helper-process startup has its own startup allowance. Production
peer transport deadlines remain enforced by the owning service.

`launch_service_fixture(entry, ownerOptions, test, limits)` accepts
`startup_timeout_ms`, `request_timeout_ms`, `shutdown_timeout_ms` (default 5000),
and an optional `signal`; the test's cancellation signal is used by default.
Timeouts must be positive integer milliseconds, at most 300000. Startup errors
identify the executable and deadline, and request errors identify the operation
and deadline without including its body, URL or credential. Failed startup and
cancellation close the child before returning. Readiness listeners and parent
exit hooks are removed when their fixture closes.

`close()` is repeatable. The SDK's reserved POST `/__fixture/shutdown` requires
the same private fixture token and first stops the server gracefully. Owners
which launch other fixtures supply `serve_fixture(app, express, handlers,
{ close: async () => owner.close() })`, so nested owners finish before their
parent exits. A shutdown deadline escalates to the owned Unix process group or
Windows process tree; parent exit also stops owned children. These controls are
available only in explicitly invoked test fixtures.
