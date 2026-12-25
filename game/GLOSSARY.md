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
| ally | A firefly who has promised to help the player in a final duel by warning of threats and, in dire circumstances, suggesting a move; the alliance is a justified response to an asymmetrical conflict. | user, 2026-12-22; I-0018, C-0004 |
| arc of light | Appears between the candles of a reflected pair once both challenges are won, in the colour of its identity; for an inline room it curves back on itself as a halo. | user, 2026-12-21; X-0003 |
| avatar | The being the player becomes on passing through a challenge door, for that challenge only. Not used for characters or opponents. | user, 2026-12-24; I-0021 |
| base cardinality | The number an octave belongs to: the cardinality with its factors of 2 removed (6 → 3; 2, 4, 8 → 1). | user, 2026-12-20 |
| clan | The docents of one World, by torch number, inside and outside the torch rooms. | user, 2026-12-24; I-0026 |
| Concierge, The | Character: a human figure in the lower right corner when present, there for almost all play. | user, 2026-12-21; C-0002 |
| coat of arms | Each world's emblem, incorporating its number (for example five books for world 5). | user, 2026-12-20; I-0003 |
| candle | One per emblem; lit when that torch room's challenge has been won. All the candles together make the world's torch flame. | user, 2026-12-21; X-0003 |
| CCTV | Character: a traditional tube TV in the upper left corner of the frame, present for almost all play. "Closed circuit" also describes an orbital pattern. Like Orwell's telescreen it both informs and observes. | user, 2026-12-21; C-0001 |
| challenge | The game's word for a gameplay level: a part of the game where the player is in an encapsulated environment with very few offramps, usually only winning, losing or giving up. Use this, not "level". | user, 2026-12-20 |
| chaos | Scientific sense only: a deterministic system that seems disorganized until its clues are examined thoroughly. Never "craziness" or randomness. | user, 2026-12-20; `VISION.md` |
| destination | A place on the map the player can fly to: a circular node on the main cardioid or a minibrot (free-floating or inline) with a given orbital count. Each destination has its own torch room and its own unique challenge, and belongs to the world of its number. | user, 2026-12-20; data `free_bailiwicks` |
| destination name | Spoken form used on arrival: "Orbital-<number> Bailiwick <n>", for example "Orbital-5 Bailiwick 3". | user, 2026-12-21; C-0002 |
| docent | The keeper of a torch room (one or more per room): gate-keeper and guide to its lore. Docents are a humanoid species of their own who took it upon themselves to administer the torch rooms and evolved over hundreds of generations to do so. | user, 2026-12-21, revised 2026-12-23; C-0003 |
| emblem | A floor-standing hologram on an ornamental pedestal in a torch room, standing for another torch room of the same world. It always faces the player and alternates between the bailiwick's rendering, its Julia set, its orbital diagram and a conversation with the remote docent. Brightly lit, with a mist-like radiance, once that room's challenge has been met. | user, 2026-12-21; I-0015 |
| experience | A player-facing part of the game with its own state file, e.g. `pre-play` | `game/experiences/` |
| feature tests page | Games sidebar item "test", where features are played before Play changes | ui `GamesTest.jsx` |
| home base | World 1, the main cardioid. It has a single challenge. | user, 2026-12-20 |
| firefly | An ally: a small creature glowing in its world's colour, present in every world, earned by a deed or captured in a challenge, and needed to fully ignite a torch. | user, 2026-12-22; C-0004 |
| governor | In Boxing Day chess, any piece that is not a pawn, the king included. Governors capture only governors and can block pawns. | user, 2026-12-22; I-0016 |
| harmonic | Any multiple of a base cardinality. A world encompasses every harmonic of its base, which is how worlds intersect (15 lies in worlds 3 and 5, and is also its own world). | user, 2026-12-20 |
| hyper-transit | Quick but costly travel from one torch room to another of the same world: The Concierge opens a channel, the remote docent grants passage on the emblem's display, and the player steps onto the transport disk. | user, 2026-12-21; I-0011 |
| level | **Do not use for gameplay.** In Fracto, "level" is tile zoom depth. For a gameplay stage say `challenge`. | user, 2026-12-20 |
| library, the infinite | What the torch rooms together are: a catalog of all possible expressions of reality, ordered by the Mandelbrot Set. Not the code or asset sense of "library". | user, 2026-12-24; I-0022 |
| life energy (provisional) | Something the player may need or gain in order to try a challenge again, earned by succeeding at a lighter task in a practice room. Not yet defined. | user, 2026-12-20; I-0002 |
| magnitude | Ordering scale for bailiwicks: the distance from a core point to the first octave. Not a true size, but used to rank destinations and set each world's cutoff. | user, 2026-12-21; `free_bailiwicks.magnitude`; I-0012 |
| room code | `W5-N2b`: the name of a torch room, its emblem, docent, destination and assets. World, kind (N, F, I, D) and count, a above or b below the axis. | user, 2026-12-24; ADR-0030 |
| swatch | A thin ribbon of vibrant hair in the colour of a docent's torch: "the hair that is won" by torch room service. It moves in its own way and often leads the rest. | user, 2026-12-24; C-0003 |
| tonic | The tone a world calls its own and reckons all others from, as 1. Every world has the same musical structure on its own tonic. | user, 2026-12-24; I-0027 |
| octave | A harmonic reached by doubling (5 → 10 → 20). **The octave is the parent of its base: 10 is the parent of 5.** An extended aspect of the base, part of the same world, giving "more and better versions of the basic entity". In a torch room each octave is an outer, raised ring of emblems. Doubling carries the metaphor of family or kinship. | user, 2026-12-20 and 2026-12-21 |
| practice room | A side room reached from the torch room by a downward staircase between emblems, for lighter tasks, practice and information. Below, it may have any size or shape. Number and purpose vary between torch rooms. | user, 2026-12-20; I-0002 |
| published package | Immutable component release that Play consumes | ADR-0005 |
| realm | One place within a world: a torch room and its challenge combined, dedicated to a location on the complex plane and kept by its docent. A world is a collection of realms, like countries and cities on a planet. | user, 2026-12-20 |
| mirrored pair | A destination and its reflection treated as one design: the same materials, reversed in some way (a track run the other way, a mirrored path). Built once, used for two torch rooms. | user, 2026-12-21; I-0012 |
| ordinary docent | A docent who does not serve a torch room; the neutral word for "the shunned". | user, 2026-12-24; I-0023 |
| outer lands | The exterior of the Mandelbrot Set as a place: the terrain the craft flies over, where ordinary docents live in encampments. In form a shelf falling away to a seabed. | user, 2026-12-24; I-0023, I-0025 |
| outsider | Someone who is not a docent, such as CCTV or The Concierge. For a docent shut out of the torch rooms say "ordinary docent". | user, 2026-12-24; LORE |
| recruit | A docent candidate under test. The player is one, which the player does not learn at first: **never use the word in anything the player can read before the reveal.** | user, 2026-12-24; I-0020 |
| reflection | The negative-i counterpart of a node or freeform minibrot. Not stored in `free_bailiwicks` but always included with its positive-i form; similar but opposite in meaning. Inline minibrots have none. | user, 2026-12-21; I-0012 |
| presiding docent | The senior docent or docents of a world: those of its inline minibrots. A world may have one, several, or none. | user, 2026-12-22; C-0003 |
| pedestal | The raised disk on which an emblem or docent stands: wood sides, white metal deck like a landing pad, room code etched in brass. The same everywhere; it lights up in the torch's colour as a docent drops onto it. | user, 2026-12-24; I-0015 |
| primary emblem | The emblem of the torch room the player is in, shown large above the central plate; it returns to its pedestal when the disk is needed for hyper-transit. | user, 2026-12-21; I-0015, I-0011 |
| sea | The whole exterior round the main cardioid, seen as an ocean from whose bed the minibrots rise as islands. | user, 2026-12-24; I-0025 |
| relation (the number 2) | A special aspect of existence, present in half of all numbers. No torch of its own; it shares torch 1. World 2 is the first challenge after clearing world 1. | user, 2026-12-20 |
| resonance | The effect of a held torch in rooms of related numbers. Its own number and octaves are fully lit; other multiples are lit in proportion (torch 3 gives 1/5 of a 15 room, torch 5 gives 1/3, both together 100%); unrelated numbers not at all. Also governs how well characters are understood. | user, 2026-12-20; I-0004, I-0006 |
| torch | Central object of the lore. The player starts with the first torch (red, existence) and must light all the others. | user, 2026-12-20 |
| torch room complex | A torch room together with its practice rooms, carrying its world's colour-coded iconography. | user, 2026-12-20 |
| torch room | Scene shown on arrival at a destination; it informs the player of the next challenge. One per destination; those of one world look alike but differ in side rooms. | user, 2026-12-20; existing component `torch_wall` (data `components/blueprints/torch-wall/`) |
| sacred arts | The duties of those who serve the torch rooms. | user, 2026-12-24; C-0003 |
| shunned, the | Docents kept from the torch rooms because they cannot or will not perform the duties. From the torch rooms only: in all else they live among the others, and they find it normal. | user, 2026-12-24; I-0020 |
| transport disk | The disk in the middle of a torch room that carries the player by hyper-transit. | user, 2026-12-21; I-0011 |
| worker docent | An ordinary docent who keeps the player's craft in repair. | user, 2026-12-24; I-0026 |
| world | A themed part of the game, numbered by cardinality, with a distinct character reflecting its theme; a collection of realms. Eight worlds have their own torch (1, 3, 5, 7, 9, 11, 13, 15). World 2 is met as a world but shares torch 1. A world encompasses every harmonic of its base. Worlds are attempted in numeric order. Themes come from the Wordnet associations table (All Worlds page). | user, 2026-12-20; ui `GamesWorlds.jsx`, `useWorldsData.js` |
