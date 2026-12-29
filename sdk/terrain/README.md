# Cached terrain tiles

## Operator lab block transfers

`BlockFrames.js` defines the negotiated v3-blocks-2 strip limits and the
compressed source cache. `ReplicaFrames.js` uses the length-prefixed format
to carry opaque gzip files between compatible Node services. Both preserve
the v3 mesh and window format. Window readers may await batched source pin
writes. Grouped installers must flush every collected parent directory
after rename and before committing observations. See
[T1–T4](../../docs/mesh-block-production.md) for the trusted lab scope.

## Profile-aware readers and measurement (G4)

Inventory summaries, heat maps and runtime plans expose the canonical profile.
Use `plan_profile(plan)` to check the boundary policy, `mesh_scope(plan)` for
decoded and GPU cache identity and `mesh_query(plan)` for generation-bound
file requests. The shared height policy alone cannot distinguish v2 from v3.
Both compact profiles render the stored tone bytes directly.

V3 readers default to 64 numerical tiles within a 64 MiB budget. Online
receive validation uses 128 entries and a 128 MiB limit per active snapshot. Supply
`expected_digest(code)` from the same immutable snapshot as `has(code)` to
avoid a second per-code digest ledger. The local v3 producer shares read-only
sample arrays with the compute worker. Online receive validation reuses
samples only within one snapshot. Independent audits read sources afresh.
See the [G4 measurements](../../docs/mesh-v3-g4.md) for methodology and limits.

## Staged v3 production and replication (G3)

For a separate test store, pass an explicit `root`, a `source_identity` with
`source_generation` and `terrain_profile: TERRAIN_MESH_PROFILE_V3`, and
`window_index: source_snapshot(generation, entries)` to `MeshInventoryStore`.
Use SQLite for production workers and the durable replication queue.
`SourceSnapshot.js` takes pairs of northern shortcode and lower-case SHA-256
of the UTF-8 numerical tile JSON, as hashed by `Window.js`. A Map is also
accepted and copied. Supply the complete admitted index for the generation.
A presence-only Set cannot establish freshness. The store marker binds the
root to the namespace. A different generation requires a separate root.

Publish a complete replacement snapshot with `await store.activate_index(next)`.
V3 derives the changes independently of any caller-supplied delta. Activation
checks each affected centre once, including reflected placements. Startup
checks every tracked window. The owner rebuilds stale windows through the
repair queue. Invalidating a receipt also supersedes pending deliveries.
A verified owner intent interrupted after rename can recover the receipt
and replay its delivery when the replication queue opens.

V3 uses work version 3, validation receipts version 3 and sync version 5.
Automatic v3 flight replication accepts a matching production peer receipt
after checking the compressed payload, compact format, profile, generation,
namespace and complete local 5x5 window identity. An indexed receiver learns
missing source digests only from its own numerical tiles. A missing or
contradictory input prevents publication. This path relies on the producer
for numerical correctness. Independent audits and new files from ordinary
sync still reconstruct the terrain. V2 keeps work version 2 and sync version 4.
Browser generation is testable offline. The v3 pilot accepts local workers
only. For a portability check, save the result of `window_source_json` from a
reader with `retain_json: true` outside any store, then run
`node scripts/build_mesh_v3.mjs work.json output.gz` from the workspace root.
The CLI verifies the work payload and exclusively creates a new file.
It does not publish a receipt or change inventory.

## Isolated v3 compact meshes (G2)

Use `create_window_reader_v3({source_generation, has, read_tile})` in
`Window.js` on one immutable snapshot. The returned reader resolves a
centre code to numerical tiles and metadata. Keep the profile namespace
and window SHA-256 together. A row-major 24-bit mask covers offsets
−2 through +2 on each axis, skipping the centre. The eight immediate
placements supply the v2 height halo. All placements contribute to tones.

`MeshV3.js` provides `pack_terrain_mesh_v3(window)`, `decode_terrain_bytes_v3(raw)`
and `decode_terrain_gzip_v3(compressed)`. Node callers can use
`encode_terrain_mesh_v3(window)` and `decode_terrain_mesh_v3(compressed)`
from `MeshV3Node.js` for canonical gzip and bounded inflation. Decoding
checks structure and internal identity. Use `validate_mesh_source_v3(raw, window)`
with a trusted window to verify source coverage and every payload byte.
V3 reserves up to 64 KiB for the header and keeps the 1,124,432-byte
aligned v2 payload. V3 requires the explicit store configuration above.

## Staged v3 tone calculation (G1)

[Mesh v3 plan](../../docs/mesh-v3-plan.md) defines the 5×5 blended palette. Use
`create_tone_window_reader_v3({source_generation, has, read_tile})` from
`Window.js` with a complete, immutable numerical index. Reuse the returned
reader and a `create_tone_builder_v3()` from `TonesV3.js` across the same
snapshot. `build(await read(short_code))` returns 65,536 row-major tone bytes.
Treat the cached input arrays as immutable. Replace the reader when the
snapshot changes. The staged window has no profile namespace or window
digest and cannot be published as a mesh. Existing v2 builders still use
their original eight-neighbor layout and palette.

