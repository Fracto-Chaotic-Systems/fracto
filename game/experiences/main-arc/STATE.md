---
id: X-0002
title: Main arc — flight, torch room, realm
type: experience
state: exploring
experiences: [main-arc]
layers: [design, rules, content, presentation, state]
links: [VISION, X-0001, ADR-0005, ADR-0009, ADR-0020]
updated: 2026-12-24
---

# Main arc — current state

The repeating shape of the whole game: fly to a place, learn the challenge in a torch
room, meet it in that place's realm, and over many challenges light all the torches.

## Now

- The three parts and the torch goal are stated by the user (see `VISION.md`).
- A first flow chart is in [FLOW.md](FLOW.md): the three stated parts are marked
  `stated`; everything connecting them is `placeholder`.
- Existing pieces: flight over tiles with autopilot is built; mesh flight is under
  separate development; the `torch_wall` component (eight torches, flame colours by
  cardinality 1, 3 … 15) exists but cannot be published for play yet; the worlds
  table exists in the database and is still being revised; no realm exists.

## Decided

- Three parts in order: flight, torch room, realm. (user, 2026-12-20)
- Flight is free, or by autopilot to a pre-defined destination. (user)
- The torch room informs the player of the next challenge. (user)
- The realm is dedicated to the location and is an aspect of the worlds organization. (user)
- The player starts with the red torch (existence); the goal is to light all the others. (user)
- Each torch belongs to the world of the same number. (user)
- Even numbers (aside from 2) are octaves of their base cardinality and part of the base's
  world; a world encompasses every harmonic of its base, which is how worlds intersect. (user)
- Composites are worlds too: 9 has its own torch and challenges although it is a harmonic of 3. (user)
- Each number is tied to minibrots and circular nodes attached to the main cardioid; their
  coordinates are in `free_bailiwicks`. These are the destinations. (user)
- 2 (relation) is a special aspect of existence with no torch of its own; it shares torch 1. (user)
- A world is a collection of realms, each world with a distinct character from its theme. (user)
- Every ending of a challenge (pass, fail, quit) returns to the torch room, where the player
  acknowledges the result, tries again, or leaves to fly. (user)
- Lighting a torch is a ceremony in the torch room. (user)
- Leave openings for future versions to continue the torch progression. (user)
- Each destination has its own torch room and its own unique challenge; a world has many destinations (nodes on the main cardioid and minibrots, free-floating and inline, with that orbital count). (user)
- World 1 is the main cardioid, the home base, with a single challenge. (user)
- Worlds are attempted in numeric order: 1, then 2, then 3 (the second torch). (user)
- Lighting a base torch opens its octave torch rooms (10 after 5), which offer more and
  better versions of the base; a novice may only be able to visit them at first. (user)
- Every number is won in order, torch or not (4 follows 3 with no trophy, then world 5). (user)
- The player needs the base torch to see inside its harmonic torch rooms (resonance, I-0004). (user)
- Some advanced torch rooms may be unlocked; a clue may point to an item in one without saying which. (user)
- Harmonic torch rooms can be visited once the base torch is lit, but a number is won only in its turn. (user)
- Light is sometimes part of the game logic; torches combine by multiplication (I-0004). (user)
- Nothing may depend on colour alone (I-0007). (user)
- The sequence ends with the 16 challenges, the final bosses, entered after the 15 torch (I-0009). (user)
- The ending is at the home base: minibrot 16s, then the inline 16-node connected to 1, then a solemn promenade to the core and the award. (user)
- A world's torch is lit when every candle on its emblem wall is lit, that is when every one of its torch-room challenges is won; the docents then combine the candles into the flame. Octaves repeat the ceremony and strengthen the torch. (user, 2026-12-21, "I'm thinking")
- The player is a docent recruit and the challenges are the tests for acceptance; not revealed at first (I-0020). (user, 2026-12-24)
- The player takes on another identity within each challenge (I-0021). (user, 2026-12-24)
- The torch rooms catalog all possible expressions of reality; the Mandelbrot Set is the catalog system (I-0022). (user, 2026-12-24)
- The terrain outside the set is the outer lands, home of the ordinary docents, to be covered in places with encampments (I-0023). (user, 2026-12-24)
- The map is a sea round the main cardioid, with the minibrots as islands (I-0025). (user, 2026-12-24)
- Docents have a full life outside the torch rooms: clans by torch number, shared resources without money, art and music; workers maintain the craft (I-0026). (user, 2026-12-24)
- **The user judged this an adequate outline of the game as a whole (2026-12-20).**
- No cruel traps or set-ups for failure; surprises in good faith are allowed. (user)
- Scope is the eight torches (worlds 1, 3, 5, 7, 9, 11, 13, 15); how each is acquired will emerge from development. (user)
- **Prerequisite:** the Wordnet associations table must be absolutely defined before
  the game can be assembled; until then it is open to revision. (user)

## What the worlds table is today (read from the code, 2026-12-20)

- The All Worlds page loads rows from the database through the data service
  (`useWorldsData.js` → `DataBackend.get_wordnet_mappings`). Each row: `cardinality`,
  WordNet `synset_id`, `word`, `world_name`, `definition`, `gloss`, `notes`.
- One world per cardinality. 1 is existence. Primes are base themes; other numbers
  combine the themes of their prime factors.
- The first-round proposal in the ui README lists, for example, 2 relation, 3 change,
  5 knowledge, 7 value, 11 quantity, 13 time, and 15 learning = change × knowledge.
  **The live database rows were not read in this session and may differ.**

## Suggestions (not decided)

- "Octave" matches a visible structure: the bulb of cardinality 2n that buds from a bulb of
  cardinality n is its period-doubling. The octave of a location could therefore be reached
  from within that location, which fits "part of the same world". (game-design, 2026-12-20)
- The existing table already reads even numbers as "relation × base" (6 opposition =
  relation × change). Under the octave rule those entries can stay, re-read as the kinship
  or relational aspect of the base world instead of separate worlds. (game-design, 2026-12-20)
- The user invited suggestions for better theme mappings; that needs the live table rows,
  which have not been read. (game-design, 2026-12-20)

## Next

- The user describes each part further, including the TV set's comedic role.
- Answer the open questions; then split flight, torch room and realm into their own
  experience folders when there is enough detail.

## Open questions

- **Torch configuration: the hybrid (C) is being defined; what happens to the even numbers? See I-0013.**
- What observable quality changes with each octave?
- World 1's single challenge (to be described by the user).
- The magnitude cutoff for each number, which sets how many challenges light its torch (I-0012).
- The background story's open questions: [LORE.md](../../LORE.md#to-discuss).
- What defines "arrival" at a destination during free flight?

## Linked items

- [FLOW.md](FLOW.md), [../pre-play/STATE.md](../pre-play/STATE.md), [../torch-room/STATE.md](../torch-room/STATE.md), [I-0001](../../ideas/I-0001-two-player-test.md), [I-0004](../../ideas/I-0004-torch-resonance.md)
