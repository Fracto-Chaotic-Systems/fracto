# Mesh terrain flight plan

The feature-test harness renders a reference grid by default and accepts
[staged v2 terrain selections](../sdk/terrain/README.md#staged-readers).
The [acceptance audit](mesh-production-operations.md#staged-v2-acceptance)
checks stored v2 edges and corners before rendering. Flight readers continue
to reject incompatible meshes and use stored equal-level samples directly.
Retiring recovery on a store does not enable gameplay streaming or change the
production v1 profile.
Automatic selection, streaming and collision response remain pending.
The game play page stays unchanged until this mode is ready.

## Current implementation

The Games test page now implements the flight harness, one-level rendering and adaptive v2 selection through level 5. See [A3 field results](mesh-automatic-production.md#a3-field-results-2026-12-22) and the [renderer guide](../servers/fracto-ui/src/pages/games/meshflight/README.md). The two ready inventory plans supply the necessary refinements without a new API. The reference grid fills absent roots. Collision response, deeper streaming and promotion to Play remain future work. The original design and milestones follow.

## Goal

Fly over the cached terrain meshes instead of the flat plane. The play page
traces one ray per pixel on the CPU (worker) and looks tiles up per sample. The
new mode uploads meshes to the GPU once and lets the GPU draw every frame, so
frame cost no longer grows with the pixel count and the canvas can run at full
resolution.

Requirements from the request:

1. Terrain is visible at any altitude: mesh heights adapt in real time.
2. One user variable states where the highest peak sits relative to the
   horizon: exactly on it, or a number of degrees below or above.
3. Adjacent meshes of the same level match exactly along shared edges, in the
   stored files, with no real-time correction (ADR-0021).
4. Nearer terrain uses deeper levels, as the 2D render does. Different levels
   are not stitched for now.
5. The set of rendered meshes is recalculated often enough to keep the right
   detail during flight, and rarely when slow or still.
6. Rendering is optimized for frame rate.
7. The preferred view is the relief from beneath: low iteration counts are the
   peaks, high counts at the edges are chasms, interiors included (ADR-0020).
8. Collisions are detected and recovered from in the most direct way.

## What exists today (findings)

### Mesh definition

- `sdk/terrain/Geometry.js` builds one mesh from one 256×256 numerical tile:
  257×257 vertices, X/Z in 0..1 (Z runs from the tile's top to its bottom),
  height `log1p(iterations) / log1p(1000000)` capped at 1, then a 5×5 binomial
  blur. Unknown samples (no sample, pattern −1, negative iterations) get no
  triangles, so they are holes.
- The file (`Pack.js`, `FTMESH01`, gzip) carries positions, UVs, indices, the
  raw pattern and iteration arrays, and a header with `maximum_height`. About
  3.7 MB before gzip; 2.9 MB of that is positions, UVs and indices, which are a
  regular grid and can be derived from 66,049 heights.
- Tile samples are corner-anchored: sample `i` sits at `left + i·width/256`, so
  a tile's sample 256 is its right neighbour's sample 0. Tile width at level L
  is `2^(2−L)`; sample spacing is `2^(2−L)/256`.
- Access: `GET /meshes/:short_code` (whole gzip file, `Cache-Control:
  no-cache`, the server hashes the file on every read) and `GET /mesh_terrain`
  (one level for a navigator rectangle, at most 256 files, plus one-level child
  quartets). There is no bulk "which of these codes have a ready mesh" route
  like `/tile_availability` for numerical tiles.
- Coverage is partial. The 2026-12-12 baseline counted 14,635 ready and
  116,453 stale meshes; production has continued since. I could not query the
  running service from this session, so current counts per level are unknown.

### Adjacent meshes do not match today

The profile's boundary policy is `clamp-local-v1`: vertex row/column 256 reuses
the tile's own sample 255, and the blur is cut off at the tile edge. Both make
the shared edge differ from the neighbour's, which uses its own sample 0 and
its own cut-off blur.

Measured with the real builder on two adjacent level-5 tiles of escape counts
(left edges 0.25 and 0.375, top 0.625): 95 of 257 shared-edge vertices were
identical, mean difference 0.0023, maximum 0.026 of the normalized height.
With the horizon rule below, 0.026 is a visible step of a few percent of the
flight altitude.

So the index count of 257 is right, but the values on index 256 are not the
neighbour's. This is a mesh-definition problem, as you expected. The assets
simulator hides it by averaging both edges at render time
(`SimulatorTerrainEdges.js`, `SimulatorTerrainWelding.js`); that makes edges
agree but neither tile's edge is the true value.

An exact definition needs, for every tile, a halo of neighbour samples: two
columns/rows before index 0 and three from index 256 on (samples −2..258),
including the diagonal neighbours at corners. Tiles on the real axis take the
halo from their own mirrored rows. [mesh-correction-plan.md](mesh-correction-plan.md) fixes this in the stored files.

### Existing GPU terrain viewer

Assets → simulator (`src/pages/assets/Simulator*`) already draws cached meshes
with three.js: worker fetch/decode with an LRU (`SimulatorMesh.worker.js`),
shared-palette textures (`SimulatorMeshTextures.js`, SDK `Palette.js`), GPU
cache and placement with mirroring (`SimulatorMeshScene.js`), one-level camera
LOD (`SimulatorTerrainLod.js`), and a fly mode. It is built around one fixed
navigator rectangle: one base level, at most 256 files, heights fixed at
scope/25, flight confined to the rectangle. Those limits are why flight needs
its own selection and scaling; the worker, texture and scene code are the parts
to reuse.

### Existing flight

- State and dynamics (`flight/FlightState.js`, `FlightDynamics.js`,
  controllers, autopilot) are independent of the renderer and can be imported
  unchanged. Speed is proportional to altitude, so the craft never reaches the
  plane, and altitude may become extremely small.
- The camera is a 60° pinhole following heading/pitch/bank plus look offsets,
  with optional fish-eye and distance haze. Haze transmission is
  `exp(−density·(distance/altitude)²)`; at the default 25% almost nothing is
  visible beyond about 20 altitudes.
- Level rule in 2D: refine where two pixels share one tile sample, so detail
  settles near one sample per pixel. Level-3 roots stay resident (ADR-0004).

## Design

### Render space: divide everything by altitude

Positions are computed in double precision relative to the camera and divided
by the flight altitude `h` before they reach the GPU:

    x = (re − camera_re) / h
    z = (camera_im − im) / h
    camera at (0, 1, 0)

Every tile gets one small offset/scale pair per frame; vertices stay in their
0..1 tile coordinates. Float32 precision, near/far planes and fog are then the
same at altitude 1 and at altitude 1e-9, and nothing has to be rebuilt as the
craft climbs or descends.

### Relief from beneath (default view)

Stored heights `n` rise with the iteration count. Seen from beneath, the
low-count places come toward the viewer: the centres of the attached circular
nodes and of minibrot cores become rounded tips, and the high counts along the
edges recede into deep chasms. Interiors are part of the terrain and supply the
highest peaks.

The renderer draws this as the ground under the craft, with the elevation

    e = (n_deep − n) · k / (n_deep − n_tip)        (render units, eye at 1)

- `n_tip` is the lowest stored height in view (the peaks), `n_deep` the highest
  (the chasm floors, which lie on the complex plane, so indicated altitude is
  height above the chasm floors).
- Both are recomputed on each selection pass and eased over about 0.75 s so
  the ground does not jump when a tile enters or leaves. A minimum spread
  (0.02) stops flat regions being amplified into noise. Because boundary
  samples are thin spikes at the height cap, `n_deep` may need to be a high
  percentile instead of the strict maximum; that is tuned in step 2.
- Stored meshes are not changed by any of this. The flip and the scale are two
  uniforms, free per frame and identical for every tile, so matching edges
  stay matched.

The terrain is always below the craft, the right way up, with the map
orientation kept (heading north, east is to the right); there is no sense of
being upside-down. A persisted **relief side** setting flips the terrain:

- **beneath** (default): the formula above. Centres are rounded tips.
- **topside**: `e = (n − n_tip) · k / (n_deep − n_tip)`. Centres are craters
  and the edges of the set are ridges.

The flip is the sign and offset of the same two uniforms, so switching is
instant and loads nothing. The horizon variable and collisions apply to
whichever side is shown.

### The horizon variable

Setting `peak_horizon_deg` (proposed range −25°..+30°, default 0, persisted):

    k = 1 + ρ · tan(peak_horizon_deg)        ρ = 2 (reference distance in altitudes)

- 0°: `k = 1`. The highest peak is exactly as high as the craft, and anything
  at eye height projects onto the horizon whatever its distance.
- Negative: the highest peak is below eye height; you look down on the
  terrain. At −26.6° (`k = 0`) the terrain is flat, which is the present look.
- Positive: peaks rise above the horizon around you. +20° gives `k ≈ 1.73`.

Decided (ADR-0020): the angle is defined for a peak at the fixed reference
distance of two altitudes. It is exact at 0° for every distance; at other
angles a nearer or farther peak appears slightly off the stated angle.

### Collisions

Terrain elevation under the craft is `e(x, z) · h`, at most `k · h`.

- With `k ≤ 1` (0° or negative) no terrain is above the craft, and because the
  terrain scales with altitude the craft cannot reach it by descending.
  Collisions can then only be transient, while the statistics ease.
- With `k > 1` the peaks are above the craft. Climbing does not clear them,
  because the terrain grows with altitude: the places where `e > 1` are solid
  at every altitude. A collision is therefore a matter of horizontal position.

Detection: every simulation step, sample the elevation under the craft and
along the step's path from the finest drawn triangles on the CPU, with a
margin of a few percent of altitude. Match the active stride, diagonal and
validity mask. A point with no covering triangle has no contact.

Recovery, most direct: stop at the contact point and move the craft out along
the surface normal by the smallest distance that restores the margin. In
practice that is downhill, mostly sideways. Motion into the surface is removed
and the remainder slides along it, so the craft is not thrown back or reset.
Heading and attitude are kept. If the surface changes under a stationary craft
(a finer tile arrives, or the statistics move), the same ejection applies.

### Level selection (same idea as 2D, per tile instead of per pixel)

Walk the quadtree from the 32 level-3 roots. For a tile, compute how many
pixels one of its samples covers at the tile's nearest point:

    px_per_sample = (2^(2−L) / 256) / distance · viewport_height / (2·tan(fov/2))

Refine while `px_per_sample > τ` and the four children have ready meshes; skip
tiles outside the frustum or beyond the haze range. `τ = 1` reproduces the 2D
rule; it is the main quality/speed dial. Different enter/leave thresholds avoid
flicker. A parent stays drawn until its whole child quartet is on the GPU, then
the swap is atomic (as `sdk/terrain/Lod.js` does today).

Expected load at 720p: about 15–20 tiles per level in a 90° view and 5–6
levels inside the haze range, so roughly 100 tiles at `τ = 1` and 25 at `τ = 2`.

No stitching between levels. Level borders can show cracks; skirts are a cheap
later remedy if they bother.

Where no mesh is ready, the nearest ready ancestor is drawn. Where there is
none at all, a flat tile at floor height textured from the numerical tile keeps
the plane closed (the flight tile cache already provides those).

### Geometry on the GPU

- One shared 257×257 grid (X/Z and UV) and shared index buffers for strides 1,
  2, 4 and 8. Each tile uploads only its heights (264 KB) and a color texture.
- Stride is chosen per level ring, not per tile, so same-level neighbours
  always share the same vertices and stay exactly matched. Stride 4 is
  8,192 triangles per tile, under one million for 100 tiles, with per-pixel
  detail still coming from the 256×256 texture. Full resolution would be
  13 million.
- Tiles with holes derive indices from the stored validity mask at the same
  stride, omitting triangles whose footprints include missing vertices.
- Mirrored (southern) placements reuse northern heights and colors with
  flipped Z and reversed winding.

### Recalculating the set

Because speed is proportional to altitude, the time to cross the nearest tile
does not depend on altitude: about 1.2 s at 500 knots with `τ = 1`. A pass runs
when any of these has happened since the last pass, and never more often than
every 100 ms:

- moved more than 1/8 of the nearest tile's width,
- altitude changed by more than a factor 2^(1/4),
- view direction turned more than 5°,
- a requested mesh arrived, or the viewport/detail setting changed.

Still craft: no passes, except one refinement pass to a finer `τ` after it
comes to rest. Each pass also looks one to two seconds ahead along the
velocity so tiles are requested before they are needed. Requests are ordered
by time-to-need, limited to a few at once, and cancelled when no longer wanted.

### Frame-rate measures

- Per frame: update uniforms and per-tile offsets only. No allocation, no
  React updates, no buffer uploads outside selection passes.
- Uploads are budgeted per frame (a few milliseconds) so arrivals do not stall.
- A governor watches frame time and moves `τ` and the stride first, canvas
  resolution last. This replaces the play page's pixel-budget adaptation.
- While moving fast, `τ` is raised; detail returns when slowing down.
- Fetch, gzip and decode stay in a worker. Decoded and GPU caches are LRU with
  the level-3 roots resident.
- Likely the first real bottleneck is transport: at speed, several new tiles
  per second at about 1 MB gzip / 3.7 MB decoded each. Step 7 measures this
  before changing anything; the remedy is a compact flight payload (heights as
  16-bit, pattern, iteration: about 0.65 MB raw) and cacheable responses.
- Counters (frame time, draw calls, triangles, tiles per level, fetch/decode
  time, GPU bytes) are kept locally behind one reporting function so the
  telemetry interface can take them over when it is ready.

## Steps

Each step ends with something visible on the test page, unit tests for its pure
modules, and a README update. Steps 1–4 touch only `servers/fracto-ui` except
the route in step 3.

1. **Flight harness (built 2026-12-17, not yet seen running).** Canvas and three.js renderer on the test page with its
   own flight state, the existing controllers and dynamics, render-space
   camera, sky/horizon and an on-screen frame counter. Draw the flat plane as a
   reference grid. Done when the craft flies and the horizon behaves like the
   play page.
2. **One level of terrain with height adaptation.** Load the ready meshes of
   the coarsest available level through the existing worker path, draw them
   with the shared grid and per-tile heights, floor/peak statistics, the
   `peak_horizon_deg` control with a live readout of `k`, and the relief side
   setting. Done when changing
   altitude keeps the terrain visible and the control moves the peaks through
   the horizon.
3. **Level selection.** Pure selection module (quadtree walk, thresholds,
   hysteresis, frustum and haze range, quartet rule, ancestor and flat
   fallbacks) with tests. Needs a bulk mesh-availability route in the tiles
   service, modelled on `/tile_availability`. Done when near terrain is at
   deeper levels and the tile count stays near the estimate.
4. **Streaming and cadence.** Motion-driven passes, lookahead, prioritized
   and cancellable requests, upload budget, caches with resident roots. Done
   when a full autopilot circuit keeps correct detail without stalls.
5. **Collisions.** CPU height sampling under the craft, swept test per
   simulation step, ejection along the surface normal and sliding, with tests
   for both signs of the horizon angle. Done when flying into a peak at a
   positive angle slides around it and the craft is never inside terrain.
6. **Color and atmosphere.** Colors from the tones stored in version 2 meshes
   (ADR-0023: balanced over each tile and its eight neighbours), so no palette
   work at render time; until the collection is corrected, the simulator's
   shared-palette textures. Then haze as fog, night flight and fish-eye.
7. **Measure and tune.** Fixed benchmark flight (the autopilot figure-eight),
   counters, governor, then the compact payload and caching if transport is
   the limit. Compare frame rate with the play page on the same path.
8. **Promotion.** Dashboard, instruments, map and autopilot on top of the new
   canvas, a setting on the play page to choose the renderer, a decision
   record, then the swap.

## Mesh correction (ADR-0021)

Planned separately in [mesh-correction-plan.md](mesh-correction-plan.md): the
neighbour-halo mesh definition, the code changes and the migration of the
stored collection. Flight steps 1-4 work on today's meshes and show seams
until the collection is corrected; no runtime welding is added.

## Decisions (2026-12-17)

1. Horizon variable uses the fixed reference distance (ADR-0020).
2. Collisions are detected; recovery is the most direct one (ADR-0020).
3. All existing and future meshes match their neighbours exactly, with no
   real-time correction (ADR-0021).
4. The highest peaks include the interiors (ADR-0020).
5. The preferred view is from beneath (ADR-0020).
6. The terrain is below the craft, never overhead; a setting flips it to the
   topside, where centres are craters.
7. Step 1 (flight harness) started; mesh correction has its own plan.

## Related

- `sdk/terrain/README.md` (mesh format, inventory, runtime manifests)
- `servers/fracto-ui/src/pages/assets/README.md` (simulator)
- `servers/fracto-ui/src/pages/games/flight/FLIGHT_OVER_TILES.md` (2D flight)
- ADR-0004 (resident level-3 roots)
