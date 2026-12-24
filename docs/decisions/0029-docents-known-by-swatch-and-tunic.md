# ADR-0029: Docents are known by swatch and tunic, not by family likeness

- **Status:** Accepted
- **Date:** 2026-12-24
- **Decided by:** user; method by the docent-characters thread
- **Affects:** `game/characters/docents/` (archetype, swatches, gestures), `skills/character-archetype/`, asset-server `populations/docent/`, ui `games/population/`
- **Supersedes:** the family ranges of ADR-0026 for docents (the mechanism stays, for other species), and the statement of 2026-12-22 that a world's docents
  look similar
- **Sources:** user, 2026-12-24: "there is very little variety in the facial features of any given group, but they should each be unique in facial
  proportions, hair/eye/skin color, and other body proportions. The swatch of hair and their common tunics are the key identifiers that a docent serves a
  given torch room, not any familial resemblance"; "The hair swatches should be separate elements that can be applied to any docent, at any part of the
  skull (usually in front)"; the swatch is "always the same length as the rest of the hair" and "more expressive".

## Context

The archetype gave each world its own nose, chin, skin, eyes and hair colour. Inside a world these varied only 15 to 30% as much as in the whole species.

## Decision

- **A gene has three kinds of spread:** `world` (what a world shares), `even` (any docent, the whole range), `individual` (mostly near the middle). For docents
  only the clothes have a `world` part. `verify_archetype.py` fails if a family likeness returns.
- **The swatch is an element of its own:** `swatches.json` lists placements (where on the skull, how long and wide), the colour strength, and what the swatch does
  in each movement. Its hue is the torch's. The place is the gene `hair.swatch`, with a small turn and width of its own.
- **It is hair:** grown by the same rules and to the same length as the hair round it, in any style.
- **Its own movements are worked out in the game, live** (`KitSwatch.js`): point in any direction, wipe the brow, glow, sparkle. It also answers the shared
  hair gestures more strongly than the rest of the hair.

**Amended the same day (user):** the swatch is not a block of hair but "a very thin row of hair, the row aimed from front to back and about 1.0 to 1.5 cm in the
length of the row. It should appear like a magic ribbon of hair, often moving in its own way, as if more aware of the surroundings". It is earned (C-0003), and
often leads the rest of the hair.

- It grows from one row of 64 hairs (gene `hair.swatch_row`, in centimetres) and is posed every frame as a ribbon, also between movements.
- "Leads" is timing: the swatch answers the hair's own gestures 0.14 s early. Channel `swatchDrape` lays it over an ear.
- **The row begins at the hairline** and the ribbon takes its shape from the three nearest locks, in every state of the hair. It stands up alone "very rarely
  ... unless for a specific reason" (user).
- **Conversation drives it, in real time, like the face** (user). `KitSwatch.js` therefore offers a vocabulary of channels (directions, wipe, drape, ripple, glow,
  sparkle), each 0 to 1, which `play` and `show` accept live through `extra` together with the face's. The tracks in `swatches.json` are only defaults for
  the movements. What a conversation asks for, and when, is to be designed with the conversation itself.
- A swatch on an ear is the one exception to "ears are never covered".

## Options considered

- **A swatch in every hairstyle's definition:** twelve styles times every placement, and none reusable.
- **Stored shapes for its movements**, as for other hair states: a direction to point in is not one of a few poses.

## Consequences

- Blender does not draw the swatch. The game does; ADR-0027 already makes the game's version the true one.
- Every docent's looks changed at once. Who stands where did not.
- The eight finished docents of 2026-12-23 no longer look like their counterparts in the population.
- A world is told by colour alone again, twice over: see I-0007 for players who do not see colours.
