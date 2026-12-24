# ADR-0030: One code names a torch room and everything of it

- **Status:** Accepted
- **Date:** 2026-12-24
- **Decided by:** user; the treatment of `D` and of the world number by the docent-characters thread
- **Affects:** `sdk/game/RoomCodes.js`, `sdk/game/WorldLayouts.js`, `game/worlds/`, ui `games/layouts/` and `games/population/`, asset-server
  `populations/`, every name given to an asset, destination or flight plan of a torch room
- **Supersedes:** the prime marks (N1, N1') of the layouts
- **Sources:** user, 2026-12-24: "Each torch room, emblem, docent, transport craft destination, and their associated assets should be referred to by an
  encoded name as follows: `W{world_num}-N{node_index}a` ... The 'a' stands for above, and 'b' should stand for below. 'F' and 'I' still work to
  indicate freeform and inline using this system. So the second node from World 5 below the axis would be designated 'W5-N2b'."

## Decision

- **`W5-N2b`:** world, kind, count within the world, side. N node, F freeform, I inline. `a` is above the real axis (positive i), `b` below.
- **The world is the ring's own number**, octaves included, as on the pages: the outer ring of torch 5's room is World 10, `W10-N2b`. This makes every
  code unique; torch 5 alone would not. The torch follows from the number.
- **What stands on the axis has no last letter:** `W5-I1`.
- **`D` stays** for the four derived inline nodes (`W2-D1`, `W4-D1`, `W8-D1`, `W16-D1`), because `W4-I1` already names another room. Open to the user's change.
- **The code is the name** of the emblem, the docent (`id` in the population), and the destination (`id`). Files begin with it in lower case: `w5-n2b-...`
- The catalogue name of the pattern (`N5-CP1.3210210`) stays as it is: it names a place in the set, and a mirrored pair shares it.
- Codes are made and read only with `RoomCodes.js`. Inside a drawing whose world is written beside it, the short label (`N2b`) is enough.

## Options considered

- **The torch instead of the ring's number:** two rooms would share a code wherever a torch room has more than one ring.
- **Counting the derived nodes among I or N:** would renumber rooms that already have a label.

## Consequences

- Docents are called by code instead of `docent-w05-14`. Nobody had been reviewed yet, so no reviews had to be moved.
- Remembered selections with the old labels are still understood (`label_of_old`).
- Codes count by order of play. If the selection of destinations changes, a code can come to mean another room; assets named by code must then be checked.
- World 1 itself, the home base, has no emblem and is called `W1`.