## Staged v2 meshes

The default legacy profile is v1. The lab uses explicitly activated v2 stores.
Windowed stores reject v1 sharing and recovery. During migration, observation
can still classify old files as stale. After explicit [local retirement](../../docs/mesh-production-operations.md#staged-v2-acceptance),
old files are invalid and the SQLite inventory requires a windowed identity
on reopen. The compiled index exposes `codes()` for full acceptance scans.
Ordinary reads and repairs continue to require current window dependencies.

The following C1/C2 example builds and verifies a compact mesh in memory.
Use a complete immutable index snapshot and a reader for the same source
generation. Create a new window reader when either changes.

```js
import { create_window_reader } from "@fracto/sdk/terrain/Window.js";
import {
  pack_terrain_mesh_v2,
  validate_mesh_source_v2,
} from "@fracto/sdk/terrain/MeshV2.js";
import { derive_terrain_geometry_v2 } from "@fracto/sdk/terrain/GeometryV2.js";

const readWindow = create_window_reader({
  source_generation,
  has: (code) => indexedCodes.has(code),
  read_tile: (code, generation) => readNumericalTile(code, generation),
});
const sources = await readWindow(short_code);
const raw = pack_terrain_mesh_v2(sources);
const mesh = await validate_mesh_source_v2(raw, sources);
const { positions, uvs, indices } = derive_terrain_geometry_v2(mesh);
```

The reader accepts canonical northern codes at levels 2–34. It coalesces
concurrent reads, defaults to three active reads and caches 16 full tiles
in row-major typed arrays. Treat returned tiles as read-only. A digest per
code remains for the reader's lifetime to detect changed content on reread.
Only an explicit false from the synchronous membership lookup means absent.
Transient read errors reject the window and can be retried. A contradictory
digest quarantines that code for the lifetime of the reader.

`decode_terrain_bytes_v2` and `decode_terrain_gzip_v2` check structure and
internal consistency. Use `validate_mesh_source_v2` with raw bytes and a
trusted window for full verification. Hashing defaults to Web Crypto.
An optional `digest(bytes)` callback returning SHA-256 bytes can be passed
in reader options and as the final decoder or validator argument.
Run `node --test test/mesh_v2.test.js` from the workspace root.

### Staged inventory and sync

Use a separate test root. Providing `window_index` to `MeshInventoryStore`
selects the v2 namespace and upgrades that root's SQLite inventory to
schema 2. With no opt-in, production stays on v1 and existing schema 1
databases keep their schema. Numerical source generation must be immutable.

```js
const store = await new MeshInventoryStore({
  root: testRoot,
  backend: "sqlite",
  source_identity: { source_generation },
  window_index: indexedCodes,
}).initialize();
// Supply every added and removed code, or omit the second argument for a full scan.
const affected = await store.activate_index(nextCodes, changedCodes);
```

Supply a complete, immutable snapshot with synchronous `has(code)`.
`index_from_levels` in `Dependencies.js` adapts the compiled index after
all packets have loaded. Startup always checks every persisted v2 window.
Activation uses the owner queue, commits changed readiness and receipt
invalidation together, then exposes the new snapshot. Await activation
before using new coverage. The result lists changed inventory codes.
The owner records trusted centre and neighbour hashes by namespace in
the journal and SQLite. A contradictory hash quarantines the affected windows
and invalidates their receipts. A new pass ID, restart or coverage reset does
not clear a source conflict. Investigate the numerical input and use a new
generation for a source replacement. For a staged store built before source
tracking, rerun C6 before acceptance to populate the evidence.

For a pending v2 write pass the verified window fields and compressed
`sha256` to `store.begin(code, record)`. Recovery checks the exact target
digest. If a repair stopped before rename and the previous stale file is
intact, it returns to the repair queue. Publication must recheck `store.assert_window`
inside the same owner operation as replacement. A direct SDK read needs
`inventory: store.inventory` and `source_identity: store.source_identity`.

V2 sync uses protocol 4 and validator 2. A configured peer's receipt must
match the transferred bytes, window, namespace, generation and profile.
Untrusted transfers require reconstruction from the local numerical reader.
The production v1 writer cannot publish staged files. Run
`node --test servers/fracto-tiles-server/test/mesh_window_inventory.test.js` for both backends, recovery,
direct reads, activation races, sync and replication.

### Staged producers

For a standalone v2 build, pass the staged store's `source_identity`, a
`window_index` covering all available numerical tiles, and a `read_tile`
function to `cache_terrain_plan` with a separate cache root. Managed workers
ask the inventory owner for coverage and return their output to the owner
for a final coverage check and publication.

Browser generators advertise `work_version=2` on claim and automate requests.
A staged owner requires this capability. The worker checks the full profile,
reconstructs the slots from unique numerical tiles and verifies the leased
window hash. The owner rebuilds the raw mesh, compares it with the inflated
upload and applies the same gzip settings as local builds, including OS byte
255. Retry the original upload unchanged. Receipts identify it by
`submitted_sha256` and the replicated file by `sha256`.

Run `node --test servers/fracto-tiles-server/test/mesh_window_production.test.js` for the producer tests
and eight-lease diagnostics. Run `node scripts/check_mesh_window_bytes.mjs`
on each build host to check two in-memory fixtures against reference gzip
hashes. It reports Node and zlib versions and exits nonzero on drift.

### Staged repairs

The SQLite inventory tracks stale windows in `mesh_repairs` by namespace and
short code. Changes to the inventory and queue commit together. Restoring
the original coverage can make a file current again without a rewrite.
An index activation also discards cached target counts and scan cursors.

With staged v2 production enabled, the tiles service checks for work every
five seconds, even when no browser is connected. It selects up to 32 due
repairs at one assigned level, independent of region targets. The local
worker can start immediately. Interrupted jobs resume through the production
journal. Queue pause stops dispatch, and outstanding intents or sync ownership
block repair publication. A changed original must pass a fresh inventory
check before replacement.

Blocked repairs retry after 30 seconds, doubling up to one hour. The
`/mesh-production` response includes `repairs` with totals, assignments,
blocking state and up to 25 deferred codes with reasons and retry times.
The production panel shows these in Details. Older profiles and invalid
files remain visible in inventory for the migration audit. The producer
test suite covers repairs, restarts, stale leases and cache invalidation.

For an explicit maintenance pass, the staged service exposes
`production.migration.run({id, level, codes, audit})` internally.
`codes(after)` must yield a frozen set of assigned codes in ascending order
strictly after the cursor. Use a new pass ID for a new input set.
`audit(code, guard)` runs under the inventory owner and must be idempotent.
Pass the guard into publication and avoid nesting another owner operation.
The runner advances only after checking the validation receipt, window and
on-disk digest. Resume an interrupted pass with the same ID. This cursor
tracks scheduling progress. No pass starts automatically.

### Staged correction passes

Use the following internal API on isolated v2 stores with complete numerical
index snapshots, immutable source generation and idle inventory owners.
It writes files. Keep production on its existing store until cutover.

```js
const report = await production.migration.correct({ id: "pilot-01" });
const checkpoint = production.migration.checkpoint("pilot-01", "02");
```

The default owner is the calling staged `Production` instance. For a local
multi-store rehearsal, supply `owners` containing all participating instances
in the same namespace. The runner merges inventory rows, canonical disk
paths, earlier checkpoints and optional iterable `candidates` in SQLite.
It checks for exactly one assigned owner per level before writing. A code
found only on a replica is rebuilt on its owner and the replica is preserved.
The API does not connect to remote hosts.

Every pass rebuilds from numerical windows. The migration-only reader limits
inflated originals to 4 MiB and headers to 64 KiB. It compares raw samples,
including missing pairs, and the centre JSON digest separately. Per-level
totals in `report.levels` distinguish these outcomes.

- **Corrected** files had matching samples and source digest and needed new bytes.
- **Regenerated** files were absent, undecodable or mismatched.
- **Verified** files already matched the canonical owner encoding byte for byte.
- **Held** files need source data, a safe read or conflict resolution.
- **Failed** files encountered build or publication errors. Capacity failures
  stop the pass and expose partial counts on `error.report`.

Reuse the pass ID after journal replay. Checkpoints retain the original
digest (null for absence), source and window identity, intended digest,
outcome and published digest. Each retry checks current files and dependencies
again. Replacement requires a verified digest-named backup for an existing
file and a final original check before rename. A second pass with a new ID
should report only verified files once all issues are resolved.

Run `node --test servers/fracto-tiles-server/test/mesh_correction.test.js` from the workspace root.

### Staged readers

Simulator plans and stored preview jobs select v2 with
`boundary_policy: "neighbor-halo-v1"`. The decoder checks the full profile.
The v2 simulator derives positions, UVs and triangles from stored heights
and validity. It skips the legacy escape multiplier and equal-level welding.
Mixed levels still use 2:1 transition overlays. Simulator textures, saved
previews, browser build previews and flight use `terrain_pixels_v2` to
convert stored tones and signed patterns to RGBA without a histogram.

In the UI, `MeshFlightTerrain.js` exports `decode_flight_mesh(bytes, identity)`.
Supply the manifest namespace, short code and compressed SHA-256. Pass the
decoded mesh to the flight harness through its optional `terrain` prop or
the runtime API. For example, with an axis tile and its southern reflection,

```js
const mesh = await decode_flight_mesh(bytes, { namespace, short_code, sha256 });
runtime.set_terrain({
  placements: [{ mesh, stride: 4 }, { mesh, stride: 4, mirror_y: true }],
  side: "beneath",
  peak: 0.8,
});
const elevation = runtime.height_at(re, im);
```

Each level has one stride from 1, 2, 4 or 8. Complete grids share indices.
Sparse grids omit a triangle if any native vertex in its footprint is
invalid. Sampling follows the rendered diagonal and returns elevation in
flight altitudes, or null when no placement covers the point. Use
`runtime.set_relief("topside", 0.8)` to change the common display transform
and `runtime.set_terrain(null)` to restore the default reference grid.

Run `node --test servers/fracto-ui/test/mesh_window_readers.test.js` from
the workspace root for the staged reader and surface tests.

## Production mesh cache

Node terrain cache/worker paths emit opt-in mesh build/publication lifecycle records.
Worker records return through the owning service spool with the queued causal
context; no credentials or application identifiers are sent to the worker.
See root `docs/server-telemetry.md` for contracts and observation limits.

Worker records carry their capture timestamp through the owning service relay;
time spent waiting for the parent event loop does not shift their observed stage
timing. Correlation and owner instance sequence assignment remain in the service.

`Plan.js` selects a native tile level for a display region and lists indexed
short codes, mirrored instances and missing coverage. `Mesh.js` builds a
normalized 257×257 mesh from a 256×256 numerical source tile. `Cache.js` stores
versioned gzip-compressed binary attributes and a region assembly manifest.
`Worker.js` runs a cache job separately from the HTTP server.
`Paths.js` owns mesh path conventions and storage initialization. `Storage.js`
loads and validates a complete compressed file, optionally decoding its typed
attributes for runtime use. Importing these modules creates no directories.
`Inventory.js` provides the independent, in-memory mesh availability index used
as the foundation for heat-map queries. It performs no filesystem access.
`InventoryStore.reconcile()` optionally reports `on_progress({files_checked})`
while checking mesh files, allowing sync to poll progress without a long HTTP
request. The callback does not change validation or durable journal semantics.

Mesh X/Z coordinates span 0–1; Z runs from complex-plane top toward bottom.
Heights are normalized log1p(iteration)/log1p(1000000), capped at 1 and smoothed
with the radius-two Gaussian at 100%. Assembly must scale X/Z by tile width and
Y by the **whole navigator scope / 25**, not by each tile's width. Bounds and
mirrored placements come from the assembly manifest. Normals are omitted.

Edges currently clamp to local source samples, including the extra boundary
row/column. Build-time neighbor lookup remains deferred; the simulator welds
equal-level visible edges and corners, then stitches 2:1 coarse/fine boundaries
at render time using per-placement height and edge-coordinate overrides.
Stored files and their provisional boundary
policy remain unchanged. Missing indexed tiles and
failed reads are reported as gaps, never silently rendered as zero-height data.

Raw signed pattern IDs and Float64 iteration values accompany each mesh so a
later assembler can derive the existing view-dependent standard palette across
all visible tiles. Colors are not independently baked per tile.

The active tile directory determines the mesh root; arbitrary mesh-directory
overrides are not supported:

- Remote-cache mode: `FRACTO_TILE_DATA_DIR/meshes/`, default `tiles/meshes/`.
  Mirror the cache's four-character shortcode directories, including a full
  final group: `meshes/0123/0123/0123012301.gz`.
- Local-source mode: `FRACTO_TILE_SOURCE_DIR/meshes/`, mirroring source releases:
  `meshes/L10/0123012301.gz`.

Only quadtree shortcodes containing 0–3, length 2–34, are accepted. Mesh files
have the same names and directory layout as their corresponding numerical
tiles, beneath `meshes/`. Each file contains positions, UVs, triangle indices,
raw pattern IDs, raw iteration values, bounds, coordinate/height conventions,
source checksum, and the immutable build profile. No numerical tile read is
needed to load a stored mesh. Runtime palette calculation and coordinate/height
scaling still depend on the assembled view, as described above.

An identity hash inside each file binds the numerical `source_generation` and
build profile using canonical JSON. Index fingerprints/coverage, packet timestamps
and source storage mode do not affect mesh compatibility. Generation labels must
be immutable, nonempty ASCII letters/digits/dot/underscore/hyphen (up to 128
characters); the remote default is `remote-default`. Advance the generation when
numerical tile content changes. `Identity.js` owns this portable contract.
Changing the generation or profile replaces a mesh at the same shortcode path
on the next build;
stale identities are rejected by service retrieval. Assembly manifests live
under `meshes/manifests/<identity>/`. Older manifests must be regenerated after
source changes; they do not provide immutable historical mesh snapshots.

Headers use canonical JSON so freshly built and recovered copies of the same
mesh do not conflict merely because header properties were ordered differently.
The binary format is little-endian, with an 8-byte magic, a
uint32 JSON-header length and reserved uint32, an 8-byte-padded JSON header,
then 8-byte-aligned typed attributes described by byte offsets and lengths.
Gzip protects the complete payload; decoding validates offsets and counts.
Writes use temporary files followed by rename. Existing valid files are reused;
corrupt files are rebuilt. Region manifests store relative file paths and tile
bounds for later assembly. Source contents are hashed in every built tile;
remote source replacement requires a new numerical-source generation and
rebuilding affected meshes. Refreshing only index coverage does not invalidate them.

`Validation.js` validates each mesh against the current numerical tile: shortcode,
optional bounds/coordinate conventions, generation, immutable profile, source
SHA-256, and all rebuilt typed attributes/maximum height. A self-declared source
checksum alone is insufficient. Sharing calls this on both endpoints; ordinary
mesh reads remain source-free. Legacy files without a portable generation/header
can be retagged only after full validation; a declared different generation or
profile is never silently relabeled. Durable preservation/publication belongs to
the tiles service. Unavailable or differing source data leaves files excluded
until source access is restored or an explicit rebuild supplies correct geometry.

## Initialization and access

Run `npm run meshes:init` from the root with the same source environment as the
service. This creates `meshes/`, records schema/layout/encoding in
`.fracto-mesh-store.json`, and checks atomic writing, renaming, and reading.
Repeated runs are safe. The tiles service performs this check before listening,
and cache jobs repeat it before building. Failures are fatal to startup; there
is no fallback directory. Numerical tiles are never modified by initialization.
`FRACTO_TILE_MIN_FREE_BYTES` also protects mesh writes (default 1 GiB).

For remote-cache Docker deployments, the existing tile-data volume contains
both numerical tiles and the writable meshes subtree. Development keeps
`FRACTO_TILE_CACHE_READ_ONLY=true` to disable numerical cache writes while
allowing mesh writes. Recreate the development container after the mount change.

For local-source deployments, prepare the directory on the source host before
starting Compose, granting the service UID write/search permissions there:

```sh
npm run meshes:init -- --tiles-directory /path/to/tile-source --layout level
```

`compose.local-tiles.yaml` mounts the numerical source read-only and overlays
only that source's `meshes/` directory as writable at the matching container
path. `create_host_path: false` requires explicit preparation and prevents an
accidental empty directory on the wrong disk. The source volume must have
space for the meshes. Include this subtree in volume backup/restore plans.

Server-side consumers call `read_mesh_file(short_code, { source_identity })`
from `@fracto/sdk/terrain/Storage.js`; the result includes gzip bytes and typed
attributes. HTTP consumers use the authenticated tiles route
`GET /meshes/:short_code`. The response is a gzip asset rather than transparent
HTTP compression, allowing clients to retain/cache the complete binary file.

The former service-local terrain cache is not migrated or deleted automatically;
rerun its selected-entry build to populate the shared-volume store.

## Mesh availability inventory (step 1)

`MeshInventory` is available from `@fracto/sdk/terrain/Inventory.js`. Construct
it with the active source identity used by mesh storage. The current build
profile is included in the resulting namespace hash, matching file metadata.
The source identity is fixed for an inventory instance; a source change creates
a new instance and reclassifies loaded records against that identity.

The inventory accepts one explicit observation per exact shortcode:

```js
const inventory = new MeshInventory(source_identity);
inventory.upsert({
  short_code,
  namespace: decoded.metadata.namespace,
  compressed_bytes: compressed.length,
  sha256: compressed_file_checksum,
  status: "ready",
});
```

Only a caller that has validated a stored file may insert it as ready. Its
namespace must identify the file's source/profile, not be replaced with the
active namespace. A mismatched namespace is reported as `stale` automatically.
An unreadable/corrupt file may be recorded with `status: "invalid"`; unknown
namespace/checksum values may be null in that case. `stale` is derived, never
supplied as a validation status. Fields are allowlisted and validated; level and
bounds are always derived from the shortcode.

- `has(code)` tests indexed file presence, including stale/invalid observations.
- `has_ready(code)` tests current, validated availability.
- `get(code)` returns copied metadata and effective status, or null if absent.
- `remove(code)` removes the observation from exact and spatial lookups.
- `summary()` reports counts and compressed bytes overall and by level.
- `revision` changes on actual inserts, updates, or removals; repeated identical
  observations do not change it.
- `epoch` (reported as `inventory_epoch`) identifies this inventory's revision
  history. It survives snapshot reload. Rebuilding without a usable snapshot
  creates a new epoch so clients refresh even if the revision number repeats.

`tiles_in_scope(level, focal_point, scope, aspect_ratio, options)` returns copied
records with canonical bounds, ordered by left coordinate then descending top.
The inventory maintains independent columns per level and binary-searches
columns and rows. Sorted spatial arrays are built lazily and invalidated only
for the level that changed. Queries use positive-area intersections: touching
an edge alone does not count as coverage. Levels 2–34 are supported.

Queries include ready meshes only unless `include_unavailable: true` is set.
Upper-half-plane meshes also match reflected negative-imaginary views unless
`mirror_y: false` is set. Results contain each shortcode once, even for a view
crossing the real axis; bounds remain canonical so heat-map rasterization can
place both images. Explicit lower-half files are queried at their actual bounds.

Neither numerical tile coverage nor a parent/child mesh implies membership.
No numerical index, bailiwick manifest, directory scan, or mesh decode is used
for queries. Presence means the last indexed observation; it is not a live
filesystem check or proof of a hole-free terrain surface.

The tiles service now owns this inventory through `InventoryStore.js`, which
serializes filesystem observations and durable updates. `HeatMap.js` now
provides the mesh heat-map query and rasterization. The transforms page now
displays that map alongside its independently persisted navigator.

## Disk-backed inventory and paging

The tiles service selects `InventoryStore({backend:"sqlite"})`. `SqliteInventoryJournal`
stores records, file signatures, validation receipts, pending publications and
metadata in `inventory.sqlite` within the mesh volume. WAL with synchronous FULL
commits publishes each observation atomically. A 32 MiB page cache and keyset
queries bound retained memory. Per-level counters avoid full-record summary reads.
`inventory.page(after,limit)` returns at most 4,096 records; the sync protocol
uses at most 1,024. Large `snapshot()` calls throw; use pages or `entries()`.
Spatial queries use level/x indexes and preserve the existing inventory contract.

First startup streams legacy JSON arrays and replays journal events inside one
transaction, preserving epoch, revision and valid receipts. Duplicate records,
invalid metadata and sequence gaps roll back; initialization then reconciles mesh
files with untrusted metadata. Legacy files remain untouched as migration backups.
Never switch back to those stale files after new SQLite writes: rollback requires
rebuilding an inventory from current meshes. A corrupt SQLite database fails
startup explicitly; stop the owner and retain it for diagnosis before rebuilding.
SQLite files must be on storage supporting SQLite locking and fsync. Back up with
the owner stopped, including WAL files, or use a consistent SQLite backup.

New installations discover files with streaming directory walks and disk-backed
scan membership; warm startup loads no whole-record arrays. The journal backend
remains the SDK constructor default for compatibility tests and small callers.
Only the owning tiles service opens the persistent inventory; SQLite is local
mesh metadata storage and does not replace the application data service's SQL engine.
Protocol `SyncProtocol.js` supplies version 3 page/record validation and safe
integer counts. Its shared batch bounds are eight records and 16 MiB compressed
bytes; services advertise the optional `batch-v1` transfer capability. Metadata-only previews are O(stored meshes) indexed reads with
no file access or source reconstruction. Receipts eliminate repeated numerical
validation during transfer preparation; signatures and checksums detect file
modifications before publication. Numerical HTTPS downloads have a two-minute
abort deadline, releasing failed in-flight cache entries so later retries work.

## Legacy journal inventory lifecycle

`InventoryJournal.js` persists `inventory.json` and
`inventory.journal.ndjson` in the mesh root. The snapshot stores raw validation
states, file signatures, pending publication intents, sequence and revision.
It also retains source-validation receipts keyed by shortcode, exact compressed
SHA-256, source/profile namespace and validator version. Receipts are local
proof, never imported as inventory rows from another server. A successful one-time full numerical
source/geometry check appends and fsyncs a `validated` event before trusting it.
`is_validated()` checks proof against the current ready record;
`confirm_validation()` publishes proof through the owner queue. The internal
`confirm_validation_file()` variant requires that queue already be held.

Metadata-mode sharing previews read indexed rows only. Transfer preparation stats
the selected path, reuses unchanged signatures and receipts, and avoids gzip
decompression, numerical downloads and mesh reconstruction for trusted files.
Changed bytes, missing/corrupt files, pending
writes, a different generation/profile namespace, or a changed validator version
invalidate proof. Torn/unreadable journals discard proof conservatively. Existing
snapshots without receipts remain readable and validate once when copied;
previous checks from older code cannot be assumed to have persisted proof.
Source generation labels describe immutable numerical data: change the label
when the source contents change. No source re-fetch is used to discover silent
changes made under the same label.

Fresh builds send the published checksum in the worker/owner handshake; the
owner confirms matching stored bytes and persists proof immediately. Reusing an
older unverified file does not manufacture proof. Known-invalid inventory entries
force reconstruction on the next selected build instead of reusing their header.
Imported bytes earn local proof after full validation or the authenticated
`validated-peer-v1` path, followed by durable publication. That optional capability
uses `PeerValidation.js`: the sender emits `{version,short_code,sha256,bytes,
namespace,source_generation,profile}` only after checking actual file bytes against
its durable validation receipt. The receiver matches every field (validator
version included), checks the compressed SHA-256/length, bounded gzip format,
attribute layout/dimensions, shortcode and portable generation/profile identity.
It then persists its own receipt without downloading numerical tiles or rebuilding
geometry. Claims are assertions by configured authenticated peers, not signatures
or browser-controlled trust flags. Trust can propagate through configured peers.
Missing/incompatible claims or older peers retain full numerical validation.
Unverified/stale sender files must pass full validation/repair before any claim
is issued. Matching retries and sender reads reuse proof after a checksum check.
Journal records are appended and fsynced before memory is updated.
`append_many()` durably commits an ordered bounded group: one SQLite FULL/WAL
transaction or one journal append/fsync, retaining individual sequence numbers
and the existing event format. Receiver groups persist all write intents before
publishing files, then commit stable observations and validation receipts together
after all writes settle. A crash before the final commit leaves intents pending
for normal recovery; no receipt is created from the existence of a file alone.
`observation_event()` inspects stable bytes without publishing metadata; it is an
owner-queue-only helper for that final group commit. Independent file fsyncs remain
required. Capacity checks can reserve the complete group's compressed byte count.

Snapshot replacement uses a fsynced temporary file, atomic rename, and directory fsync
where the OS supports it. Snapshots publish before the journal is compacted;
replay ignores events already covered by the snapshot. Mesh file publication
uses the same durable replacement helper in `DurableFile.js`.

For fresh operator v3 meshes, `stage_file` prepares the private file before
queue admission. Wrap the operation in `store.stage` so shutdown waits for it.
Call `install` under the inventory owner after journaling intent and pass a
final destination guard. Always call `discard` in `finally` to clean up any
uninstalled file. The returned stamp permits reuse of validated metadata only
when the installed file still matches.

The service loads the snapshot and journal before listening, reclassifying file
identities against its current source/profile. Ordinary warm startup performs
no mesh-tree scan or decompression; only pending publication intents are
rechecked. No snapshot, corrupt metadata, a torn journal, or a sequence gap
triggers a full scan of the canonical mesh paths before the service becomes
ready. Initial startup thus discovers meshes built before inventory support.
Corrupt and incompatible files are invalid; valid older source identities are
stale. Corrupt snapshot recovery can start a new revision history if no valid
baseline survives; its new inventory epoch makes that reset observable to
clients. Legacy snapshots without an epoch receive one on load and persist it
at the startup checkpoint, without rescanning valid meshes. The mesh files
remain authoritative.

Before replacing a file, a construction worker waits for the service to journal
a `begin` intent. Existing availability is conservatively invalidated while
that file is pending. After atomic publication (or reuse), the worker waits for
the service to inspect and journal the stored bytes before reporting progress.
Worker completion, error, exit and timeout terminate the worker before recovering
pending intents and compacting the index. A crash before publication cannot
create a ready entry; a crash after publication is recovered from that file.
Inventory append failures stop further writes until restart/recovery instead
of allowing unsaved changes to appear as durable availability.

GET `/mesh_inventory` reports current summary counts and revision. POST
`/mesh_inventory/reconcile` performs an explicit full integrity reconciliation
and checkpoints the result. Both inherit tiles-service authentication and the
POST inherits mutation-origin checks. No machine paths or file error details
are returned. There is deliberately no second standalone index writer: use the
service route for external filesystem changes. Run only one tiles-service
inventory owner per mesh volume; multi-process/multi-host writers are unsupported.

Reconciliation ignores manifests, temporary files, symlinks, and files outside
the selected canonical path convention. It discovers additions, updates changed
or invalid files, and removes deleted files without modifying mesh data. It
skips active worker intents, which are finalized by the worker handshake or
failure recovery. SDK `reconcile()` normally checks size/inode/timestamps to
avoid decoding unchanged files; `{ force: true }` verifies all bytes. Ordinary
retrieval also observes the file, invalidating missing/corrupt entries and
discovering files absent from the index. Stable read-back checks guard against
atomic replacement races. Spatial queries remain entirely in memory.

External additions, deletions or edits are reconciled explicitly; a filesystem
watcher is not required or installed. A stored ready mesh can have geometry
holes: availability continues to describe the mesh file, not full surface
coverage.

## Mesh heat-map endpoint (step 3)

GET `/mesh_heat_map_buffer` accepts `width_px`, `focal_point_x`,
`focal_point_y`, `scope`, and optional `aspect_ratio` (default 1). It uses the
service-owned in-memory inventory only: no directory scans, mesh decompression,
numerical tile reads, or construction. The synchronous lookup/raster operation
returns one consistent inventory revision.
`TileCounts.js` also counts numerical tile availability from the service's
already-loaded compiled index, without reading tile files or allocating tile
records. It does not assume source columns/rows are sorted. Canonical counts
use the same positive-area and reflected-view rules as mesh queries.

The response includes:

- `heat_map_buffer[x][y]`: `[0, level]`, compatible with the existing SDK heat-map
  renderer. Level 0 means no ready mesh; levels 2–34 identify mesh resolution.
  The ordinary tile heat map's default level 4 is deliberately not used for
  uncovered mesh pixels.
- `coverage`: ascending rows of `{ level, tile_count, mesh_count, can_do,
  compressed_bytes, pixel_count }`. Tile count is the number of indexed
  numerical tiles intersecting the view; mesh count counts current ready meshes.
  Can do is exactly `tile_count - mesh_count`, without clamping. Levels with
  numerical tiles and zero meshes are included. Direct SDK consumers can omit
  the `count_tiles_in_scope` provider for mesh-only results; production injects
  the compiled tile index counter. Counts describe distinct canonical files intersecting
  the view. Pixel counts describe the final visible level after overlap; a mesh
  smaller than a pixel can contribute zero visible pixels. Mirrored instances
  do not double the mesh count or compressed size. Stale and invalid meshes
  are excluded. Tile-generation classifications are not included.
- `inventory_revision`, `inventory_epoch`, `namespace`, `width_px`, `height_px`,
  `uncovered_pixel_count`, and lookup/raster/total `timings_ms`.

Height is `round(width_px * aspect_ratio)` without truncating odd dimensions.
Samples are pixel centers with left/top inclusive and right/bottom exclusive
tile boundaries. Highest available level wins at each sample. Upper-half
meshes are also painted at their reflected negative-imaginary bounds, including
meshes touching the real axis. Explicit lower-half meshes paint at their own
bounds. Areas outside coverage remain level 0; no parent or child is inferred.

Validation rejects malformed, non-finite, unrepresentable, or oversized views
with 400. Each edge is limited to 2048 pixels, total pixels to 1,048,576, and
intersecting ready meshes to 100,000 across all levels. The inventory's optional
query `limit` stops collection before excess records are materialized. Exceeding
the mesh budget returns 422 rather than an incomplete map; other failures return
a generic 503. Successful responses use `Cache-Control: no-store` so inventory
changes can be seen without moving the navigator. The endpoint inherits existing
tile-service authentication.

## Lifecycle verification (step 5)

The lifecycle integration suite joins construction, persistence, retrieval,
reconciliation and heat-map HTTP responses in both storage layouts. It also
kills a separate process at durable publication boundaries. See
`test/MESH_LIFECYCLE.md` for the verification matrix and commands. Client refresh
identity is the combination of inventory epoch, source/profile namespace and
revision; a damaged snapshot rebuild must not leave a stationary view stale.

### Manual region transforms

TransformPlan.js selects missing, stale or invalid meshes from the compiled tile index at the clicked level in the captured navigator region. Canonical files are selected once for mirrored coverage. The supplied count must match current availability (HTTP 409 otherwise); the batch limit is 200,000 tiles. Region manifests describe the selected pending tiles and live under manifests/<namespace>/region-level-<level>-<regionhash>.json. Existing bailiwick plans retain their original format. Workers release each decoded source tile after processing to bound batch memory. Insufficient mesh capacity aborts immediately while retaining completed meshes.

Decode.js validates decompressed FTMESH01 bytes in both Node and browsers; Cache.js retains the bounded gzip decoder for server use. Profile.js contains the unchanged shared mesh profile. Mesh progress marks successful publications with mesh_ready; the queue exposes preview_short_code only after a mesh is durably indexed.

### Runtime terrain manifests

RuntimePlan.js chooses a single ready base mesh level for a navigator region and minimum resolution (2–5000 on the shorter axis). It prefers complete indexed coverage at the coarsest sufficient available level, then complete coarser coverage, then a partial candidate. Base mesh selection is capped at 256 canonical files; child-candidate metadata is additional, and mirrored placements share those files. Missing indexed files, unmet minimums, empty selections and actual native resolution are explicit. Manifest fields are allowlisted and include inventory epoch/namespace/revision and each file checksum. No storage reads or construction occur during planning. Palette.js combines raw pattern/iteration histograms across visible tile placements for consistent standard colors. FractoCanvasBuffer optionally accepts these shared tone maps; default rendering is unchanged. Decode.js also exposes bounded browser-native gzip decoding.

The runtime manifest reports limiting_reason as mesh_budget or availability when the requested minimum is unmet. The 256-file limit allows the 3500-sample overview to select level 5 instead of being forced down to level 4 by the former 64-file cap. Decoded-tile retention remains 64 entries; the active render can contain more files.

### One-level adaptive detail

Lod.js enumerates only complete ready child quartets for each physical base-tile placement. Runtime manifests include these candidates as refinements; no child assets are loaded by that endpoint. request_lod_plan includes base parents as fallbacks and deduplicates requested child files. resolve_lod_plan replaces only the selected physical placement when all four children loaded successfully, preserving mirrored parents elsewhere and retaining parents for failed quartets. The base selection still has its 256-file limit; up to eight local groups add at most 32 child files. Seam stitching remains deferred. Palette.js extends a fixed base-view tone mapping to finer-only iteration values by interpolation, so moving the camera does not recolor distant terrain or change the common scope/25 height scale.

`LevelAssignment.js` exports normalized exact level lists (2–34), protocol-1 mesh policy operation and member validation, opaque ID validation and controlled policy errors. These are shared contracts only; the tiles service owns policy persistence and admin owns peer exchanges. Legacy `check_division` remains available for compatibility, but new server-owned saves do not edit a pair.

`Membership.js` defines membership protocol 1, canonical public/admin addresses and bounded additive group proposals. It validates exact old membership, an unassigned candidate, unique identities/endpoints and disjoint level snapshots. It owns no credentials, enrollment state or service persistence.

`BrowserMesh.js` accepts an optional `digest(bytes)` SHA-256 callback returning digest bytes (or a promise). Its default uses Web Crypto; HTTP lab UIs can provide a browser-compatible implementation without changing source hashing, packing or geometry. The bundled SDK worker retains its default Web Crypto path.

Observed mesh workers receive a bounded shared capture gate with a generation,
absolute lease deadline and observation ID. A queued job keeps that gate even if
viewers disconnect before dispatch. The worker stops instrumentation when demand
ends or expires; a later window cannot inherit old worker context as a complete
trace. Business work and inventory messages continue independently of telemetry.

## Operator mesh blocks

BlockFrames.js defines the blocks/v1 binary envelope and signed window references. BlockSources retains compressed inputs within a byte budget. BrowserMesh.js inflates missing inputs and uses the same verified v3 reader and builder for both transports.

## Operator mesh blocks

BlockFrames.js defines the blocks/v1 binary envelope and signed window references. BlockSources retains compressed inputs within a byte budget. BrowserMesh.js inflates missing inputs and uses the same verified v3 reader and builder for both transports.
