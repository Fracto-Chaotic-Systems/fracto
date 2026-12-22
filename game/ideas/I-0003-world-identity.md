---
id: I-0003
title: World identity — colour, symbols and coat of arms
type: idea
state: concept
experiences: [torch-room, main-arc]
layers: [design, content, presentation]
links: [X-0003, X-0002, VISION, ADR-0012]
updated: 2026-12-20
---

# World identity — colour, symbols and coat of arms

## In one line

Each of the eight worlds is recognisable at a glance by its colour, its symbols and its coat of arms.

## The idea

As the user described it (2026-12-20):

- Throughout each entire **torch room complex** there should be **colour-coded
  iconography relating directly to the world represented**.
- Each of the eight worlds should have, in addition to its distinctive colour, **other
  symbolic elements** that make its presence evident in the torch rooms and main
  challenges. Details TBD.
- These symbolic elements may take the form of **"spirit animals"**, or reflect
  **ancient notions of the elements**, or borrow from **mystical traditions like the
  Tarot or other non-Western belief systems**. Details TBD.
- Each world will have a **distinctive coat of arms that incorporates its number
  somehow** ("five books for World 5 maybe"), serving as an emblem that gives each
  world a distinctive style.

## Mathematics

- The world's number is its cardinality. Flame colours already follow the orbital
  pattern colour of each cardinality (`sdk/FractoMaterialEffects.js`,
  `FractoColors.pattern_hue`); the world's colour comes from the same
  pattern colours (stated). Red is world 1 (stated).
- By `FractoColors.pattern_hue` the eight hues are: 1 → 0° red, 3 → 210°, 5 → 115° green,
  7 → 290° purple, 9 → 61°, 11 → 165°, 13 → 252°, 15 → 326°. An octave has the same hue as
  its base (read from the SDK, 2026-12-20).

## Decided

All from the user, 2026-12-20.

- Colour, further symbolic elements and a number-bearing coat of arms per world.
- **World colours align with the pattern colours used extensively in the app.**
- **The characters carry the world's identity too:** The Concierge's brooch gems, other
  jewellery and possibly a swatch of hair take the world's colour (C-0002); CCTV's channels
  carry each world's content (I-0010). (2026-12-21)
- **References to mythology or mystical traditions add flavour to the experience; they
  must not force prior knowledge to solve a problem.**

## Suggestions

- Symbols taken from living traditions need their source and meaning recorded, as asset
  provenance already requires for files (ADR-0012). (game-design, 2026-12-20)

## Open questions

- One symbol system for all eight worlds, or a different tradition per world?
- Do the symbols relate to the world's Wordnet theme, its number, or both?
- A table of the eight worlds: number, theme, colour, symbols, coat of arms (all TBD
  except number and world 1's colour and theme).

## History

- 2026-12-20: captured from the design session.
