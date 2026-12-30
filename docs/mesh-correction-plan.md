# Mesh correction plan: stored meshes that match their neighbours

C1–C7 are implemented for [staged v2 meshes](../sdk/terrain/README.md#staged-v2-meshes).
C8 is staged for isolated stores. The [development pilot](mesh-correction-pilot.md)
passed on two isolated stores. Production still uses v1. Both lab hosts reported
PASS on the portability fixture. Matching result files, offline rehearsals,
live migration, collection acceptance and permanent v1 removal remain pending.
This plan follows [ADR-0021](decisions/0021-mesh-edges-match-neighbours.md),
[ADR-0022](decisions/0022-mesh-version-2-format-and-migration.md) and
[ADR-0023](decisions/0023-mesh-tone-from-surrounding-tiles.md): every existing and
future mesh matches its same-level neighbours exactly in the stored file, so no
equal-level edge processing happens at render time. The flight
work is planned separately in [mesh-flight-plan.md](mesh-flight-plan.md).
ADR-0022's maintenance window supersedes ADR-0021's dual-reader assumption.
The pilot exercised sparse boundaries and validity on selected windows.
The rollout checks below still apply to the full collection.

## The defect

A mesh has 257×257 vertices over 256×256 samples. Samples are corner-anchored
(sample `i` at `left + i·width/256`), so vertex 256 lies exactly on the
neighbour's sample 0. Under profile version 1 (`clamp-local-v1`,
`sdk/terrain/Geometry.js`):

- vertex row/column 256 takes the tile's own sample 255, and
- the 5×5 smoothing is cut off at the tile's edge and renormalized.

Both make a shared edge differ between the two tiles. Measured with the real
builder on two adjacent level-5 tiles: 95 of 257 edge vertices identical,
maximum difference 0.026 of normalized height.

## Definition (profile version 2)

Boundary policy `neighbor-halo-v1`. Heights are computed on an extended sample
grid covering indices −2..258 on both axes:

| Indices | Source |
| --- | --- |
| 0..255 | the tile itself |
| −2, −1 | last two columns/rows of the left/upper neighbour |
| 256, 257, 258 | first three columns/rows of the right/lower neighbour |
| corners | the diagonal neighbour |

Vertex `(x, y)` takes sample `(x, y)` of that grid, and the smoothing reads the
full 5×5 neighbourhood. Two tiles sharing a vertex then use the same 25 samples
in the same arithmetic order, so the stored 32-bit values are bit-identical,
not merely close. Validity works the same way: a vertex is a hole when its
sample is unknown, wherever that sample came from, so holes agree across edges.

### One rule for sparse edges and corners

Resolve each tap by **global integer sample coordinates** at the tile's level.
Use arithmetic safe through level 34 (no 32-bit shifts). Decode shortcode
digits east = digit % 2, south = floor(digit / 2). Include level 2 in storage
tests even though flight starts at 3. Use one snapshot of the numerical index
and source generation for the whole build, independent of mesh availability.

1. At the real axis, map local rows 256, 257, 258 to 255, 255, 254
   respectively, including in the neighbouring columns. Mirror the resulting
   mesh for the southern placement. Never wrap at the outer world limits.
2. The owner is the tile containing the tap in its half-open sample grid.
   If indexed, use its sample, including an unknown sample. A failed read of
   an indexed tile blocks the build and is retried.
3. If the owner is absent or outside the world, consider only indexed tiles
   whose **closed** footprints contain the tap. Choose the first in global
   row then column order and clamp into its 0..255 samples. If none qualifies,
   omit that tap. This extends the last row or column at an exposed edge.
   Never clamp independently to the tile being built. For example, when only
   NW and SE exist at a corner, both must use SE's sample (0,0) and omit the
   same missing NE and SW interior taps.
4. Keep the v1 centre validity test (missing, pattern −1 or negative iteration
   means invalid). Valid centres use capped log1p heights and the separable
   [1,4,6,4,1] kernel, skipping invalid taps. Accumulate horizontal sums and
   weights then vertical sums and weights in increasing coordinate order in
   Float64, divide once and round to Float32. No intermediate quantization.

This stays within the 3×3 window. Every incident mesh resolves the same
coordinates even at a diagonal-only contact. Different levels are outside
the equality guarantee.

## Stored tone (ADR-0023)

