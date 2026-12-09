# ADR-0004: Flight tile cache keeps level-3 root tiles resident

- **Status:** Accepted
- **Date:** 2026-11-24
- **Decided by:** thread `play-ui`, committed with the user
- **Affects:** `sdk/flight/TileCache.js`; fracto-ui flight rendering
- **Supersedes:** none
- **Sources:** LOG 2026-11-24 [play-ui] "Investigated black squares…" and "Fixed flight
  black squares: resident level-3 roots" (root `0517c56`, tag `milestone/flight-over-tiles-v8`)

## Context

Play flight showed black squares: with a 64-tile cache, a root tile could be
evicted while the view moved onto an uncached part of it, leaving that whole root
square unresolved. A simulation reproduced it in 211 of 361 frames.

## Decision

Level-3 roots load on demand but, once decoded, are never evicted (released only by
clear, destroy or source change) and sit outside the budget. The budget for deeper
tiles was raised from 64 to 96 (at most 128 tiles / 128 MiB in total).

## Options considered

- **Only raise the cache to 256 tiles** — rejected: still 98 bad frames in the simulation.
- **Deepest-first eviction or ancestor pinning** — not done (not requested); evicted
  mid-level tiles still fall back to a coarser parent.

## Consequences

Simulated bad frames went from 211/361 to 0/361. `get_stats().resident` reports the
pinned roots. Page load still shows black root squares until each root arrives.
