# ADR-0022: Mesh version 2 is compact; one migration treats every mesh alike

- **Status:** Accepted
- **Date:** 2026-12-17
- **Decided by:** user with thread `mesh-flight`
- **Affects:** `sdk/terrain` format and readers, tiles mesh production, lab operations, every stored mesh
- **Supersedes:** none (ends the "legacy" mesh distinction once the migration is complete)
- **Sources:** LOG 2026-12-17 [mesh-flight] "Mesh correction decisions"; `docs/mesh-correction-plan.md`; ADR-0021

## Context

ADR-0021 requires every stored mesh to be rewritten so that neighbours match.
Four choices about that rewrite were open. Mesh storage has so far been spent
freely in exchange for runtime performance, so a smaller format is only wanted
if it also performs better.

Measured with the real builder and Node gzip level 6 on two synthetic tiles
(a level-5 boundary tile and a level-9 tile near −0.75 + 0.1i): the version 1
file is 3.68 MB raw and 0.90–0.97 MB gzipped; heights, patterns and iterations
alone are 1.05 MB raw and 0.15–0.23 MB gzipped. Decompression takes 7–9 ms
against 1–1.4 ms, compression 46–48 ms against 7–10 ms. Renderers that share
one grid upload 0.26 MB of heights per tile instead of positions, UVs and
indices.

## Decision

1. **Compact format.** Version 2 stores heights, patterns and iterations.
   X/Z, UVs and triangle indices are derived from the grid and the validity
   rules by the reader. Accepted because it is a runtime gain, not for the
   storage saving.
2. **Maintenance window.** Version 1 does not stay readable beside version 2;
   gaps in the simulator and previews during migration are accepted.
3. **Servers keep their per-level duties.** Each lab server migrates and
   produces the levels it is assigned. The lab admin backfills levels 3–10
   through the mesh configuration interface.
4. **One treatment for all meshes.** Stale meshes are handled like the others:
   audited for correctness and regenerated where necessary. After the
   migration there is no "legacy" category.

## Options considered

- **Keep full geometry in the file** — rejected: larger to move and decode,
  and the planned renderers do not use the stored grid arrays.
- **Read both versions during migration** — rejected by the user in favour of
  a window.
- **Finish the legacy recovery before migrating** — rejected by the user; the
  migration's audit covers those meshes.

## Consequences

- Every reader changes with the format: simulator worker, mesh preview,
  validation, sync checks.
- The legacy recovery code paths and the stale/legacy reporting can be removed
  after the migration audit.
- Levels 3–10 depend on an operator action in the mesh configuration interface.