2D images set light and dark by equalizing the iteration counts of every pixel
in the frame (`FractoColors.get_greys_map`), separately for escaped samples
and for the two pattern categories. One tile is too small a sample for that,
so tones are computed over a window of nine tiles:

- The builder collects the iteration histograms of the tile and its eight
  same-level neighbours (mirrored tiles across the real axis count; absent
  neighbours are left out) and runs the existing equalization on the combined
  histograms.
- Each of the tile's 65,536 samples gets its tone from that map, stored as one
  byte per sample. Hue still comes from the pattern at render time, so
  coloring is a lookup with no histogram work.
- Adjacent tiles share six of their nine window tiles, so their tone maps are
  close but not equal. A faint line where the map changes is expected.

Use `FractoCanvasBuffer.js` conventions. Skip missing samples (store tone
zero), bin by absolute iteration separately for zero, negative and positive
patterns, and count each mirrored placement even when its bytes are reused.
Use GREY_BASE/GREY_RANGE for escaped grey and 15/40 for pattern tones.
Render patterns with absolute pattern hue, 80% saturation and 100 − tone
percent lightness. Keep color eligibility separate from geometry validity.
Test empty and single-bin categories, signed inputs and missing samples.

Consequences for the rest of this plan:

- The builder needs the whole of each neighbour, not only the halo strips, so
  halo assembly (C2) reads complete neighbour tiles and the mesh identity
  covers the neighbours' full source digests.
- Tones are per level. Where a coarse tile meets a finer one, and when a tile
  refines during flight, the tone can shift because the two were balanced over
  areas of different size.

Future improvement, if performance allows (user, 2026-12-17): instead of one
map per tile, blend the maps of the four nearest tiles across each tile (the
method used by adaptive histogram equalization). That removes the border lines
within a level completely, but each mesh then depends on the 24 tiles around
it instead of 8, so builds read more tiles and more meshes go stale when a
tile is added. Not part of version 2; measure build time and staleness churn
first.

## File format (version 2, compact)

Keep the `FTMESH01` gzip envelope, store marker (`Paths.js`), little-endian
layout, stable JSON and 8-byte alignment. Dispatch by the full profile,
including version 2, boundary and tone policies. Store in row-major order
(input tiles are indexed [x][y]) with these attributes in order.

| Attribute | Type | Count |
| --- | --- | ---: |
| heights | Float32 | 66,049 |
| validity | Uint8 bitset, low bit first, unused bits zero | 8,257 |
| patterns | Int32 | 65,536 |
| iterations | Float64 | 65,536 |
| tones | Uint8 | 65,536 |

The local raw arrays cannot recover validity on row/column 256. Write +0 for
invalid heights and use the bitset to distinguish legitimate zeroes. Preserve
the missing raw pair (INT32_MIN, canonical NaN). Record minimum and maximum
over valid stored heights, vertex and triangle counts. Reject empty surfaces.
Validate sizes, offsets, bounds, counts, finite normalized heights, extrema
and mask consistency. Keep bounded decompression and strict profile checks.

One SDK helper derives X/Z, texel-centred UVs and Uint32 triangles with the
existing diagonal and winding (NW, SW, NE and NE, SW, SE). Emit each triangle
only when all three vertices are valid. Flight must derive sparse indices
even though the flight plan still assumes indices come from disk.

