---
id: I-0012
title: Choosing each world's destinations — magnitude cutoff and reflections
type: idea
state: concept
experiences: [main-arc, torch-room]
layers: [design, content, rules]
links: [X-0002, X-0003, I-0003, VISION]
updated: 2026-12-21
---

# Choosing each world's destinations — magnitude cutoff and reflections

## In one line

Each world's torch rooms are the largest bailiwicks of its number down to a chosen cutoff, always including their mirror images.

## The idea

The user, 2026-12-21:

- The number of possible locations for each world increases astronomically, even within
  the small set of factors chosen, "let alone for succeeding versions of the game, which
  might continue from 17 onward".
- **An arbitrary cutoff is necessary, based on the "magnitude" of the bailiwicks chosen.**
- **Magnitude is the distance from a core point to the first octave.** It is "not a
  technically accurate way to measure minibrot or attached orbital sizes, but serves as
  an ordering scale".
- **The database table that itemizes these locations can be ordered by magnitude, for the
  game developers to choose a reasonable stopping point for each world.**
- **What the table holds (for now):** circular nodes attached directly to the main
  cardioid, and freeform and inline minibrots.
- **Only positive-i forms are listed** for nodal and freeform minibrots; those
  symmetrically stationed in the negative-i quadrants are not in the table.
- **When the capacity of a world's torch rooms is decided, the negative counterparts of
  all selections must always be included as well.**
- **Reflections:** semantically, the "reflected" form of each of those nodes should be
  similar, but in an opposite way, to its counterpart on the other side of i = 0.
- **Inline minibrots have only a singular form, so no reflection**, and that distinction
  too should be relevant in some way to the torch rooms representing inline minibrots.

## Mathematics

- The Mandelbrot set is symmetric about the real axis (i = 0); inline minibrots lie on it.
- Data: data service table `free_bailiwicks`. Columns read from `handlers/minibrots.js`
  (2026-12-21): `id`, `name`, `CQ_code`, `pattern`, `best_level`, `free_ordinal`,
  `magnitude`, `core_point`, `octave_point`, `display_settings`, `thumbnail_name`,
  `is_inline`, `is_node`. The service's list endpoint already orders by `magnitude desc`.

## Decided

All from the user, 2026-12-21.

- Cutoff by magnitude per world, chosen by the developers from the ordered table.
- Every selected off-axis destination brings its negative-i counterpart.
- Reflected pairs are similar but opposite; inline ones are singular and marked as such.
- **A working table per world** of counts and totals: accepted. It is
  [../worlds/MANIFEST.md](../worlds/MANIFEST.md).
- **Reflected pairs face each other across the emblem wall**, with inline rooms on the axis
  between them: accepted.
- **Earlier rounds simple and fewer; later, advanced torches more challenging, with
  proportionally more avenues to win over.** These are creative decisions informed by the
  roster of options available.
- The manifest lists a number of next-in-line candidates in case a world's count is raised.
- **About half** the first proposal's size (108 challenges). (2026-12-21)
- **Selection is within each number, by magnitude, "no matter how small"**: a roughly equal
  amount per world, with a slight increase for higher numbers. The balance will take some
  back-and-forth. (2026-12-21)
- **Reflected challenges are the same materials reversed**, and a mirrored pair is developed
  at one time (one design, two rooms). (2026-12-21)
- **At least about 12 challenges per world, or all that its number has**; every node on the
  main cardioid included if possible. (2026-12-21; hybrid, see I-0013)
- **Even numbers get the same treatment; the inline nodes 2, 4, 8 and 16 are added with
  derived coordinates; each world has at least two freeforms.** (2026-12-21)
- **Order of play is by magnitude, largest first, ending with the inline rooms**; the ring
  layout runs in that order from the east. (2026-12-22)
- Applied as: the largest entries of the number, plus its largest inline minibrot even when
  that is smaller than entries left out (reading by game-design of "no matter how small").

## Suggestions

- None open here; the configurations and their trade-offs are in [I-0013](I-0013-torches-one-to-eight.md).

## Open questions

- The count for each number, and which configuration (I-0013).
- The inline nodes 2, 4, 8, 16 are derived (see `worlds/selection.json`); they should be added
  to the live table. World 1 (the main cardioid) has no entry.
- What "similar, but in an opposite way" means for a reflected room's docent (the challenge
  is the same materials reversed).
- Octave destinations: chosen by the same cutoff?
- The dump is from 2026-08-10; confirm against the live table.

## History

- 2026-12-21: captured.
