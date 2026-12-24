# ADR-0027: A population is assembled in the game from one shared kit

- **Status:** Accepted
- **Date:** 2026-12-24
- **Decided by:** user (shared resources, as much variety as possible, open to new characteristics); method by the docent-characters thread
- **Affects:** `skills/character-archetype/`, `game/characters/*/`, asset-server `populations/` and `environment/populations.js`,
  ui `src/pages/games/population/`
- **Supersedes:** none. Extends ADR-0026: its archetype files and genomes stay; finished models per individual are no longer the way a population ships.
- **Sources:** user, 2026-12-24: "If possible the resources should be shared to reduce file loading delays and limits set by github, but we want to
  have as much variety as possible"; "all characters should be able to use an increasingly long list of expressive movements"; "Proceed with this
  plan ... There will surely be more independent variables to add over time, so make the design flexible enough to easily accommodate new characteristics".

## Context

There is a docent for every emblem: 158 in layout configuration C. Finished models take 11 to 17 MB each, about 2.1 GB in all and about 1.1 GB of git
history for every full revision. Every movement was stored again in every docent. Most of a file was hair (60%).

## Decision

- **One kit per species**, loaded once: a dressed reference body with a fixed number of vertices, its textures, and for each gene that changes shape a few
  samples of what it does to every vertex, joint, texture coordinate and face shape. The game adds these up. Colour is a list of layers over named masks.
- **An individual is its genome**, about 2.5 kB of numbers in `population.json`. Reviews made in the app are kept apart in `edits.json`.
- **Hair is grown by rule in the game** from the style's weights: only guide curves are computed, and the graphics card draws the strands. Hair states
  (wrap, confront, roll ...) are rules too, so none is stored.
- **Movements belong to the species**: one file each, as turns away from rest. All individuals share the directions of the joints at rest, so a turn means the same
  for each. What depends on the body (straight wrists, fingertips that meet) is a named rule, worked out per individual.
- **Nothing in the program names a characteristic** (hair rules excepted). The builder finds what a gene does by trying it; the page makes its slider from the kit.

## Options considered

- **Finished models with shared textures and clips:** still about 10 MB each, because hair and body differ.
- **Compression only:** 14.2 MB becomes 4.4 to 6.6 MB, but git already compresses to about 7 MB.
- **A set of ready-made heads, bodies and hairdos to combine:** small, but every new characteristic multiplies the pieces and the variety is visible as repetition.
- **Running the whole Blender build in the browser:** exact, but two versions of every shape rule to keep in step.

## Consequences

- Kit and movements are about 9 MB for all docents. The population file is 0.4 MB.
- Effects are added, not multiplied: a docent differs from the same genome built in Blender by a few millimetres. The game's version is the true one.
- A gene that changes shape, or a new colour layer, needs the kit rebuilt (about 12 minutes in Blender). New movements and hairstyles do not
  need new bodies. Then run `population.py`; who stands where never changes.
- Hair rules exist twice, in `hairdo.py` and `KitHair.js`. A change to one must be made in the other.
- Only the ui can assemble a character today. When gameplay needs docents, it uses the same modules.
- Simpler versions for distance are still to be made.