Historical measurements on two synthetic tiles (Node gzip level 6). The
compact column includes only heights, patterns and iterations. The proposed
payload including tones and validity is 1,124,432 bytes with alignment,
before the envelope and header. The [pilot measurements](mesh-correction-pilot.md#measurements)
include the complete files.

| | Version 1 | Compact |
| --- | ---: | ---: |
| Raw bytes | 3.68 MB | 1.05 MB |
| Gzipped | 0.90–0.97 MB | 0.15–0.23 MB |
| Decompress | 7–9 ms | 1–1.4 ms |
| Compress | 46–48 ms | 7–10 ms |

The intended gains are smaller transfers and faster decode during flight,
with 0.26 MB of heights per tile on the GPU plus texture and any sparse
indices. Nine-tile reads and tone work may offset compression savings in builds.

## Code plan

### C1. Build and decode in isolation

Stage the v2 profile behind explicit test entry points until all writers and
readers are ready. Changing the exported profile in `Profile.js` immediately
changes `terrain_namespace` in `Cache.js`. Update `Geometry.js`, `Mesh.js`,
`Pack.js`, `Decode.js` and validation together. Source the policy from the
profile in `Plan.js`, `RuntimePlan.js`, `TransformPlan.js` and the tiles
server's `MeshTargets.js`. Regenerate affected manifests at cutover.

Compare packed and decoded Float32 **bits** and validity for all 257 points
in both directions. Exercise all incident-tile subsets at a corner, missing
diagonals, real-axis endpoints, world limits, holes, zeroes and asymmetric
gradients. Compare against an independent global-grid reference and check
v1 parity on x,y = 2..253. Compare tones with a composite nine-placement
frame. Include malformed files and Node/browser round trips.

### C2. Assemble and identify the window

One SDK routine takes the shortcode, index snapshot and numerical reader.
Fetch each distinct indexed source once with bounded concurrency and cache
by generation and code. Return the complete tiles and an ordered slot list
(NW, N, NE, W, E, SW, S, SE). Set bit i of the presence mask for populated
slot i starting at bit zero. Record null for absence or code, mirror flag and
full source SHA-256 for each placement. Keep the centre's `source_sha256`
(SHA-256 of UTF-8 JSON.stringify(tile)). Hash stable JSON of centre code and
digest plus ordered slots as `window_sha256`. Include slots, mask and digest
in the header. A halo-only hash misses changes to tones.

Keep generation and profile as the shared namespace. Coverage varies per
tile. A source replacement requires a generation change under the existing
immutability contract. Quarantine contradictory source hashes within a
generation. Never infer absence from a cache miss, network error or partial
index load. Fetch uncached numerical tiles through the configured reader.

### C3. Make readiness depend on the window

The staged store opts in with `window_index`. It uses SQLite schema 2,
validator 2 and the Mesh v2 protocol (historical wire version 4). Mesh v1
keeps its existing schema, receipts and peer protocol. The simulator already keys caches by namespace, code
and file digest. Its revision checks run for windowed plans only. Actual
v2 rendering and the transition changes remain in C7.

- Extend both inventory implementations, SQLite schema and migration,
  journal replay, snapshots, pending intents and receipts with the mask and
  window digest. Bump the validator version. Retain old observations as stale.
  Add a separate persisted dependency check since namespace equality alone
  currently determines staleness for otherwise valid records.
- On index activation, including restart, reconcile added **and removed**
  codes and their eight neighbours, including mirrored aliases. Fall back
  to a full mask comparison if there is no reliable delta. Gate affected
  levels until checked. Mark mismatches stale before exposing the new
  coverage, bump inventory revision and invalidate receipts. A removed
  centre cannot be ready. Recheck the captured dependencies under the
  inventory owner before publication, including retries and recovery.
- Apply this predicate to discovery, cache reuse, observation, reconciliation,
  availability, runtime plans, direct reads, replication and sync. In
  `Access.js` recheck readiness and the exact file digest after observation
  before sending bytes. Use the compressed SHA-256 for ETags. Key decoded,
  GPU and texture caches by namespace, code and file digest. Refresh plans
  on revision changes even while stationary, discard late responses and
  retire incompatible neighbours together before swapping in replacements.
- Extend `Validation.js` to rebuild all fields from trusted sources.
  Version `PeerValidation.js` and bump `SyncProtocol.js` from 3 if extending
  its strict record shape. Carry dependency identity through both catalog
  paths and replication. Match peer claims to actual bytes, header, active
  generation, profile and local index mask. Reject incompatible coverage,
  fall back to full validation for untrusted claims and retain conflict
  handling for different ready digests.

### C4. Update every producer

Pass the same window through SDK cache and worker builds, server
`Production.js` and `Compute.js`, and browser claims, source route,
`BrowserMesh.js`, worker and generator UI. Version the work contract,
reject old workers and check the full profile. Bind leases to window identity,
send unique tiles plus slots, and verify the returned raw bytes against a
server rebuild. Measure source response size, lease preparation, memory at
eight leases, timeouts and local fallback. Test stale claims and retries.

Browser CompressionStream and Node gzip can encode identical raw bytes
differently. Have the owner gzip verified raw bytes with the same pinned
Node/zlib settings as local builds. Track submitted and stored digests
separately for idempotent retries in `Production.submit`. Test identical
stored bytes across lab hosts. Replicate the owner's exact bytes.

The [staged producer checks](../sdk/terrain/README.md#staged-producers)
cover these paths. On Windows with Node 22.19, eight concurrent synthetic
leases with nine distinct source codes each took 56–262 ms to prepare and
returned 4,577,984–4,577,989 bytes per source response. Process RSS increased
by about 113 MiB between samples. This measures in-memory fixtures and
excludes peak usage and live tile I/O. Tests simulate expiry and local fallback.
The stored hashes matched on local Windows and a Linux Node 22.23 container.
Run the portability check on each lab host before switching profiles.

### C5. Schedule repairs explicitly

Persist a deduplicated repair queue by namespace and code for affected
existing meshes, including those outside current region targets. Respect
level ownership, pauses, pending intents and publication conflicts. Retry
blocked sources with backoff and visible reasons. Reset cached discovery
scans when coverage changes. Exercise add, remove, restart and an in-flight
build crossing an index change. Verify that a neighbour-only change updates
the ETag, tones and cached view even if its halo samples stayed identical.

Ordinary discovery runs on automation claims. V2 count, scan, enqueue,
claim and publication use the [staged repair queue](../sdk/terrain/README.md#staged-repairs).
The repair runner dispatches independently of browsers. A separate explicit
maintenance runner checkpoints migration progress by namespace, pass and
level. C6 supplies candidate discovery and per-file checkpoints. V1 retains
the legacy recovery gate. Keep general stale/invalid reporting after legacy cleanup.

### C6. Audit and correct existing files

The [staged correction entry point](../sdk/terrain/README.md#staged-correction-passes)
is explicit. It runs inside the inventory owners and has no public route.
The isolated tests cover both storage layouts and process exits on either
side of rename. The isolated pilot passed its local acceptance audit.
Collection-wide acceptance remains outstanding.

Enumerate the union of inventory and on-disk files, including missing,
unindexed, invalid and stale entries. Route each code to its assigned owner.
Use a bounded migration-only v1 reader since the production decoder rejects
other profiles. Compare raw patterns and iterations including missing values
against the authoritative centre. Rebuild v2 from the verified window in
all cases. Classify unreadable or mismatched originals as regenerations.
Raw mesh arrays alone cannot prove the original tile JSON digest. Hold
unverifiable inputs for retry and preserve the original.

Checkpoint code, original digest or absence, namespace, window identity,
outcome and published digest. Compare the original again before replacement.
Use the single inventory owner's capacity check, verified original backup,
pending intent, durable atomic replace, read-back validation and receipt.
Resume after replay by verifying the actual bytes and current dependencies
before skipping any file. Test interruptions before and after rename, disk
exhaustion, corrupt input, changed originals and a second pass with zero
rewrites. Report corrected, regenerated, verified, held and failed by level.

### C7. Integrate readers before cutover

The [staged readers](../sdk/terrain/README.md#staged-readers) use the
windowed boundary policy on simulator plans and preview jobs. The flight
harness accepts an explicit decoded selection. Automatic tile selection,
streaming and collision response belong to the separate flight plan.

Update simulator workers, `SimulatorMeshTextures.js`, previews including
browser build previews, and flight consumers. Use stored tones directly.
Replace equal-level averaging in `SimulatorTerrainTransitions.js` with
initialization from unchanged edges so simulator 2:1 transitions still work.
Test the simulator surface sampler too. Flight needs no transition patches.

For flight use shared stride buffers only on complete tiles. For sparse
tiles derive indices at the same level stride and omit coarse triangles
covering holes. Test strides 1, 2, 4 and 8, mirrored winding, shared world
positions at deep zoom and one common height transform across placements.
Use the drawn triangle diagonal, stride and validity for collision sampling.
Bilinear interpolation can disagree with the surface. Test a nonplanar
cell and ensure holes trigger the agreed fallback or no contact. Keep the
stored heights independent of relief direction and altitude.

### C8. Retire legacy recovery after acceptance

Shared publication, hashing and rejection now live in `Publication.js`.
Only v1 production registers the recovery routes and reports legacy counts.
The [local acceptance audit](mesh-production-operations.md#staged-v2-acceptance)
can retire migration on an isolated v2 store. Tests cover both lifecycle states,
including a restart. This does not certify other stores or deployed readers.

After the collection passes step 7 and production has switched, delete
`MigrationInput.js`, the v1 observation fallback, `allow_legacy`, the recovery
worker operation, `LegacyRecovery.js`, recovery scripts and routes, and legacy
reporting. Coordinate removal of the required `recovered` sync count with
the admin client. Retain the acceptance evidence and backups. Update SDK,
operator and flight docs and remove obsolete v1 contract tests at that time.

## Implementation audit, 2026-12-17

The following checks run on isolated fixtures with production still on v1.
Run `npm run test:terrain-cache` from the repository root for the staged
contracts and `npm run test:mesh-sync` for peer and owner integration.

| Step | What the regression tests check |
| --- | --- |
| C1 | Global-grid parity, masks, sparse contacts, stored tones, malformed files and signed zero across JSON transport |
| C2 | Full source hashes, mirrored aliases, bounded reads and quarantine across restarts and pass IDs |
| C3 | Activation snapshots, exact publication digests, pending ownership and conflicts in single and grouped transfers |
| C4 | Standalone cache content, worker and browser byte agreement, stored previews and conflicting upload retries |
| C5 | Repair eligibility after interruption, pause before rename, changed coverage, backoff and ownership |
| C6 | Original preservation, both layouts, replay across process exits and repeated corrections |
| C7 | Preview namespace and checksum, full flight profile, direct tones, stride-specific holes, winding and sampling |
| C8 | Independent seam comparisons, agreement of shared numerical sources, checkpoint evidence and explicit retirement |

Local acceptance requires source evidence from the current implementation.
Rerun C6 on older staged copies before auditing them. The local report cannot
establish cross-host convergence or prove that deployed readers served zero
stale files. Those checks remain part of the operation plan.

## Operation plan

### Lab priority — start v2 from numerical tiles

The first milestone is an audited level 3 on .98 that the simulator can
read. .182 participates as the idle voting member. Start with an empty
v2 store on each host. The inputs are numerical tiles and the current
flight mesh definition. Import no v1 meshes, inventory, jobs, ownership
grants or outbox entries. Leave old files alone. Their preservation,
reconciliation, backup, restore rehearsal and deletion are outside this work.

**P1 passed on listener 1.6.4 with 20 matching indexed centers.** Repeat the
[paired read-only check](mesh-m3-lab.md#p1-current-level-3-readiness)
before planning P2. The [P2 fresh-start workflow](mesh-m3-lab.md#p2-fresh-start)
has isolated tests and awaits supervised qualification. Keep the production
hold and v1 pause until an approved maintenance window. The original M3
migration path still requires historical survey and restore evidence.

#### Clean start on the installed images

Prefer a mesh-only operation for this lab outage. Defer general H4 release
alignment, Windows Node servicing and v1 recovery work. Do not run the
freeze-deployment preview or install its policy for this path. Those
controls protect a deployment that can replace the application and affect
shared storage. The mesh task needs neither a new database nor a new image.

**Feasibility evidence, not authorization.** Coordinator inspection
`1b504f77-9af8-482c-a951-8200eb7ea6bc` found both v1 owners paused and
idle, the same 20 indexed centers, no cold or invalid inputs, matching
numerical windows and generator output, and adequate space. The P1 verdict
was blocked by incompatible revisions. Recheck before use. The installed
v1 release is the checked seven-repository set
`6b95e6a51b7ce20275365f3e976060eddde1f5c5bf0d42a1dc28c22df3e0e4eb`
(root `2c26f224`). All six service revisions match the checked
`82e2c622` release. The root diff leaves the SDK, service launcher,
mesh launch module, Dockerfile and Compose configuration unchanged.
The older host tool lacks the exported inspect and armPair helpers used
by the newer worker. The installed 1.8.0 workflow still requires exact
revision alignment and separate mesh authority. The [mesh-only listener workflow](mesh-m3-lab.md#mesh-only-clean-start-on-the-installed-images)
in 1.10.0 uses the enrolled pair and a signed policy under HOLD. It awaits
lab qualification. Bind the application, images, tools and stable level-3
inputs to two matching readiness checks within five minutes. Require
separate time-limited Fracto-4 approvals for both P2 operations, assignment,
one job and audit. Recheck each agent session on every operation.
General deployment and migration checks remain in effect outside this scope.

1. **Qualify the existing application separately from the operator tools.**
   Bind the exact checked seven commits and the per-host running image IDs
   to a reviewed mesh-only plan. Verify the running and local sets on both
   hosts, the checked marker, each image record, mounts and routing. Require
   fresh source and generator proofs. Verify the operator tools against
   their own signed release. Reject unreviewed combinations and missing
   remote evidence. Do not broadly classify changes to deployment or mesh
   scripts as management-only.
2. **Provide the missing host functions with the reviewed tools.**
   Package the inspection, paired receipt and launch helpers independently
   from the installed checkout. Resolve the config directory from the
   enrolled checkout and verify its read-only container bind. Keep the
   installed application digest as the store and membership release.
   Rehearse preparation, activation, assignment and audit against the
   installed version, including P3's current exact-main check. Do not
   change the general release gate or grant arbitrary command access.
3. **Keep the two decisions separate.** Use the existing read-only fleet
   for evidence. Require explicit approval on Fracto-4 for this pair,
   operation and proof. Preparation may
   stop the owners and create vacant paused level-3 stores only. Preserve
   configuration, numerical tiles, index, database and v1 trees. Never
   reset a volume or overwrite a partial store. Activation needs a separate
   decision after both receipts agree. Keep both stopped on partial work.
   Keep the existing authorization rules for all other workflows.
4. **Prove isolation before generation.** Reject altered tools, stale
   evidence, changed images or input windows, active writers, occupied
   stores and mixed receipts in tests. Verify an interrupted run cannot
   silently resume or enable v2. After authorized activation, verify
   paused v2-only reads and writes, then follow P3 with .98 as the sole
   producer. If installed-image compatibility cannot be proved, stop and
   reconsider deployment separately.

#### P1 — Prove current level-3 readiness

Use the coordinator to collect and compare current evidence from both
agents in one run. Report each blocking condition and the affected host.

- Verify the enrolled pair, running images, compatible checked application
  revisions and v2 generator support. Keep listener-only changes separate
  from application changes.
- Confirm paused discovery, idle workers, no live transfers or leases,
  and isolation from v1 writers and sharing. Ignore inactive legacy backlog.
- Compare the actual indexed level-3 codes and numerical neighbor-window
  digests. Report gaps explicitly. The last check found 20 of 32 on each
  host. Require matching nonempty coverage and valid inputs for every
  included code. Never synthesize missing centers.
- Check space for this level, source cache growth, temporary work and
  reserve on the appropriate hosts. Do not budget for all future levels.
- Use current reads. If cache warming is required, report that separately
  and run it only under authorized preparation. A read-only check must
  leave the cache untouched. A stale or missing v1 survey is informational.

Bind the result to the pair, running builds, live source state and level.
Recheck before use. If the state changes, repeat the affected checks.
Test that missing legacy evidence and different v1 inventories are harmless,
while unequal codes, changed windows, active writers, incompatible builds
and insufficient space block preparation.

#### P2 — Start both stores empty and paused

After approval, quiesce both hosts and verify that the sources still
match P1 across shutdown. Reuse the M3 launcher, receipt exchange and
membership checks. Create only the level-3 target in separate empty v2
stores. Protect numerical data and configuration. Refuse to overwrite any
existing v2 store. Keep both stopped on partial initialization or arming
and report the exact completed steps. Never erase a store to retry.

Require explicit activation approval. Start both paused and verify fresh
identities, matching membership and coverage, no inherited grants, and
v2-only reads and writes before assigning work. Test interruption on
either host, changed inputs, an occupied destination and isolation from v1.
Expose only the required operations through the managed agents. Keep the
existing migration operations and their authorization checks separate.

#### P3 — Produce and accept level 3

Reuse the [level-3 production and audit steps](mesh-m3-lab.md#generate-only-level-3).
Assign .98 only, submit one bounded job and keep .182 idle. Verify the
accepted code set, numerical reconstruction, receipts, inventory and seams.
Confirm the simulator reads the generated v2 terrain from .98. Record gaps
and failures. An incomplete job or failed audit must not advance the target.

Then use the existing probe, admit, assign, begin and audit sequence for
one additional level at a time. Stop at a source mismatch or capacity limit.
Defer multiple producers, throughput tuning, expanded telemetry,
legacy cleanup and full-depth storage planning. None gates the first run.

#### Replicate the accepted level-3 flight

Use the [paired replication check](mesh-m3-lab.md#verify-level-3-replication)
after deploying the replication-capable application. The durable outbox on
.98 seeds previously validated roots and follows new publications. Keep .182
receive-only and both production queues paused during backfill. Compare all
indexed v2 bytes before relying on .182 for simulator reads. Replication does
not authorize a level change.

#### Automate consecutive levels

Follow the [paired production plan](mesh-automatic-production.md) for levels
4 and 5, early flight rendering, the level-6 index comparison and measured
worker scaling. Keep the current ceiling until the pair is ready.

### Legacy migration reference

The [migration preparation runbook](mesh-migration-preparation.md) and
the procedure below apply to preservation or correction of existing assets.
They are outside the lab fresh-start plan.

The [2026-12-12 baseline](mesh-production-baseline.md) recorded 131,088
indexed meshes, 113.6 GB compressed, 14,635 ready and 116,453 stale on the
development volume. The old 5–9 hour estimate assumed 0.15–0.25 seconds
per mesh on one lane. Schedule from measured end-to-end pilot throughput,
including cold reads, validation, replication and audit. The current server
serializes compute through one worker.

1. **Inventory and freeze.** Capture each server's `/mesh_inventory`, disk
   audit, free space, generation, index snapshot, assignments, targets and
   pause settings. Resolve ownership conflicts and list unique copies on
   non-owners. Pause sync and outbox delivery before the first switch.
   Stop new jobs, drain browser and local work and settle pending intents.
   Freeze coverage for the window. A running job in a different namespace
   fails on restart and targets default to levels 2–34 in a new namespace.
   Restore intended targets in paused state before permitting claims.
2. **Rehearse restore.** Preserve the original files in place for a fresh build,
   or snapshot them for in-place correction. Back up the marker, index,
   configuration and consistent
   SQLite state using an offline or SQLite-aware backup. Test restore with
   the previous build. Per-level backups are sufficient only with a tested
   way to restore the matching inventory and every changed level. Budget
   retained originals, temporary files, source cache growth and free-space
   reserve. Stop on insufficient space or failed restore.
3. **Pilot on an isolated development copy.** Include a small complete level
   and sparse, axis and deep-level samples. Run C6 twice, exercise restart,
   run the step 7 audit on the pilot, preview and fly across a seam with
   welding disabled. Record
   sizes, throughput, peak memory and disk, fetch/decode/upload times and
   frame stalls on a repeatable flight. Test peer receipt, conflict and
   cache refresh paths on two isolated stores before touching live files.
4. **Cut over together.** Deploy SDK, tiles services, readers and workers
   to all members in maintenance mode. Reject old peers and workers.
   Expect gaps until v2 files validate. Generate fresh meshes or run C6 on
   retained inputs by assigned level, prioritizing
   flight roots. The lab admin backfills levels 3–10 through mesh configuration.
   Verify all 32 canonical level-3 roots or explicitly report coverage gaps.
5. **Reconcile replicas.** Preserve and quarantine conflicting old replicas
   through the owner before transfer. Existing receive paths can refuse
   different bytes at an occupied path. Account for unique originals before
   clearing any path. Reconcile old outbox entries and sync sessions against
   current receipts, then run controlled sync and compare per-code digests.
   Hold unexpected conflicts for investigation.
6. **Resume under observation.** After the initial step 7 audit, restore target
   settings, sync and production with updated workers. Exercise a new build
   and a coverage change, verify convergence and repeat the affected audits.
   On a failed integrity gate stop publication and sync, preserve diagnostics,
   restore the matching snapshot and software across affected members and
   verify pre-window digests before reopening.
7. **Acceptance audit.** Independently enumerate expected pairs from the
   index and compare decoded files without welding. Report expected,
   compared, missing and mismatched edges and corners per level, including
   diagonal-only contacts and axis mirrors. Log codes, coordinate, validity
   and height bits on failure. Reconcile inventory, files, receipts and
   checkpoint totals. Require zero bit or validity mismatches, zero stale
   files served, no unresolved intents or conflicts and no unaccounted
   originals. Report missing coverage separately so skipped comparisons
   cannot pass as complete. Resolve holds and failures before declaring the
   collection migrated, removing equal-level welding permanently and C8.

The [initial inventory and budget](mesh-migration-preparation.md) need frozen
confirmation on each member. Full v2 performance remains to be measured.
See the [production operations
guide](mesh-production-operations.md) for existing drain and owner controls.
