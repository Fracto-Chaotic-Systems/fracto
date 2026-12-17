# Mesh correction plan: stored meshes that match their neighbours

Status: decisions taken 2026-12-17 (thread `mesh-flight`), implementation not
started. Implements [ADR-0021](decisions/0021-mesh-edges-match-neighbours.md)
[ADR-0022](decisions/0022-mesh-version-2-format-and-migration.md) and
[ADR-0023](decisions/0023-mesh-tone-from-surrounding-tiles.md): every existing and
future mesh matches its same-level neighbours exactly in the stored file, so no
edge processing happens at render time. Nothing here is built yet. The flight
work is planned separately in [mesh-flight-plan.md](mesh-flight-plan.md).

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

Special sides:

- **Real axis.** Only upper-half tiles are stored and no tile has a sample at
  exactly im = 0. For a tile whose bottom edge is the axis, rows 257 and 258
  are its own rows 255 and 254 (conjugate symmetry) and row 256 repeats row
  255. The mirrored placement is the same file flipped, so it matches itself.
- **No neighbour tile** (not in the numerical index, or beyond ±2): that side
  clamps as in version 1. There is no neighbour mesh to match. If the tile is
  indexed later, the adjoining meshes become stale (below).
- **Different levels** are out of scope; those borders stay unstitched.

Identity. The mesh header records which of the eight neighbours supplied a
halo and a digest of the halo samples, beside the existing source digest.
Validation rebuilds from tile plus halo. The header also gains
`minimum_height` (flight statistics need it). The profile change alters the
mesh namespace, so every version 1 file is recognised as stale by the existing
rules without any relabelling.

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

The file stores heights (257×257 Float32), patterns, iterations, tones
(256×256 bytes, 64 KB) and the header. X/Z, UVs and triangle indices are no longer stored: they follow from
the grid, and triangles from the validity rule, so one shared SDK function
derives them for any reader that wants full geometry.

Measured on two synthetic tiles with the real builder (Node gzip level 6):

| | Version 1 | Compact |
| --- | ---: | ---: |
| Raw bytes | 3.68 MB | 1.05 MB |
| Gzipped | 0.90–0.97 MB | 0.15–0.23 MB |
| Decompress | 7–9 ms | 1–1.4 ms |
| Compress | 46–48 ms | 7–10 ms |

This is the runtime reason for the change: less to transfer and decode per
tile during flight, and 0.26 MB of heights per tile on the GPU with one shared
grid. Compression was also the largest cost of building a mesh, so production
and the migration get faster.

## Code plan

C1. **Geometry and profile (`sdk/terrain`).** `build_terrain_geometry(tile,
    halo)` on the extended grid; `Profile.js` version 2; `Pack.js`/`Decode.js`
    for the compact format and new header fields, plus the shared function
    that derives X/Z, UVs and indices from a decoded mesh. Tests: bit equality along shared edges for tile pairs in
    both directions, four tiles at a corner, sparse tiles with holes on the
    edge, real-axis tiles, absent neighbours, and unchanged interior values
    (only vertices within two of an edge may differ from version 1). Tone
    tests: the nine-tile window, mirrored and absent neighbours, and agreement
    with `get_greys_map` when the window is used as one 2D frame.
C2. **Halo assembly.** One SDK function builds the halo for a short code from
    a tile reader, used by every builder so the rule exists once. It reports
    the neighbour mask and digest.
C3. **Validation and identity.** `Validation.js` takes the halo;
    `PeerValidation.js` and `SyncProtocol.js` carry the new identity. The
    inventory record gains the neighbour mask so discovery can compare it with
    the numerical index without opening files (SQLite schema step).
C4. **Builders.** Tiles `Compute.js`, SDK `Cache.js`/`Worker.js` and the
    browser worker (`BrowserMesh.js`, the `/mesh-work/:token/source` response,
    `MeshGenerator.js` profile check) receive tile plus halo. The work
    protocol version is raised and older browser workers are refused.
