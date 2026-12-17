# ADR-0021: Stored meshes match their neighbours exactly; no runtime edge correction

- **Status:** Accepted
- **Date:** 2026-12-17
- **Decided by:** user with thread `mesh-flight`
- **Affects:** `sdk/terrain` (profile, geometry, validation, decode), tiles mesh production and browser mesh workers, mesh sync, every stored mesh, simulator welding
- **Supersedes:** none (replaces the provisional `clamp-local-v1` boundary policy described in `sdk/terrain/README.md`)
- **Sources:** LOG 2026-12-17 [mesh-flight] "Feature tests page and mesh terrain flight plan" (measurement) and "Decisions on the mesh flight plan"; `docs/mesh-flight-plan.md`

## Context

A mesh has 257×257 vertices so that its last row and column coincide with the
neighbour's first. Under profile version 1 (`clamp-local-v1`) vertex 256 reuses
the tile's own sample 255 and the smoothing stops at the tile edge. Measured on
two adjacent level-5 tiles: 95 of 257 shared-edge vertices identical, maximum
difference 0.026 of normalized height. The assets simulator hides this by
averaging edges at render time.

## Decision

All existing and future meshes are corrected so that same-level neighbours have
identical values on shared edges and corners. The stored file is correct by
itself: no welding, averaging or re-derivation at render time.

## Options considered

- **Correct edges in the browser at load time from the raw arrays each mesh
  carries** — rejected by the user: it is real-time processing, and it is only
  exact where both tiles happen to be loaded.
- **Keep runtime averaging (simulator welding)** — rejected: edges agree but
  are not the true values, and every consumer has to repeat it.

## Consequences

- A new mesh profile version whose builder takes a halo of neighbour samples.
  Every stored mesh has to be rebuilt or patched; the plan's mesh correction
  track covers definition, production protocol and migration.
- A mesh now depends on its neighbours' numerical tiles. A neighbour tile added
  later makes the adjoining meshes stale.
- Readers have to accept both profile versions until the collection is migrated.
- Different-level borders are not covered; they stay unstitched for now.
