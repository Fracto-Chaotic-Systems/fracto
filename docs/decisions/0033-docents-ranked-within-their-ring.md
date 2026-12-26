# ADR-0033: Docents are ranked, and aged, within their own ring

- **Status:** Accepted
- **Date:** 2026-12-25
- **Decided by:** user
- **Affects:** `skills/character-archetype/scripts/population.py`, asset-server `populations/docent/population.json`, ui `games/population/`, `game/` lore
- **Supersedes:** ADR-0032
- **Sources:** user, 2026-12-25: "the young-to-old progression is for every torch, not for every World. So Torch 5 has a lineup by age, and Torch 10, the lineup behind them for that
  World, has its own age step-ups"; and: "it makes more sense for the younger docents to be on the right side, which corresponds to the basic progression of the
  layouts from right to left for large to small emblems". LOG 2026-12-25 "Every ring has its own ladder"

## Context

ADR-0032 ranked all docents of a room on one ladder over its rings. The user means one ladder for each ring.

## Decision

- **One ladder per ring** (5 and 10 have one each), by magnitude, largest first. Rank 1 is the youngest. Of a mirrored pair, `a` is the younger.
- **Age follows rank** in nearly even steps from 0.53 to 0.95 of a life, in every ring. Nothing else changes with rank.
- **Lineups run from right to left**, youngest at the right.
- **Only keepers of inline minibrots preside**, not those of the derived inline nodes (`D`).
- Places in the room and the order of play stay as they are.

## Options considered

- **One ladder per room** (ADR-0032): made inner rings all young and outer rings old; not what the user meant.

## Consequences

- Every ring shows a whole life, from young to old. World 2 has one docent, who is young.
- Between rings, docents of the same age keep emblems of different sizes.
- Ranks and ages change when the selection of destinations changes and `population.py` runs.
- Ages set in the app's reviews are kept and can break the order. There are none yet.
