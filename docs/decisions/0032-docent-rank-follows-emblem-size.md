# ADR-0032: A docent's rank follows the size of the emblem, and age follows rank

- **Status:** Superseded by ADR-0033 (2026-12-25)
- **Date:** 2026-12-25
- **Decided by:** user; one ladder per torch room, and who presides, by the docent-characters thread
- **Affects:** `skills/character-archetype/scripts/population.py`, asset-server `populations/docent/population.json`, ui `games/population/`, `game/` lore
- **Supersedes:** none (replaces the rule of the builder that whoever keeps an inline emblem is an elder)
- **Sources:** user, 2026-12-25; LOG 2026-12-25 "Docents ranked from youngest to oldest"

## Context

Ages were drawn at random, except that the keepers of emblems on the axis were elders, among them the keepers of the largest nodes (`W2-D1`, `W4-D1`).

The user: "In every World, the docents should be arranged from youngest to oldest, where the younger docents care for the larger, typically nodal emblems
while the elders attend the smaller inline and freeform minibrots. ... each individual should raise in the ranks within their torch room, as the elders retire."

## Decision

- **One ladder per torch room**, over all its rings: by magnitude, largest first. Rank 1 is the youngest. Of a mirrored pair, `a` is the younger. Every world
  (ring) is therefore in order too.
- **Age follows rank** in nearly even steps, from 0.53 to 0.95 of a life in every torch room.
- **Nothing else changes with rank:** looks belong to the docent; wrinkles, mane and lobes follow age as before.
- **Only keepers of inline minibrots preside.** The derived inline nodes (`D`) are large nodes and belong to the young.
- Places in the room and the order of play stay as they are. The page "docents" lists and shows a world by rank.

## Options considered

- **A ladder per world (ring):** every world would span a whole life, but a career could not lead through the torch room, and in World 3 an elder would keep an emblem as
  large as the ones that beginners keep in World 6.
- **Moving docents to other emblems instead of changing their ages:** the faces known by a code would have changed.

## Consequences

- Small inner worlds are young: World 2 is one docent, the youngest of its room; World 3 is three young ones. Outer worlds are older.
- If the selection of destinations changes, ranks and ages change with it when `population.py` runs.
- Ages set in the app's reviews are kept and can break the order. There are none yet.

## Revisit when

The user settles who presides (LORE, Q45), or wants a world to show all ages.
