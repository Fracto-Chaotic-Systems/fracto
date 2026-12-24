---
id: I-0025
title: The sea — the geography of the map
type: idea
state: concept
experiences: [main-arc]
layers: [design, content, presentation]
links: [LORE, I-0023, I-0022, I-0012, ADR-0020]
updated: 2026-12-24
---

# The sea — the geography of the map

## In one line

A sea surrounds the main cardioid, and the minibrots are islands rising from its bed.

## The idea

The user, 2026-12-24:

- "The colored areas have bulb-like tips [...] but now the escape regions are inverted, so that when the chosen relief height is high
  enough, it looks more like a **tectonic shelf**."
- "This resemblance to oceanographic forms suggests **an entire sea surrounding the main cardioid**, and that each of **the minibrots are like
  islands rising up from the seabed**."

## What the player does

Flies over the sea from the mainland to islands of every size, and learns to read the depth below.

## Mathematics

As mesh flight draws it since 2026-12-22 (ui `612d4df`, `src/pages/games/meshflight/README.md`, "Coastline relief", view "beneath"):

| Place | What it is on the map | Its height |
| --- | --- | --- |
| Land | Coloured areas: points whose orbits settle into a cycle | Rises from the coast to a rounded tip at the centre of each node and minibrot, where the cycle settles fastest |
| Coast | The edge between the two | Level everywhere, at half the full relief |
| Shelf | Points that escape only after many steps, close to the edge | Almost level with the coast: depth grows with the square of the distance on the height scale |
| Deep sea | Points that escape at once, far out | The seabed, lowest of all |

- The two reliefs have their own sliders, so "high enough" is a setting. The view "topside" turns everything over.
- **Depth is a count.** Each contour of the seabed joins points that held on for the same number of steps.
- **Why one falls through at the top.** The tip is the centre of the node or minibrot, where the cycle is at its most exact: a point started there returns to
  itself without the smallest error. Everywhere else on the land it only draws nearer. One place alone leads directly to the mark.
- **The set is connected** (proved by Douady and Hubbard): every minibrot is joined to the main cardioid by filaments too fine for any tile to show. Seen
  from the craft the islands stand apart; they do not.

## Decided

- The sea, the shelf and the islands, as quoted: a direction for the geography. Not yet asked for as a change to the renderer. (user)
- The sea is fished and farmed, so there is water in it. (user, I-0026)
- **The way in.** "To access the torch rooms, a docent must **climb to the top, then falls through to land directly on the designated pedestal**." (user)

## Extensions (Claude, 2026-12-24; they stand unless the user objects)

- **Mainland and islands.** The main cardioid is the mainland and home base. The circular nodes, attached to it, are its headlands; the
  freeform and inline minibrots are islands, and the inline ones lie in a chain along the axis. A torch room lies inside, under the summit. (extends I-0012, VISION)
- **No island is alone.** The hidden filaments are known to docents as the threads. That all places are of one piece is their deepest belief, and
  the map proves it. (extends C-0003)
- **Water needs no colour to be read:** level, movement and reflection tell sea from land. (extends I-0007)

## Suggestions (Claude, 2026-12-24; not adopted, for building)

- Sea level at the height of the coast, where the terrain already has one level line. A water surface could then be one flat, moving plane.

## Open questions

Q21 and Q22 in [LORE.md](../LORE.md#to-discuss).

## History

- 2026-12-24: captured; the terrain checked in the code.
- 2026-12-24 (second round): water; the way in from the summit (user).
