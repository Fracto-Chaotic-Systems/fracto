# fracto

Main server for the Fracto mediaplex.

The Servers **config** tab supports local environment validation, persistent
overrides and acknowledged live changes, with explicit restart requirements.
See [Server configuration](deploy/SERVER_CONFIGURATION.md) for automatic lab access, administrator access,
peer read-only inspection and host restart commands.

The local server's **telemetry** tab provides a React Flow entity/resource topology
and correlated event/error drill-down. Enabled telemetry defaults to bounded
one-minute memory history; `FRACTO_TELEMETRY_RECORDING=durable` opts into disk recording.
Capture requires a connected viewer, with at most three per server.
It is implemented for local review; emission is disabled pending performance
acceptance and broader rollout remains held. See the
[visualization validation report](docs/telemetry-visualization-validation.md).

The root owns orchestration and deployment infrastructure. It cannot import server
files; servers cannot import root or other server implementations. Common code
belongs in the SDK and all consumers, including the root, use `@fracto/sdk` through
its npm interface. Service interactions use endpoints with documented contracts.
See [PROJECT_GUIDELINES.md](PROJECT_GUIDELINES.md#architecture-and-compatibility)
for the mandatory dependency and ownership rules.

Instrument-library export between trusted servers is documented in the
[deployment and acceptance guide](deploy/INSTRUMENT_TRANSFER.md).

Controlled corrections for explicitly registered local environment/asset snapshots
are owned by the data service; see [its workflow](servers/fracto-data-server/corrections/README.md).
Compose persists this optional store in separate production/development correction
volumes. Startup provisions storage only; dataset registration, exact-plan approval,
application and rollback are explicit local maintenance operations. Existing live
MySQL records are not mapped into this snapshot protocol.

Project-wide engineering rules are in [PROJECT_GUIDELINES.md](PROJECT_GUIDELINES.md).
In particular, **never transmit personal information of any kind via an API**;
see [Personal information and APIs](PROJECT_GUIDELINES.md#personal-information-and-apis).
This is a required design rule, not a claim that every existing endpoint already
complies. Known authentication-related gaps are recorded in
[AUTHENTICATION.md](AUTHENTICATION.md#personal-information-policy-compliance-gap).

See [TAGGING.md](TAGGING.md) for the coordinated milestone-tagging convention
used by the root repository and the independent service repositories.

## Setup

The Google OIDC, allowlist, session, bootstrap, and local-development contracts
are documented in [AUTHENTICATION.md](AUTHENTICATION.md), including remaining
authentication work. Set `FRACTO_AUTH_REQUIRED=true` to enforce authentication;
`false` or an unset value enables bypass mode.

The services under `servers/` are independent repositories. Check out each service and install its locked dependencies before starting Fracto. Startup does not clone repositories, copy data, or install packages. Before opening any port, it fetches every repository and applies fast-forward-only upstream updates. Tracked or staged changes, detached heads, missing upstreams, and divergent branches abort startup. Untracked runtime files are preserved.

### Runtime service-port discovery

The admin service is the fixed bootstrap authority for service ports (`3005`
in production and `3105` in development). It exposes `GET /ports`, returning a
versioned map for all Fracto services. The supervisor opens the main server first, then starts admin,
discovers and validates that map, then passes the resolved values to the other
services. The browser UI performs the same discovery using the current browser
hostname, so remote clients do not fall back to `localhost`.

Port maps are installation-local runtime data and are not stored in Git. An
optional ignored `servers/fracto-admin-server/runtime/ports.json` file can
provide a `{ "ports": { ... } }` map; `FRACTO_PORTS_FILE` selects another
location and `FRACTO_*_PORT` environment variables override file values.
During migration, standalone maintenance scripts retain environment/default
fallbacks when the supervisor is not present.

### Main-server identity

Give each installation a distinct human-readable name by setting
`FRACTO_SERVER_NAME` in its ignored local `.env` file. Compose passes that value
to the main server, which returns it as `server_name` from `/healthz` and
`/readyz`. Choose a stable name that is unique among the Fracto main servers
this installation monitors; do not commit deployment-specific `.env` values.

These endpoints form health contract version 1. A caller requests
`<server-base-url>/healthz`; the callee returns `contract_version`,
`startup_id`, `server_name`, `status`, `uptime_seconds`, `services`, and `build_info`.
`/readyz` uses the same response and returns HTTP 503 while required services
are unhealthy. These read-only health endpoints allow cross-origin browser
reads without credentials so one Fracto UI can monitor other main servers.
The browser-local server address book stores URL strings only and does not
share them with another installation. A future address-list import should use
a separate, administrator-protected export contract with its own schema
version and a list of URLs only. Machine-to-machine import will require a
server-side export source; a user-mediated import can merge exported URLs into
local storage.

### Central log endpoint

The main server exposes the shared log stream through:

```text
GET /logs?service=<selector>
```

Supported selectors are `main`, `admin`, `data`, `asset`, `tiles`, `ui`, `ai`, and
`all`. The response contains `lines`, structured `records`, and
`logfile_name`, matching the existing log viewer contract. For example:

```powershell
Invoke-RestMethod http://localhost:3001/logs?service=tiles
```

The main server starts before the other services, so `/healthz` and `/logs`
can be used while dependencies are still starting. `/readyz` remains `503`
until every required service is healthy. The existing service-specific
`/logs` routes remain available for compatibility with older clients.

If the main server itself cannot start, inspect the persisted root log under
`logs/fracto-root-log-YYYY-MM-DD.txt` or the Docker output.

```powershell
npm ci
npm run start:check
npm start
```

`npm run start:check` verifies all six service checkouts, entry points, ports, start scripts, dependency directories, and the MySQL connection without launching processes. Database failures identify the configured endpoint and suggest the relevant Docker, firewall, credential, or initialization fix.

`npm run tiles:index` compiles the source JSON tile packets into a fingerprinted binary cache under `tiles/cache/indexed/`. Run it whenever the source manifest or packets change. `npm start` first updates the root and all six service repositories and runs startup validation. It opens the main server, starts admin to discover runtime ports, then starts the tile service, which validates and loads its compiled cache before opening its own HTTP port. A missing or stale cache aborts startup with instructions to rebuild it. Use `npm run update:repos` to run only the repository-update phase. After the tile service becomes healthy, the supervisor starts data, asset, UI, and AI sequentially, waiting for each health endpoint. Coverage preloading begins after those services are healthy. Tile-index progress is shown in the console. The default health timeout is 300 seconds and can be changed with `FRACTO_STARTUP_TIMEOUT_MS`. Service output is appended to dated files under `logs/`.

### Tile source modes

The default `remote-cache` mode is for ordinary installations whose tile server
does not have the authoritative tile dataset mounted locally. It fetches missing
tiles from the configured source, stores them in the persistent tile-file cache
(except in read-only development mode), and keeps decoded tiles in memory.

Use `local` mode only when the tile server runs on the system that stores the
authoritative tile files and can read that dataset directly. It requires a
permanent source directory paired to its compiled tile index by
`fracto-tile-release.json` and the index's dataset/index ID metadata. That ID
is logical and does not require versioned tile directories. Requests never
fall back to network access or write copies to the demand cache. Start this
service with `npm run start:tiles-local-source` when running the tile server
alone. The EC2 full-stack installation uses the local-source Compose overlay
and the root supervisor. The detailed source mount, permissions, update,
health-check, and recovery procedure is in the
[tile-server deployment guide](servers/fracto-tiles-server/DEPLOYMENT.md).

For the public EC2 deployment at
`https://fracto.mikehallstudio.com:3000`, the UI supports same-origin nginx
routes to each private service. See the [nginx example, OIDC settings, and
Linux first-run/update workflow](deploy/README.md).

For shared browser access from Windows development labs, see the
[lab-only Nginx proxy and authentication-bypass guide](deploy/WINDOWS_LAB.md).
That HTTP profile is separate from public deployments and keeps Fracto's
service ports loopback-only.

Stop the root process with Ctrl+C to forward shutdown to every child service.

## Docker

The production image runs the root supervisor and all six internal services in one
container. Downloaded tiles, generated index generations, assets, and logs use named
volumes and survive ordinary container replacement and `docker compose down`.
Development retains its existing catalog/WAV bind mount and mounts
`fracto-dev-instruments` at the instrument library's `grandb/samples` directory.
Production and development GrandB playback uses persistent instrument storage;
each missing MP3 is imported from S3 once on demand and reused across restarts. See the
[GrandB sample route](servers/fracto-asset-server/instruments/HTTP_API.md).
Instrument data uses `fracto-instruments` at `/var/lib/fracto/instruments`, separate
from asset-service code. First startup seeds only catalog-owned data available in
the image; missing audio can be supplied by the trusted-peer transfer API. Existing
catalogs and interrupted transfer journals prevent image bootstrap from replacing
the installed library. See the [instrument transfer setup and recovery contract](servers/fracto-admin-server/INSTRUMENT_TRANSFER.md).
Docker sets `FORCE_COLOR=1` so supervisor and service health messages retain Chalk
colors in Compose logs.
The container health check uses the supervisor readiness endpoint (`/readyz`),
which remains unhealthy until every internal service has passed its startup check.
`/healthz` is also available for liveness diagnostics and returns each service's
current state as JSON.
Child-service output is kept colored on the terminal, while the dated files under
`logs/` have ANSI control codes removed so they remain readable in editors and
safe to process with text-search tools. Each persisted line is a JSON record with
`timestamp`, `service`, `source`, `level`, and `message` fields, making the logs suitable for
automated filtering without sacrificing plain-file portability.
Maintenance commands use the same tee behavior: their Docker stdout/stderr still
appears normally in Compose, with one additional structured copy in the persistent
`logs` volume. Supervisor-managed service output is not tee-wrapped, so it is not
duplicated.
An opt-in Docker smoke test builds the production image, starts the stack, checks
`/readyz`, the tile diagnostics, and the UI, then runs ordinary `docker compose
down`. It refuses to run while production is already running and never uses
`--volumes`, so persistent tile and index volumes are preserved:

```powershell
npm run test:docker
```

Under Server Awareness → general, choose **scan logs** to review logs last
modified more than 30 days ago. Set `FRACTO_LOG_RETENTION_DAYS` to change the
interval. **Remove now** deletes only the displayed files that are still unchanged.
Review up to 500 files per scan. Scans expire after ten minutes. Startup never
purges logs. The scan covers dated service logs, .log and .tap files and known
diagnostic reports under logs/. Archives, links and unrelated files are skipped.
Remote cleanup requires a configured synchronization peer with lab synchronization
enabled on the destination. Otherwise open that server directly as an administrator.
The tile service also exposes `/cache_status`, reporting request counts, memory
hits, disk loads, downloads, read-only downloads, failures, coalesced requests,
evictions, in-flight work, and cache mode. It also retains the most recent 60
snapshots at a five-second cadence for the tile status dashboard. This is useful for confirming whether
tiles are being loaded from the persistent cache or fetched from the source.
The tile service's `/metrics` endpoint reports request totals, response status
counts, average/max latency, and process start time. Cache download bytes and
download duration are included in `/cache_status`. See
[servers/README.md](D:\mediaplex\fracto\servers\README.md) for the complete
field reference and interpretation guidance.
The turbo tile renderer is now the default and resolves the deepest indexed
tiles first, visiting coarser levels only for unresolved pixels; omitted blank
tiles continue to inherit from coarser levels. The established renderer remains
available as a stable legacy baseline by selecting `strategy=legacy`, or with
`FRACTO_RASTER_STRATEGY=legacy`. Run both independent suites against a running
tile service with:

```powershell
npm run tiles:benchmark
```

Run only the turbo suite independently with:

```powershell
npm run tiles:benchmark:turbo
```

To benchmark heat-map rasterization independently, run:

```powershell
npm run tiles:benchmark:heat-map
```

This samples the same free, inline, and nodal `free_bailiwicks` fixtures as the
canvas benchmark, using each record's stored focal point and scope. By default
it randomly selects 25 records from sorted indexes 500–1000 and tests 256,
512, and 1024 pixel maps, with one warm-up request and three timed requests
per fixture. Dated reports are written under
`servers/fracto-tiles-server/benchmarks/heat-map/`; they are runtime data and
are ignored by Git. Use `-- --help` for command-line overrides, or set the
`FRACTO_HEAT_MAP_*` environment variables.

With no environment variable, the command checks the production tiles port
(`3004`) and then the development tiles port (`3104`), using the first
reachable service. To select a service explicitly, set its URL first:

```powershell
$env:FRACTO_TILES_URL = 'http://127.0.0.1:3104'  # development
npm run tiles:benchmark
```

Each suite obtains `free_bailiwicks` from the data service, combines freeform,
inline, and nodal records, sorts them by descending magnitude, and randomly
samples 25 records without replacement from the inclusive index range 500–1000
by default. Every selected record contributes a fixed-focal-point zoom sequence
whose scope is multiplied by `1.618` until it exceeds `2.5`. Warm-up requests
are excluded from timing; each measured fixture is repeated three times by
default and reports minimum, median, and maximum latency. Set
`FRACTO_BENCHMARK_START_INDEX`, `FRACTO_BENCHMARK_END_INDEX`,
`FRACTO_BENCHMARK_SAMPLE_COUNT`, or `FRACTO_BENCHMARK_REPETITIONS` to adjust
the run. The suites validate their own response shape and repeatability, but
deliberately do not compare outputs, timings, or execution order with the other
strategy. Successful runs write complete JSON reports under the tiles-server
runtime directories `servers/fracto-tiles-server/benchmarks/legacy/` and
`servers/fracto-tiles-server/benchmarks/turbo/`. Reports include run metadata,
sampled source records, every zoom-step focal point and scope, warm-up timing,
measured samples, and per-fixture min/median/max summaries. These runtime
reports are ignored by Git. Compose bind-mounts this directory into both
production and development containers, so historical reports remain on the
host and are available to the UI without rebuilding the image.
The launch scripts generate a Git-ignored `build-info.json` manifest before each
image build. It contains the root and service revisions plus a recent commit
snapshot, allowing the Admin Commits page to work in production images where
`.git` directories are intentionally excluded. The root health response and
Admin Status page expose the recorded revisions for deployment consistency; no
upstream GitHub check is performed.
For a read-only report of persistent cache size, temporary files, free space, and
the active index generation, run `npm run tiles:status` (add `-- --json` for
machine-readable output). The command scans the cache only when explicitly run.
The Git-ignored `config/` directory is excluded from the image and mounted read-only
at `/app/config` for the application and index-refresh job.
The browser-visible production tile URL is supplied separately through the
non-secret `FRACTO_PROD_URL` build setting and defaults to
`https://fracto.mikehallstudio.com`.

The data server's MySQL credentials remain in the local, Git-ignored
`config/mysql.json`. Because `localhost` inside a container refers to the container
itself, Compose defaults the database host to `host.docker.internal` so it can reach
a MySQL server running on the Docker host. Set `FRACTO_MYSQL_HOST` (and optionally
`FRACTO_MYSQL_PORT`) in the environment before launching if MySQL runs elsewhere.
The MySQL server must accept connections from Docker and the host firewall must
allow the configured port.
By default, startup requires MySQL. To allow the rest of the stack to start while
the data service is temporarily unavailable, set `FRACTO_ALLOW_DEGRADED_DB=true`.
The data service is then reported as `degraded`, the supervisor remains not ready
(`/readyz` returns 503), and database-dependent requests continue to report their
own failures until MySQL is restored. The supervisor automatically changes the
service back to `healthy` when its database probe succeeds.

Verify the host and port injected into the production container with:

```powershell
.\scripts\verify-mysql.bat
```

### First-ever Docker run

Both production and development require a completed tile index in the shared
`fracto-tile-index` volume. Before launching either service for the first time,
select the [verified release](deploy/RELEASE.md) and create the initial index generation.

```powershell
node scripts/production_release.js import
docker compose run --rm database-init
docker compose run --rm index-refresh
```

The database step creates the configured database and loads every SQL dump from the
local `backup/` directory only when the database has no tables. Existing databases
are baselined and receive only pending numbered migrations from
`database/migrations/`; tables are never dropped or replaced by this command.
See [database/migrations/README.md](D:\mediaplex\fracto\database\migrations\README.md)
for the complete workflow and examples for adding tables, columns, and indexes.
The Windows equivalent is:

```powershell
.\scripts\initialize-database.bat
```

To apply pending migrations manually, run:

```powershell
.\scripts\reset-database.bat
```

If `002_refresh-free-bailiwicks.sql` is visible in the container but the
initializer reports that the database is up to date, an older initializer may
already have recorded that directive as a no-op. Replay that migration with:

```powershell
.\scripts\redo-migration.bat 002
```

The command asks for confirmation and re-runs only migration 002. It never
deletes rows from `free_bailiwicks`. The migration upserts rows from
`backup/free_bailiwicks.sql`; rows absent from the dump are retained.

To deliberately replay any applied migration by its numeric prefix, use the
confirmed wrapper below. The migration must be idempotent:

```powershell
.\scripts\redo-migration.bat 002
```

The index refresh downloads the current manifest and coverage classifications from
`fracto.mikehallstudio.com` and can take about an hour. It publishes the indexed
geometry together with the `blank`, `interior`, and `needs_update` classification
artifacts as one generation. Wait for it to finish
successfully before launching production or development. Otherwise startup stops
with `No completed tile index generation is installed.` This setup is required only
when the index volume is new or has been deliberately deleted.

### Push checks and production images

Run `npm run hooks:install` once in each development workspace. See the [release procedure](deploy/RELEASE.md) for the seven-repository push gate and single Docker build.

### Cold boot after a computer restart

Set the two [verified release variables](deploy/RELEASE.md) before production cold boot, first-run or a production launcher. After a normally operating Docker host is restarted, run

```powershell
.\scripts\cold_boot.bat
```

Use `.\scripts\cold_boot.bat dev` to run the same workflow but launch the
development Compose target on ports 3101–3107 instead of production.

Repository refresh and build-info generation use Node built-ins and the
root's `package.json` deployment inventory; they do not require host-side
`node_modules` or an installed SDK. Docker installs dependencies before loading
application code. Native service startup still requires the normal `npm ci`.

If host-side `npm run db:migrate` reports a missing `@fracto/sdk`, run `npm ci`
from the root checkout and retry. Updating all repositories alone does not update
host `node_modules`. For a Docker installation, run the migration in the built
image instead:

```powershell
docker compose run --rm database-init
```

This applies pending migrations to the configured database; it is not required
merely to repair a missing host dependency. A Docker service's SIGTERM may be a
supervisor shutdown after an earlier failure. Inspect the preceding error with
`docker compose logs --tail=150 fracto`, or
`docker compose -f compose.yaml -f compose.dev.yaml logs --tail=150 fracto-dev`.
Service errors are printed to the terminal and retained in the service's log file.

After Docker starts, cold boot checks for stale WSL localhost relays on the
selected Fracto HTTP ports. It clears only verified WSL relays serving Fracto
loopback ports when Docker responds over IPv4 and IPv6 repeatedly stalls.
Healthy relays and unrelated listeners are left untouched. The check may wait
for services to start (up to five minutes when a relay needs inspection), then
verifies localhost recovery before reporting completion. It does not restart Docker,
shut down WSL or change Windows networking settings. See
[the relay recovery helper](scripts/README.md#windows-localhost-relay-recovery).

This first runs `git pull --ff-only` for the root checkout and reloads the updated
batch file, then runs the coordinated root/service repository updater. Root pull
failures stop the workflow before loading the updater or starting a build.
It then verifies and imports the shared production image,
optionally refreshes the cloud-backed tile index, and finally runs `docker compose
up -d fracto`. The script asks `Refresh the compiled tile index now? [y/N]`; Enter
or any answer other than `Y` skips the refresh. Before starting the application,
it stops the selected stack and runs the verified Docker database-init maintenance
service to detect and apply pending migrations. Applied checksums are verified;
an up-to-date database is unchanged. Migration failure prevents startup. Empty
databases use the existing bootstrap path; named volumes are preserved. The index refresh can take
about an hour; an existing published generation remains available until the
replacement completes.
The repository refresh permits the known local IntelliJ metadata change in
`.idea/fracto.iml`; any other tracked or staged change still stops the workflow.
After `docker compose up -d fracto`, the script follows the Docker log stream.
Press Ctrl+C to stop viewing logs; production continues running.

After cloning the root repository, checking out the six service repositories, and
adding the local secret files under `config/`, the complete Windows first-run setup
can be performed with:

```powershell
.\scripts\first-run.bat
```

This imports the verified production image, bootstraps an empty MySQL database (or applies
pending migrations), refreshes the tile index, and starts production. It is safe to
rerun after a failed step; existing tables are preserved. Once this finishes,
development can be started with the development launcher below.

#### Rerunning after an error

The first-run script can be rerun after correcting an error. An image verification failure,
MySQL connection failure, migration failure, index-refresh failure, or startup
failure can be retried directly. An interrupted index refresh is safe to retry because
incomplete generations are never published. The workflow does not delete the tile
cache or index volumes.

If this installation already has a non-Docker `tiles/` demand cache, migrate it
after building the image and before launching either service. The migration stops
production and development, uses the completed tile index to locate legacy tiles,
and first promotes whole top-level directories when an atomic rename is possible,
then safely merges remaining files:

```powershell
.\scripts\migrate-tile-cache.bat
```

On a POSIX shell:

```sh
sh scripts/migrate-tile-cache.sh
```

Migration is optional when there is no existing cache. It merges with tiles already
in the Docker volume and consumes the legacy numeric tile files; make a backup first
if the original cache must be retained. A cache containing millions of files can
take a long time to move; allow the command to finish before starting production or
development. If the source and Docker volume use different filesystems, Docker may
temporarily copy one file at a time before removing the source file.
Progress is reported after every 100 indexed tiles, with an approximate rate
reported once per minute. Set `FRACTO_MIGRATION_CONCURRENCY` to tune the bounded
number of concurrent file operations (the default is 8). The index-driven pass
avoids scanning or sorting the legacy directory. If the completed index is
unavailable, the POSIX `migrate_tile_cache.sh` scanner remains available as a
fallback.
The migration is restartable: stopping it between files leaves the source intact;
the next run retries any incomplete file and removes completed duplicates.

After the refresh completes, choose either production or development below. Do not
use `docker compose down --volumes` during normal operation; that option deletes the
shared tile cache and index.

### Docker production

Launch scripts do not contact Bluesky, so startup remains independent of the
social API. The existing local post archive and media ledger continue to be
served immediately. The admin social endpoint refreshes stale snapshots on
demand and preserves the last valid snapshot if Bluesky is unavailable. To
refresh the documents manually, run:

```powershell
npm run social:sync
```

The Admin Social page also has a refresh action. It requests
`/social?refresh=true` and forces a new Bluesky snapshot without rebuilding or
restarting the application.

The `/social` response includes a `social_sync` object with `complete`,
`stale`, `age_ms`, `updated_at`, `refresh_ttl_ms`, `refreshed`, and `error`
fields. A refresh error does not discard the last readable snapshot.

The automatic refresh interval is controlled by
`FRACTO_SOCIAL_SYNC_TTL_MS` in the root `.env`, in milliseconds. It defaults to
24 hours (`86400000`).

After the initial index exists, [select the release](deploy/RELEASE.md) and launch production from any
working directory with:

```sh
sh scripts/launch-production.sh
```

From PowerShell or Command Prompt on Windows:

```powershell
.\scripts\launch-production.bat
```

Later index refreshes can run while the application serves requests:

```sh
docker compose run --rm index-refresh
docker compose restart fracto
```

The running tile server keeps its existing in-memory index until restarted. Index
refreshes are built as isolated generations and are published only after the source
packets and binary cache both complete. The current and previous completed
generations are retained.

For a tile server running beside its authoritative tile files, configure the
permanent local tile directory and a stable dataset/index ID, then start only that service with
`npm run start:tiles-local-source`. Run
`npm run start:tiles-local-source -- --check` first to validate the source
directory, matching compiled index, and a representative indexed tile. See the
[tile service guide](servers/fracto-tiles-server/README.md#start-the-local-source-service)
for configuration and generation-update instructions.

### Download the latest tiles

To add missing records to the MySQL `tiles` table from the configured indexed CSV,
run `npm run tiles:sync-db` from this repository root. It runs the sync inside
the running production Docker container; use `npm run tiles:sync-db:dev` for
the development container. The importer connects directly to MySQL using bounded
`LOAD DATA LOCAL INFILE` batches, falling back to multi-row inserts when MySQL
disables `local_infile`. Existing short
codes are skipped. Add `-- --seed` to load a separate `tiles_seed` table with
only `PRIMARY KEY(short_code)`, leaving the live table intact. Seed mode saves
transactional byte checkpoints, so rerunning the same command resumes directly;
remote CSVs are first cached on the persistent tile volume. See the
[bulk seeding guide](servers/fracto-tiles-server/README.md#bulk-database-seeding)
for prerequisites, benchmarking and validation.

The `tiles:backup` action compares the current compiled tile index with the local
tile files and downloads any indexed tiles that are not already present from
`https://fracto.mikehallstudio.com`. It is safe to run while production is serving
requests; downloads are written atomically so the server never reads a partial tile.
Run this one maintenance operation on the host, from the root repository, so it
can access the tile files directly:

```sh
npm run tiles:backup
```

On Windows, the standalone wrapper is also available:

```powershell
.\scripts\backup-tiles.bat
```

The maintenance form runs in the foreground and may take a long time. Import a
release containing the backup script before using it.

```powershell
node scripts/production_release.js import
```

Run this action only against production. Development mounts the shared tile cache
read-only and cannot persist downloaded tiles.

The `fracto-tile-data` volume is a demand-filled installation cache. A tile is read
locally when present; otherwise it is downloaded, validated, and atomically stored.
New downloads stop before the filesystem falls below 1 GiB free; override that floor
with `FRACTO_TILE_MIN_FREE_BYTES`. The cloud service remains the source of truth, so
the demand cache and generated index can be reconstructed instead of backed up.
Do not use `docker compose down --volumes` unless all persistent application data is
intended to be removed.

### Scheduled technical-debt review

Search for dated `TODO(YYYY-MM-DD)` markers during regular maintenance reviews.
The remote coverage-classification fallback in `sdk/FractoCoverageUtils.js` is
scheduled for review on 2026-10-04. Remove it only after refreshed generations
with local classification artifacts have been deployed and verified on the
active installations.

### Docker development

The development override adds a separate `fracto-dev` service, bind-mounts the
working source tree, runs backend processes with Node watch mode, and runs the UI
through Vite with hot-module replacement. Production uses ports
3001-3007 while development uses ports 3101-3107.

Development shares the production tile cache and compiled index read-only. Cached
tiles are reused, but only production can add tiles to the installation cache. When
development requests an uncached tile, it downloads and validates that tile for the
current process without storing it. Development assets and logs use their own named
volumes. Complete the first-ever index procedure above before starting development;
development cannot initialize the read-only index volume itself.

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --build fracto-dev
```

The equivalent development launcher, which can also be called from any working
directory, is:

```sh
sh scripts/launch-development.sh
```

From PowerShell or Command Prompt on Windows:

```powershell
.\scripts\launch-development.bat
```

The production/development launchers enforce mutual exclusion: before starting one mode, they
detect whether the other Docker mode is running and ask for confirmation before
gracefully stopping it. Answer `N` to leave the running mode untouched.
To shut down either mode, or both, use `scripts\shutdown.bat prod`,
`scripts\shutdown.bat dev`, or `scripts\shutdown.bat` with no parameter. It
detects which requested containers are running, asks for confirmation, and stops
them gracefully without removing volumes.

### Clean build dependencies

To recover local disk space or resolve a corrupted dependency/build cache, use:

```powershell
.\scripts\clean-build.bat
```

After an explicit confirmation, this removes `node_modules` from the root and all
six service repositories and clears Docker’s builder cache. It preserves images,
containers, named volumes, tile data, and tile indexes. Rebuild the desired image
afterward; the development launcher will recreate its container dependency volumes
when run with `--renew-anon-volumes`.

Source changes under the root application, SDK, handlers, internal servers, or UI are
visible inside the container immediately. Vite updates the browser; Node restarts
affected backend processes. Open the development UI at `http://localhost:3106`.
Stop development with Ctrl+C, then remove only its container without interrupting
production or deleting data:

```sh
docker compose -f compose.yaml -f compose.dev.yaml rm -f -s fracto-dev
```

Service source mounts are read-only and use container-owned anonymous `node_modules`
volumes so host dependencies never replace Linux dependencies. After changing a
package manifest or lockfile, rebuild and renew those dependency volumes:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --build --renew-anon-volumes fracto-dev
```

## Validation

```powershell
npm ci
npm ci --prefix servers/fracto-ui --include=dev
npm run check
```

Install the UI's development dependencies on the machine running the checks.
The JSX tests require React and esbuild; a production-only UI installation omits
the compiler. Root dependency installation does not install packages in the
independent service repositories. `npm run check` first asks each service with a
declared test-dependency check to verify its prerequisites. The UI check reports
missing packages and verifies that esbuild's native compiler runs on the current
OS and architecture before starting the test suite. Reinstall dependencies on
the target OS when moving between Windows and Docker/Linux.

The full suite first runs `npm run test:mesh-coordination` with one test file at
a time, then runs the remaining tests with four workers. This keeps nested mesh
fixtures and their real peer deadlines separate from parallel numerical tests.
Both phases are required; a failure stops the check. Mesh policy fixtures use
the production inventory journal's WAL mode and FULL commit durability, including
after reopen. Fixture startup, request and cleanup bounds are documented in
[`sdk/testing/README.md`](sdk/testing/README.md).

### Survey dimension capacity

The data service accepts independent square `grid_size` and `canvas_size`
requests. `FRACTO_SURVEY_MAX_GRID_SIZE` (default 1024) and
`FRACTO_SURVEY_MAX_CANVAS_SIZE` (default 16384) set installation capacity and
are forwarded by both Compose application targets. See the
[data-service contract](servers/fracto-data-server/README.md#independent-survey-grid-and-canvas-dimensions)
for request options and compatibility behavior.

## Mesh storage

Prebuilt terrain meshes live in `meshes/` on the active numerical tile volume,
mirroring its shortcode file layout. Run `npm run meshes:init` to initialize
and probe storage; the tiles service also verifies it before listening.
Local-source deployments require a prepared writable `meshes/` subtree beneath
the otherwise read-only source mount. See [the mesh storage guide](sdk/terrain/README.md)
for initialization, mounts, binary contents, and retrieval APIs.

### Incremental editorial data requests

The data service accepts private POST /data/request operations for registered
tables, initially single-world reads and updates to world_name/notes. Ordinary
data edits no longer need migrations; schema changes still do. See
[the request contract and curl guide](servers/fracto-data-server/handlers/data_requests/README.md).
Both Compose targets forward optional FRACTO_INTERNAL_SERVICE_TOKEN credentials.
With auth disabled and no token, only direct loopback CLI calls inside the service
are accepted.

## AI inference startup policy

Set `FRACTO_AI_INFERENCE_POLICY` in the root `.env` and run the normal cold boot.
The host environment takes precedence. With no override, login-free labs
(`FRACTO_AUTH_MODE=none`, `FRACTO_ADMIN_SYNC_LAB_BYPASS=true`, and
`FRACTO_AUTH_REQUIRED` unset or false) select `optional`. Other installations
select `required`.

- `required` keeps Windows managed engine preparation, generation probes and
  retained-result verification as upgrade requirements.
- `optional` attempts Windows engine startup without waiting for a model.
  Managed upgrades skip generation and retained-result probes. Unavailable
  engines produce a warning and can recover while the server runs.
- `disabled` also skips engine startup, local inference and status polling.
  It leaves an independently running Ollama process alone.

All modes retain the AI HTTP service, six-service readiness, schema, coverage,
storage backups and rollback. The managed launcher uses an invocation-specific
copy of the recognized Windows controller. Unknown probe layouts fail preflight.
Use an upgrade to change container settings. Starting an existing container
does not change its environment. Ordinary Compose has no managed generation gate.
Server Awareness → general displays the policy and engine/model availability
from the main health response, refreshed every 30 seconds without generating text.

## AI service foundation

Standard Windows Fracto launchers now start automatic host inventory and
post-readiness baseline collection, with no separate benchmark command.
Native Windows supervisor startup does the same. The hidden host observer
continues across container restarts; failures never block Fracto readiness.
See `servers/fracto-ai-server/BENCHMARKS.md` for retained local reports and scope.
When inference is enabled, they also provision and start the pinned native Ollama engine asynchronously,
bound to Windows loopback with cloud features disabled. See
`servers/fracto-ai-server/OLLAMA.md`; no model is loaded by startup.

The sixth child service is `servers/fracto-ai-server/`, an independent repository
using ports 3007 (production) and 3107 (development). It provides process health,
engine status and a machine-authorized bounded local inference queue. See its
`inference/README.md` for the aggregate-only API, SQLite persistence, automatic
credentials, resource floors, retention and backup. Compose uses separate AI
production/development volumes; rebuild for node-owned mount points. Native AI
listening and published container AI ports use host loopback; nginx examples
block local inference and peer routes. A separate mutual-TLS peer listener now
uses 3447 production / 3547 development, also published on loopback by default.
Identity creation, trust reload and bounded probes are automatic; enrollment
requires an approved certificate/fingerprint and endpoint. See the AI service's
`peers/README.md` for scopes, lab interface configuration and rotation/revocation.
Scoped artifact sharing now runs automatically after explicit exchange grants.
See the AI service exchange/README.md for allowed records, resumable manifests,
metadata, retention/resnapshot and authenticated local inspection. Imports remain
untrusted evidence. Explicit whole-request delegation is now implemented with
selected-peer/digest constraints, a one-hop limit and durable unknown-outcome
reconciliation; see the AI service delegation/README.md. It requires a separate
directional inference grant and never retries generation or chooses a fallback
peer automatically. Readiness requires no model or
working inference store. Its root README and
ROADMAP.md document monitoring, durable jobs, verified synchronization, bounded
AI actions, and eventual game direction. Check out and install this repository
before rebuilding; update root, Admin and UI together. The prestart updater
requires committed source and a published tracking branch, as for other services.

Persist the installed model tag as `FRACTO_AI_MODEL=qwen2.5:7b-instruct-q4_K_M`
in the root's ignored `.env` for production/development Compose launchers.
Native AI startup (`npm start`/`npm run dev` in the AI checkout, including the
root supervisor's service launcher) loads the AI checkout's ignored `.env`
instead. Inherited process/deployment environment values take precedence.
Save the same selection in both files when switching between native and Compose.
Do not set a native loopback engine URL in root Compose configuration; Compose
already supplies its same-machine Docker Desktop gateway. Selection never pulls
a model. Restart/recreate the AI service to apply changes.

The root CI workflow checks out the independent service repositories before
running integrated tests. Publish the AI service and compatible Admin/UI changes
before the root integration update. The AI repository also has standalone CI.
