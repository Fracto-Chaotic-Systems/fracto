# Mesh recovery and distributed production

For the current v1 lab, start with the [read-only migration survey](mesh-migration-preparation.md).
Keep live profile selection unchanged during preparation.
See [fresh production and monitoring](mesh-fresh-production.md) for the
opt-in M1 launch protocol, per-level acceptance and M2 performance panel.
The [M3 lab runbook](mesh-m3-lab.md) covers the two-host release check,
later activation, a single level-3 job, per-level admission, acceptance and rollback.

## Cross-host qualification before cutover

From the updated Fracto checkout root on each Windows lab server
(`.98` and `.182`), run `node scripts/qualify-mesh.mjs`. This standalone
runner needs host Node and the local Docker engine. It checks the running
Fracto installation's image ID against the managed registration or Compose
service, then runs the bundled SDK fixtures twice in disposable containers
from that image. They have read-only filesystems, no network and no mesh
mounts. There is no need to restart the service or change its profile.

Collect `tmp/mesh-result-*.json` from each host. Require both runs on each
host to pass for `003` and `023`, and compare the fixture, raw and gzip
hashes across hosts. Retain the image IDs and Node and zlib versions.
A failed check blocks cutover. On `.194`, `node scripts/qualify-mesh.mjs
--reference` uses the locally cached Node 22 reference image. This baseline
cannot replace either lab result. The installed image supplies the runtime.
The bundled code tests the staged encoder before deployment.

## Staged v2 acceptance

Production still uses v1. The legacy recovery procedures below apply to v1 only.
For an isolated v2 SQLite store, finish the C6 correction pass and drain jobs,
sync and repairs. Use the inventory owner's existing `Production` object with
the complete frozen numerical index and the same correction pass ID. Keep
other writers stopped. The maintenance guard rejects paused or busy production.

```js
const report = await production.migration.acceptance({
  id,
  on_issue: (issue) => console.error(JSON.stringify(issue)),
})
```

This reads each indexed file and compares raw height bits and validity at
physical edges and diagonal contacts on both halves of the terrain. Coordinates
are global grid vertices measured from the upper left at the reported level.
Counts refer to pairs. Missing or undecodable files leave comparisons missing.
The callback receives every issue synchronously. The report retains the first 32.
Review the per-level file, inventory, receipt and checkpoint totals, previous
originals, pending repairs, failures and conflicts. Resolve issues and rerun.
A partial replica cannot pass against a full index.

