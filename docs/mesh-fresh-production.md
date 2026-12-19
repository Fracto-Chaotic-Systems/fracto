# Fresh mesh production and monitoring

**Staged only.** Normal startup still selects v1. Only the explicit
[M3 launch directive](mesh-m3-lab.md) supplies the opt-in arguments through
the lab supervisor. A survey or Git pull cannot arm it. The following describes the tiles
service interface for an isolated rehearsal or a later approved M3 launch.
Running it against the live volumes is outside M1 and M2.

## Prepare a bounded store

1. Complete the [host checks and rollback rehearsal](mesh-migration-preparation.md).
   Verify the seven deployed revisions against the same checked release. Select
   the 64-character suffix of its `fracto-checked/` tag as the common initial
   release ID. This is an operator-supplied identifier. The store checks agreement
   across hosts. The deployment workflow verifies the actual software revisions.
2. Freeze the numerical index and source generation, drain jobs and isolate
   old peer traffic. Keep the previous images, arguments, host configuration,
   source mounts and `meshes` directory intact. Use one owner per volume.
3. In each installation's tiles runtime with its normal index and data mounts,
   invoke the tiles entry point once with the argument below. Paths shown here
   are relative to the checkout. Substitute the real release digest.

   ```text
   node servers/fracto-tiles-server/index.js --init-mesh-v2=RELEASE_DIGEST:3:3
   ```

   This creates the exclusive sibling directory `meshes-v2`, its marker, fresh
   SQLite database, server identity and `fresh-v2.json`. It exits before listening.
   Only indexed codes in the specified inclusive range enter the window index.
   Only level 3 is required at startup. Neighbors are always at the same level.
   Discovery starts paused with one whole-level target at the first level.
   No grants, files, jobs, validations, sessions or replication state are imported.
   An existing or interrupted directory blocks initialization. Inspect it offline.
   Never replace a failed initialization with an old inventory.
4. Save the **last JSON line** from each initialization. Combine the objects for
   all intended members into one UTF-8 JSON array, one object per installation,
   and mount the identical file read-only on all members. Compare release, source,
   namespace, layout, level range, ordered index digest, counts and missing roots. Verify
   unique server identities. Review any gaps and confirm numerical access on
   each intended owner. An index digest says nothing about source bytes.
5. For an approved launch, pass both arguments to the **tiles process** on
   every member with the existing `FRACTO_MESH_PRODUCTION=true` setting.

   ```text
   node servers/fracto-tiles-server/index.js --mesh-v2=RELEASE_DIGEST:3:3 --mesh-roster=PATH_TO_ARRAY
   ```

   Use the initial ID and range on every subsequent restart of this store.
   A mismatched roster, missing local identity, substituted v1 database, changed
   coverage or unbounded targets prevent startup. The first open pins the roster.
   Keep the roster and initial range unchanged. The [M3 procedure](mesh-m3-lab.md#advance-one-level-at-a-time)
   extends a 3:3 store by one verified level per admission. A different group
   requires a separately reviewed rollout. Ensure the supervisor preserves both arguments on restart.
   Keep client traffic closed during the transition. Verify `fresh` on
   `GET /mesh-production` and the namespace on `GET /mesh_inventory` everywhere.
6. Use the existing membership controller with those new identities. Assign
   level 3 to exactly one owner. Confirm the effective grant and the paused
   target before resuming. Unassigned nodes stay idle. The initial fresh mode
   exposes membership controls but disables mesh sharing and the separate
   bailiwick queue. Controlled replication needs a later explicit enablement.
   Discovery requires automation claims. Starting the process alone creates no
   jobs. For M3 use the [single level-3 job](mesh-m3-lab.md#generate-only-level-3)
   and leave browser automation closed. For later automated operation, use Mesh
   Transforms to resume discovery and start an automation worker.

## Accept one level

Pause discovery, drain the current batch and stop new work. A paused job still
occupies its slot. On the owner, use the existing internal service credentials
to POST JSON `{"level":3}` to `/internal/mesh-production/fresh-audit`. Allow time
for numerical reads and reconstruction. Inspect `passed`, counts, outstanding
issues, missing roots, edges and diagonal contacts. An HTTP success alone
does not mean the level passed.

The audit verifies each indexed file against the numerical window, pinned
source hashes, inventory and receipt. It compares decoded height bits and
validity, including mirrors. It requires no correction checkpoints, rejects
correction history and cannot retire compatibility. A pass covers only the
selected indexed level. Report any missing roots separately. Preserve the
report, verify an unwelded flight and confirm source and storage headroom
before assigning and adding the next level. Keep region-only runs explicitly
partial. The original C6/C8 audit still applies to corrected stores.

**Rollback** requires a coordinated drain and stop. Preserve the failed store
for diagnosis, restore the original service arguments and previous release,
and reopen the original `meshes` directory across all members. Compare the
pre-freeze namespaces, identities, counts and file evidence before restoring
any prior target or peer settings. Keep v2 jobs and outbox data isolated.

## Observe production

Open **Mesh Transforms → performance**. The existing status poll includes
`performance` on each service. No telemetry viewer, spool or detailed capture
is required. Compare equivalent levels and worker types on each host.

* Rates use newly committed meshes over the last minute and 15 minutes,
  shortened to uptime. Retries, validation rejections and reuse do not inflate
  the rate. Progress uses the fresh store's frozen level counts. Estimates
  assume the recent rate continues. A dash means insufficient evidence.
* Stage timings show the latest 256 observations per stage within 15 minutes.
  Compare compute wait with build or validation, then geometry and packing with
  gzip. Browser turnaround includes network and browser work. Source reads can
  overlap. Publication, commit and total lease times nest. Do not sum them.
  Replication timings describe whole incoming batches.
* Resources refresh every five seconds. CPU is process usage relative to one
  core, RSS is process memory, timer delay measures scheduling lateness, and
  cache hit counts cover all service tile reads since startup. The pending
  count covers enabled outbound peers and is capped at 10,000+.
* The storage estimate uses compressed bytes published, including replacements.
  It excludes source growth, incoming replicas and other disk activity. Keep
  independent headroom. Discovery pauses at the configured free-space reserve.
  Fresh claims preflight a 1.25 MB allowance. Publication checks actual bytes.
  A capacity failure stops the job and persists a discovery pause. Resolve
  disk pressure before resuming. There is no automatic deletion or expansion.

Run `node servers/fracto-tiles-server/scripts/benchmark_mesh_metrics.mjs 10`
on an idle host. It alternates a no-op recorder and live counters using
temporary v2 stores, synthetic numerical sources, the real compute worker
and durable publication. It checks byte equality, median throughput loss
at most 2% and p95 increase at most the larger of 1 ms or 2% of baseline.
Exit 2 means the performance gate failed. This isolates recorder overhead.
Measure cold fetches, browser submissions, live polling and flight separately.

### Development results

On Windows with Node 22.19.0, 12 alternating rounds produced 144 level-3
meshes per mode with identical per-code digests. Median throughput was 16.95
meshes/s with the no-op recorder and 16.75 with recording enabled. The
1.18% loss met the 2% budget. Per-tile p95 was 78.27 ms and 71.76 ms
respectively. Treat the lower observed latency as run variability. The
benchmark drives the worker directly, bypassing the normal scheduler delay.
Do not extrapolate these rates to the lab or use this result to enable full
telemetry capture.

An isolated rollback test generated two adjacent meshes in a new store,
audited their seam and rejected changed numerical inputs. After reopening v2,
the original v1 SQLite file still had its original digest. Reopening v1
returned the previous inventory summary and private test marker. This test
does not replace the coordinated host rehearsal.