C5. **Staleness from new neighbours.** When the numerical index gains a tile,
    discovery queues the up to eight adjoining ready meshes whose recorded
    mask lacks it.
C6. **Audit-and-correct operation.** One operation for every existing mesh,
    whatever its old status: read the file, check its raw pattern and
    iteration arrays against the numerical tile where the tile is available,
    then write version 2 from those arrays plus the halo. If the check fails
    or the file is unreadable, regenerate the mesh from the numerical tile.
    Publication goes through the inventory owner with the existing
    pending-intent and atomic replace path. Halo samples come from the
    neighbours' numerical tiles, or from the raw arrays inside the
    neighbours' mesh files when a tile is not cached locally.
C7. **Readers.** The assets simulator worker and mesh preview decode version 2,
    derive the grid arrays and color from the stored tones instead of the
    view-dependent palette (`Palette.js`); the simulator's equal-level welding is removed
    once the collection is migrated (its 2:1 level stitching stays).
C8. **Remove the legacy distinction.** After the migration audit, delete the
    legacy recovery paths (`LegacyRecovery.js`, `allow_legacy` validation,
    recovery scripts and their reporting).

C1 and C2 are self-contained and testable before anything else changes. The
profile switch (C3 onward) is the point of no return for a server: from then
on its version 1 meshes are stale.

## Operation plan

Facts from the 2026-12-12 baseline (`mesh-production-baseline.md`): 131,088
indexed meshes, 113.6 GB compressed, 14,635 ready and 116,453 stale on the
development volume. Benchmarks in `browser-mesh-workers.md` give about 12 ms to
build and 50–95 ms to pack and gzip one mesh. Reading, neighbour lookups and
durable writes come on top, so expect very roughly 0.15–0.25 s per mesh on one
CPU lane: 5 to 9 hours for the whole collection, less with several lanes, and less
again with the compact format's cheaper compression. This is an estimate from
those benchmarks, not a measurement.

O1. **Inventory first.** Read current counts per level and status from each
    lab server's `/mesh_inventory`, and free disk space. I could not reach the
    running services from this session.
O2. **Backup.** A restorable snapshot of the mesh store (or at least of one
    pilot level) before any server switches profile.
O3. **Pilot.** On the development server, with production paused: deploy the
    version 2 code, upgrade one small level, then check (a) bit equality of
    every shared edge at that level with a read-only audit script, (b) the
    simulator with welding disabled, (c) measured seconds per mesh and peak
    disk use.
O4. **Migration.** Every server keeps its per-level duties: it runs the
    audit-and-correct pass over the levels it is assigned, resumably, skipping
    files already at version 2, and reports corrected / regenerated / failed
    counts. Formerly stale meshes go through the same pass.
O5. **Order across the lab.** Pause mesh sync, update all three servers to the
    version 2 code inside the maintenance window, run O4 on each, then resume
    sync. Levels 3-10 are backfilled by the lab admin through the mesh
    configuration interface.
O6. **Resume production** on version 2, with browser workers updated.
O7. **Audit.** Run the edge audit over the whole collection and record the
    result; then remove the simulator welding (C7) and the legacy paths (C8).

During the window a server's not-yet-corrected meshes are unavailable, so the
simulator and mesh previews show gaps for those levels until they are done.

## Decisions (2026-12-17, ADR-0022)

1. Version 2 is compact, because it is a runtime gain (figures above).
2. Maintenance window; version 1 is not kept readable.
3. Servers keep their existing per-level duties; the lab admin backfills
   levels 3-10 through the mesh configuration interface.
4. Stale meshes get the same treatment as all others: audit for correctness,
   regenerate if necessary. The "legacy" distinction goes away afterwards.

Still open: whether a full backup of the 113 GB store is practical before the
window, or a per-level backup is enough (O2).

## Not verified yet

- How `Production.js`, `MeshTargets.js` and the sync handlers react to a
  profile change in detail; C3–C5 need a full read of those before estimates.
- Whether gzip output for the same mesh is identical on every server (sync
  compares compressed digests).
- Current inventory numbers; all figures above are from 2026-12-12.
