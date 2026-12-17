# ADR-0023: Stored mesh tones are balanced over the tile and its eight neighbours

- **Status:** Accepted
- **Date:** 2026-12-17
- **Decided by:** user with thread `mesh-flight`
- **Affects:** `sdk/terrain` mesh format and builder, tiles mesh production, simulator and flight coloring, every stored mesh
- **Supersedes:** none (replaces the view-dependent shared palette of `sdk/terrain/Palette.js` for stored meshes once version 2 is in use)
- **Sources:** LOG 2026-12-17 [mesh-flight] "Stored tone from surrounding tiles"; `docs/mesh-correction-plan.md`; ADR-0021, ADR-0022

## Context

2D images balance light and dark over the iteration counts of all pixels in
the frame (`FractoColors.get_greys_map`). A single tile has too small a sample
for that: its gradient is set by its own pixels and can differ sharply from
the adjacent tile's, so tile borders show as tone steps in 3D.

## Decision

The light/dark tone of every sample in a stored mesh is determined from the
iteration counts of the tile together with its eight surrounding same-level
tiles. Faint lines where the gradients change are accepted; they are less
pronounced than with per-tile tones.

## Options considered

- **Per-tile tones** — rejected: the sample is too small and adjacent tiles
  get visibly different gradients.
- **View-dependent tones computed at render time over all visible tiles**
  (today's simulator) — not chosen for stored meshes: it is render-time work
  and changes as the view moves.

## Consequences

- A mesh depends on the complete content of its eight neighbours, not only on
  a border of samples. A neighbour tile added later makes it stale.
- Tones are fixed per level. A tile and its parent or children are balanced
  over areas of different size, so tone can shift where levels meet and when a
  tile refines.
- Stored tones make coloring a lookup at render time.
