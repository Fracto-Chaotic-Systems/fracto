# ADR-0034: A room of characters is drawn within a budget of triangles

- **Status:** Accepted
- **Date:** 2026-12-26
- **Decided by:** user (budget, nearest finest); Claude (levels, sharing rule, numbers)
- **Affects:** ui `games/population/` (`CrowdDetail.js`, `KitDetail.js`, `KitSimplify.js`), `games/pedestal/`, later the torch rooms
- **Supersedes:** none
- **Sources:** user, 2026-12-26: "design a way to manage the overall triangle count to a budget that is appropriate to the capabilities of the device ... the more distant characters in rough detail,
  and the closest with the best possible detail, with that particular budget as a target. This is the same approach that is being used in the flight simulation over 3D meshes". LOG 2026-12-26 "A budget of triangles";
  user, later that day: "always give priority resolution to the closest triangles, since the eye will always be directed there"; and the purpose: "to be able to specify as much detail as we like in the 3D models", and
  "modulate the rendered details by distance". LOG 2026-12-26 "The closest first, and no more than fits the pixels"

## Context

A docent has 138-159k triangles, so a full room of 33 has about 4.9 million. Most of them are far smaller than a pixel.

## Decision

- **Models may be as fine as wanted.** What is drawn of them is decided by distance, never by taking detail out of the model.
- **One budget for the whole picture**, scenery included. The closest character is served first, up to all that can be seen of it; the others by the error left on the screen, weighed by nearness. When the budget
  runs short, nobody has more detail than somebody nearer.
- **No more than fits the pixels:** two triangles for each pixel a character covers, since half of them face away. So the budget is a ceiling, not a sum to spend.
- **Five levels per character**, 150k to 3.5k triangles, made in the browser once per kit by drawing edges together onto vertices that exist. The rough levels are fixed numbers of triangles, not shares of the model. A level is only a list of triangles: genes, joints,
  face shapes and shaders do not know about it. Head hair has fewer, wider strands; the swatch keeps all of its strands.
- **The device decides the budget.** A guess at first, then the frame time: down a quarter when frames stay above 18 ms, up a quarter when they stay below 17 ms and more would be of use, more slowly after a failed try.
  Between 150k and 3M. If going down does not help, triangles are not what is slow and the detail comes back.
- **A fixed budget, or full detail, can be chosen** on the docents page.

## Options considered

- **The mesh flight's scheme as it is:** pixels on the screen decide the level, and the governor switches whole tiers. It has no number of triangles to aim at. Its pixel measure, its slack against flicker and its timing rules are used here.
- **Levels made in Blender, stored with the kit:** no work in the browser, but each kit build would have to make them, and they would be more to download. Can still be done if 2-3 seconds are too long on phones.
- **A library (meshoptimizer):** faster, but one more dependency.
- **Pictures in place of far figures:** cheapest of all, but they move and are lit one by one; not needed at these numbers.

- **Sorting triangles by pixel every frame, and keeping one at random** (user's idea): every triangle must be placed on the screen to know its pixel, which is most of the cost, and a random one may be at the back. Its aim,
  one triangle for a pixel, became the cap above; hair is thinned by chance, with wider strands.

## Consequences

- A change of level is a small jump, not a fade.
- Torch rooms should use `share_out` for all that stands in them, not a budget of their own per kind.
- A kit with new parts needs a look at its rough levels.
- A much finer kit needs its levels made ahead, in the pipeline: the time in the browser grows with the model (skin of 41k triangles 0.7 s, 662k 12 s). Its memory and download grow too.
- No blur and no haze for now (user, 2026-12-26: to see what is shown in the distance); `share_out` can already count it (`blur_of`).
- Only triangles are managed. Memory per docent, and the work of the processor for joints and hair (hair is worked out less often far away), are not in the budget.