Only after [collection acceptance](mesh-correction-plan.md#operation-plan),
including verification of deployed readers and zero stale serves, call
`production.migration.acceptance({ id, retire: true })` on a complete store.
It repeats the audit and persists a SQLite retirement marker only on success.
Check `report.retired` on the returned report. Retirement disables migration
and v1 observation on this store across restarts. It preserves checkpoints,
backups and v2 repairs. There is no automatic retirement or profile switch.

## Divide production between two lab servers

Install the updated admin, tiles, SDK and UI code on both servers. Each needs its own persistent SQLite mesh inventory, an internal service token and a trusted mesh sync connection to the other server. Only grant peer credentials to servers you trust to coordinate assignments.

Level assignments use the same authorization as mesh sync. In an isolated lab with `FRACTO_ADMIN_SYNC_LAB_BYPASS=true`, `FRACTO_AUTH_MODE=none` and `FRACTO_AUTH_REQUIRED=false`, open the configured `FRACTO_UI_ORIGIN` to read and save assignments without signing in. Otherwise a signed-in administrator is required. The read-only bypass alone does not grant access. Peer tokens are still required between servers.

1. Pause discovery and let running jobs and sync finish on both servers. A paused job still counts as active.
2. In Admin → Servers on A, select B. Under **Mesh production by tile level**, enter **12** for A and **13** for B. Check the displayed URLs and select **Save both assignments**.
3. Confirm both lists. Check Mesh Transforms on each server and make sure manager targets include its assigned levels. Resume discovery. Browsers share a fair work queue; adding another browser requires no client-count setting. A positive FRACTO_MESH_BROWSER_LIMIT optionally tunes concurrent in-flight work, and additional clients wait their turn. Authenticated installations require a different approved account per worker. Production enablement, authentication and rollout prefix restrictions still apply.

Before the first assignment, both servers are unrestricted. A saved list accepts comma-separated levels 2 through 34. Blank pauses that server. Unlisted levels stay idle. Coverage, reads, legacy maintenance and mesh sync remain independent. Production checks the assignment on manual submissions, discovery and claims. A level split prevents cross-server duplication but does not balance the number of tiles.

Both servers suspend old assignments before granting new ones. If a save is interrupted, reload both lists, check the intended division and save again. Pending assignments survive restart and cannot issue jobs. The pair is bound to the two inventory identities. Preserve both databases and recheck the division before resuming after a restore or rebuild.

## Rollout status

The implementation spans the root SDK and the separate servers/fracto-tiles-server repository. Deploy them together. The default configuration keeps the existing server queue. The development volume was inventoried without publishing changes. A pilot recovered 12 copied legacy files, reopened SQLite, skipped the completed files and restored their exact original digests. This does not certify the other meshes.

Set FRACTO_MESH_PRODUCTION=true on the tiles service to register recovery and replace region scheduling. Keep a single owner of the SQLite inventory and mesh directory. The flag also resumes a persisted running job at startup. To take browser claims, configure FRACTO_AUTH_REQUIRED=true, FRACTO_UI_ORIGIN and a comma-separated FRACTO_MESH_OPERATOR_IDS list of enabled user IDs. Never put the internal token in the browser.

### Isolated development lab

In the development Compose stack, set FRACTO_MESH_PRODUCTION=true, FRACTO_MESH_LAB_BYPASS=true and FRACTO_MESH_BROWSER_LIMIT=4 in the local .env. This requires FRACTO_ADMIN_SYNC_LAB_BYPASS=true, FRACTO_AUTH_MODE=none, FRACTO_AUTH_REQUIRED=false and an explicit FRACTO_UI_ORIGIN. Recreate the fracto-dev service after editing its environment. Open the configured UI origin or its existing `FRACTO_LAB_SYNC_ORIGIN` alias; plain HTTP lab addresses are supported and no generator account is needed in explicit lab mode. Browser workers use per-document UUID v4 labels and browser-compatible SHA-256 hashing without requiring secure-context Web Crypto. Open Tiles → Mesh Transforms and start automation in each participating tab. This also permits job and target controls from the lab UI.

Each page creates a random X-Fracto-Mesh-Client identifier. It separates leases across tabs but provides no authentication. Restrict network access to trusted lab clients. Reloading a tab creates a new identity, so its old lease may remain occupied until expiry. To disable lab access, set FRACTO_MESH_LAB_BYPASS=false and recreate the service.

## Recovery procedure

Run the scripts in the tiles environment with a private writable directory for reports, outside the mesh store. The audit and plan commands can run before enabling production. Use a fresh snapshot for a new campaign. Store the snapshot, reports and restorable volume backup together. Check the source generation and provenance, available space, live counts and absence of outstanding writes before applying.

    node scripts/audit_mesh_inventory.mjs > audit.json
    node scripts/recover_mesh_inventory.mjs audit.json plan candidates.ndjson 200000
    node scripts/recover_mesh_inventory.mjs audit.json inspect assessment.ndjson 12
    node scripts/recover_mesh_inventory.mjs audit.json apply published.ndjson 12

Plan only reads the audit. Inspect uses the service token and writes classification records to SQLite. The service can fetch uncached numerical sources through the configured tile cache. It does not replace mesh files during inspection. The runner processes local candidates first. It sends bounded groups to the owner, checkpoints each response and stops on HTTP failure. The last argument caps additional items for this invocation. Repeat the same command with the same output journal to advance. Never run apply beyond the inspected prefix. Use a separate assessment journal to revisit unavailable sources. Compare the returned level totals with the snapshot. Keep output files private and use a single runner per journal.

Apply repeats the numerical check and compares the original digest, source digest and active identity. It preserves each original with a verified hard link, writes a pending intent, replaces the file atomically, reads it back through inventory observation and records validation. Interrupted batches can be repeated. Held and regeneration decisions remain untouched by apply. A confirmed mismatch is eligible for a region job only while its original and source digests still match. Default generation is never inferred from a stale file.

For rollback use the same baseline and limit the prefix to the applied scope.

    node scripts/recover_mesh_inventory.mjs audit.json rollback restored.ndjson 12

The owner checks the published digest and retained original before restoration. Changed files stop the batch. Originals and replacement backups remain on disk. After each stage audit again and compare ready counts, held codes, pending intents and unchanged checksums. Run scripts/pilot_mesh_recovery.mjs with 1 to 32 shortcode arguments to exercise the path on temporary copies of cached sources and meshes.

## Region work contract

POST /mesh-transforms/jobs with the existing selection. One distributed region runs at a time. Concurrent parents receive 409. Standalone bailiwick jobs use the old queue with a legacy guard while production is enabled. GET /terrain-cache/jobs/:id reports progress including held items. POST /terrain-cache/jobs/:id/cancel prevents further publication after cancellation returns.

| Method and path | Result |
|---|---|
| POST /mesh-work/claim | Job ID, attempt token, metadata, profile, source digest, expiry and source URL. Back off on 204 or 429. |
| GET /mesh-work/:token/source | Numerical JSON for this attempt. |
| POST /mesh-work/:token/renew | New expiry. Renew about every 20 seconds. |
| POST /mesh-work/:token/release | Return an unfinished tile. |
| PUT /mesh-work/:token/result | Send the gzip file as application/octet-stream without HTTP content encoding. Retry identical bytes after a lost response. |

Use credentialed requests against the tiles origin. Send the claimed metadata and numerical tile to BrowserMesh.worker.js. Compare the returned source digest with the claim before uploading. A 409 means the attempt or payload conflicts. A 422 means validation failed. Acknowledge completion only after the service returns the stored digest. Each principal gets one lease, with eight concurrent leases total. Leases expire after 60 seconds with a ten-minute maximum. The local worker joins after 15 seconds and handles tiles after two unsuccessful browser attempts. Three failed attempts including local work exhaust a tile. The last 50 parent records retain completion receipts.

SQLite persists the selection, tile order, outcomes and commit intents. On restart leases are invalidated, published digests are reconciled and unfinished work is available again. The server reconstructs the canonical uncompressed payload for every browser result in a worker thread. This retains numerical validation costs and avoids server gzip encoding for valid uploads. Measure throughput before enabling broader use. For rollback, drain or cancel active jobs, disable the flag and restart the service. The original queue does not enforce the recovery manifest, so avoid legacy regions when operating with the flag off.


## Phase 4 operator controls

Open Tiles → Mesh Transforms. In **heat map**, select a positive Can Do count and use the operator controls to submit a region. In **client mode**, select Start generator below the preview to join the current job. Each approved account or opted-in lab tab can hold one lease. Switching between tabs keeps the generator running.

- **Pause job** suspends new assignments for the entire region, including server fallback. Already leased tiles can finish. The pause survives service restart. Resume job allows new claims. Cancel job stops the region and preserves committed files.
- **Pause after tile** finishes this browser's current request, then stops claiming. Resume continues the same tab's counters. **Stop generator** aborts the local operation and requests release of the current lease. A publication already accepted by the service may finish. Closing the page also stops participation. Manager mode is for monitoring and job controls.
- **Live preview** shows this browser's numerical tile in 2D, followed by the worker's textured 3D geometry as it uploads. Drag to rotate the mesh and adjust relief height to inspect the surface. The headline and progress bar track the full automation pass across workers or the selected region for a manual job. During a run, batch counts appear in the statistics list to the left of the previews, or above them on narrow screens. This browser's saved count advances only after the server acknowledges the upload.
- **Legacy recovery** is read-only. Stale counts come from the current inventory. Decision counts come from the recovery journal for the current namespace, cached for up to 15 seconds. They describe assessments and are not additional inventory totals.

GET /mesh-production returns the live inventory totals, feature and permission flags, current region metrics and recovery summary. Working browsers counts active non-local leases, excluding idle tabs. Job throughput averages created meshes over wall time since the job started, including pauses. Per-browser throughput is calculated at each successful upload over cumulative active time for the mounted tab. POST /mesh-work/jobs/:id/pause, /resume and /cancel use the worker account allowlist. The existing operator selection and local queue remain usable when distributed production is disabled.

Verification used a headless Chrome session with a test identity, an isolated inventory and a cached copy of tile 010. It exercised pause, resume, claim, download, generation, upload and receipt confirmation. The live collection and deployment flags were unchanged.

## Operator, Automation and Manager

The selector on Tiles → Mesh Transforms controls the purpose of the coverage table. The map stays visible in every mode. Switching modes stops participation in this tab. A distributed job continues on the server. Existing local-only manual jobs retain the original stop-on-mode-change behavior.

- **Operator** selects a positive Can Do count to start a manual region transform. Start generator can contribute to an existing job. It never initiates discovery.
- **Automation** uses Start automation to opt in. It services the current job first. At the start of a pass, the server counts eligible tiles across assigned levels and overlapping targets, yielding every 2,048 entries. Large counts resume on subsequent claims. The count is shared across browsers and resets for a new pass, changed priorities, reassignment, cancellation or server restart. After counting, POST /mesh-work/automate advances discovery by up to 2,048 entries and submits a batch of up to 64 eligible tiles at one level. A completed pass waits one minute before scanning again. Stopping this tab leaves already submitted work available to other clients and local fallback.
- **Manager** uses Can Do to capture the displayed view and level, or selects the current navigator view or entire index. Set the inclusive level range, choose first or last priority and select Queue target. Move or remove targets to control future batches. Pause discovery prevents new automatic jobs while manual and already active work can continue. Pause job stops assignment within the current job. Cancelling an automatic batch or a failed automatic batch pauses discovery to prevent immediate resubmission.

The initial target covers the entire index at levels 2 through 34. The first custom target replaces that default. Removing all targets leaves discovery empty. Each target is scanned in ascending level order. Targets are recurring and scoped to the mesh namespace. Queue changes use revision checks and use the same access checks as browser workers. Manager is a UI mode, not a separate account role. POST /mesh-work/targets accepts add, remove, up, down, pause and resume. GET /mesh-production includes queue state. An idle service never starts discovery on its own.

The Chrome integration check used the operator, manager and automation views with an isolated test identity and database. It added a level-3 target, discovered tile 010 without a manual region job and verified the uploaded result. This test runs separately from live production.

## Phase 5 rollout controls

The [isolated canary report](mesh-production-phase5.md) records the release decision. Production remains opt-in. Both Compose configurations pass through the production flag, operator allowlist, browser limit and optional prefix. The deployment entry point defaults to eight in-flight browser tiles, within the existing eight-total-lease safety bound. FRACTO_MESH_BROWSER_LIMIT accepts integers from 0 to 8 and controls work capacity, not participating client count. Fair long-poll waits hand free capacity to queued browsers; all clients can share it without per-client configuration. Zero prevents browser assignments. FRACTO_MESH_BROWSER_PREFIX accepts a canonical 2–34 digit base-four prefix. Quote it to preserve leading zeroes. An empty prefix allows all regions. With a prefix, automation can join existing jobs but cannot discover new batches. A manually submitted region can contain other codes. Only local workers can claim those codes.

POST /internal/mesh-production/drain using the private service authorization mechanism to stop browser claims in the current process. It fences late browser submissions, waits for any publication already inside the inventory owner, requeues remaining browser leases and makes local fallback immediately eligible. Job pauses still apply. A restart reloads configuration, so set the deployment limit to zero before restart to retain local-only service. Do not disable the entire scheduler mid-job. Let the inventory settle and verify the manifest first.

Peer downtime does not pause committed local mesh production. A restarted server
can restore its exact saved ownership after checking unchanged local membership
and peer configuration; it cannot acquire an offline peer's levels. New ownership,
unfinished transitions and known conflicts remain gated. Mesh publication is local;
failed peer delivery retries from the durable outbox, and synchronization can fill
remote gaps later. A known overlap stays held across restart until reconciled.

Client count and aggregate throughput are different: the server still validates
and publishes every tile. Fair queuing removes starvation and empty-poll gaps;
it does not make CPU, memory, network or disk capacity unlimited. Queued browsers
are visible separately from active browser leases. Update the root/SDK, tiles and
UI together and refresh generator tabs to use bounded long-poll admission.
