---
id: GLOSSARY
title: Glossary
type: glossary
state: in-progress
updated: 2026-12-20
---

# Glossary

Game terms, and the mathematics or code each stands for. One row per term, in
alphabetical order. Add a term the first time an item needs it.

**Terminology rule (user, 2026-12-20):** make terms more precise as the design develops and
avoid overloaded terms. If a word already means something else in Fracto, mark the game
sense `provisional` here until a distinct name is chosen, and say which sense is meant.

| Term | Meaning in the game | Defined by |
| --- | --- | --- |
| asynchronous | Computer-science sense: things running on separate clocks, stacks or memory space that must still function within one program, like a device interrupting a CPU busy with unrelated work. The game's model for unrelated events intersecting. | user, 2026-12-20; `VISION.md` |
| bailiwick | A self-contained entity, such as a minibrot, with an observable taxonomy bounded by the fractal structures emanating from it. Locations are in the data service's `free_bailiwicks` table (minibrots and nodes; columns include `core_point`, `pattern`, `is_node`, `is_inline`). | user, 2026-12-20; data `SCHEMA.md` |
| base cardinality | The number an octave belongs to: the cardinality with its factors of 2 removed (6 → 3; 2, 4, 8 → 1). | user, 2026-12-20 |
| coat of arms | Each world's emblem, incorporating its number (for example five books for world 5). | user, 2026-12-20; I-0003 |
| challenge | The game's word for a gameplay level: a part of the game where the player is in an encapsulated environment with very few offramps, usually only winning, losing or giving up. Use this, not "level". | user, 2026-12-20 |
| chaos | Scientific sense only: a deterministic system that seems disorganized until its clues are examined thoroughly. Never "craziness" or randomness. | user, 2026-12-20; `VISION.md` |
| destination | A place on the map the player can fly to: a circular node on the main cardioid or a minibrot (free-floating or inline) with a given orbital count. Each destination has its own torch room and its own unique challenge, and belongs to the world of its number. | user, 2026-12-20; data `free_bailiwicks` |
| experience | A player-facing part of the game with its own state file, e.g. `pre-play` | `game/experiences/` |
| feature tests page | Games sidebar item "test", where features are played before Play changes | ui `GamesTest.jsx` |
| home base | World 1, the main cardioid. It has a single challenge. | user, 2026-12-20 |
| harmonic | Any multiple of a base cardinality. A world encompasses every harmonic of its base, which is how worlds intersect (15 lies in worlds 3 and 5, and is also its own world). | user, 2026-12-20 |
| level | **Do not use for gameplay.** In Fracto, "level" is tile zoom depth. For a gameplay stage say `challenge`. | user, 2026-12-20 |
| life energy (provisional) | Something the player may need or gain in order to try a challenge again, earned by succeeding at a lighter task in a practice room. Not yet defined. | user, 2026-12-20; I-0002 |
| octave | A harmonic reached by doubling (5 → 10 → 20). An extended aspect of the base, part of the same world; it gives "more and better versions of the basic entity". Its torch rooms open once the base torch is lit, at first perhaps for visiting only. Doubling carries the metaphor of family or kinship. | user, 2026-12-20 |
| practice room | A side room visible and reachable from the torch room, for lighter tasks, practice and information. Number and purpose vary between torch rooms. | user, 2026-12-20; I-0002 |
| published package | Immutable component release that Play consumes | ADR-0005 |
| realm | One place within a world, where the player meets a challenge; dedicated to a location on the complex plane. A world is a collection of realms, like countries and cities on a planet. | user, 2026-12-20 |
| relation (the number 2) | A special aspect of existence, present in half of all numbers. No torch of its own; it shares torch 1. World 2 is the first challenge after clearing world 1. | user, 2026-12-20 |
| resonance | The effect of a held torch in rooms of related numbers. Its own number and octaves are fully lit; other multiples are lit in proportion (torch 3 gives 1/5 of a 15 room, torch 5 gives 1/3, both together 100%); unrelated numbers not at all. Also governs how well characters are understood. | user, 2026-12-20; I-0004, I-0006 |
| torch | Central object of the lore. The player starts with the first torch (red, existence) and must light all the others. | user, 2026-12-20 |
| torch room complex | A torch room together with its practice rooms, carrying its world's colour-coded iconography. | user, 2026-12-20 |
| torch room | Scene shown on arrival at a destination; it informs the player of the next challenge. One per destination; those of one world look alike but differ in side rooms. | user, 2026-12-20; existing component `torch_wall` (data `components/blueprints/torch-wall/`) |
| world | A themed part of the game, numbered by cardinality, with a distinct character reflecting its theme; a collection of realms. Eight worlds have their own torch (1, 3, 5, 7, 9, 11, 13, 15). World 2 is met as a world but shares torch 1. A world encompasses every harmonic of its base. Worlds are attempted in numeric order. Themes come from the Wordnet associations table (All Worlds page). | user, 2026-12-20; ui `GamesWorlds.jsx`, `useWorldsData.js` |
