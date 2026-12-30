---
id: B-0001
title: Torch room shell from the plan
type: brief
state: done
experiences: [torch-room]
layers: [content, presentation]
links: [X-0003-AREAS, X-0003, I-0015, ADR-0002, ADR-0030]
contributors: ["Mike Hall (layout and measures)", "Claude Opus 5.6 (claude-opus-5-6: this brief)"]
repository: root
updated: 2026-12-30
---

# Torch room shell from the plan

## Goal

A pure SDK module turns any of the eight layouts into the fixed parts of a torch room, as plain arrays of numbers. The asset
service will write them to a GLB and the UI will draw them, both from this one source.

## Read first

- `game/experiences/torch-room/AREA-PLAN.md` (axes, what the user decided, what is left out)
- `game/ideas/I-0015-emblems-as-holograms.md`, "Room shell, tiers and walking paths" and "Human scale", down to the fifth word on it
- `sdk/game/WorldLayouts.js` (header and one world), `sdk/game/README.md`
- `game/worlds/build_manifest.py`, `room_plan`: what each number means
- `servers/fracto-ui/src/pages/games/layouts/LayoutDiagram.jsx` and `LayoutGeometry.js`: the same plan as a drawing. Read only; do not import.

## In scope

`sdk/game/TorchRoomShell.js`, `test/game/torch_room_shell.test.js`, `sdk/game/README.md`, the `test:game` line in `package.json`.

## Out of scope

`WorldLayouts.js` and its generator. Door frame, torches, pedestals, side rooms, emblems, light. Materials and textures. Any
rendering library. The services.

## Work

1. `torch_room_shell(layout, options)` returns `{ parts, measures }`. A part is `{ name, positions, normals, uvs, indices }`: metres,
   Y up, origin on the floor under the transport disk, door at +X, positive i at −Z, uvs in metres.
2. Parts: `floor` and one `tier-<number>` per raised ring, each with its riser; `disk`; `carpet`; `carpet-edge`; `wall`, with the doorway
   cut out. No ceiling: the wall is open at the top.
3. Carpet as decided: the basin round the disk, the east aisle to the door, the west aisle where the plan has one, a walking path in front of
   each outer ring running to its tier's edge. The aisles climb each riser with the tier. The pile stands 6 mm above the stone, and no
   carpet lies in the same plane as another.
4. Options, with these values at first: wall height 12 m (black from 10 m, done by whoever draws it); opening as in the plan
   (1.00 × 2.10 m); length of a segment along a curve at most 0.15 m.
5. `measures` gives what the next packages need: for each emblem its code, position, floor height and the turn that faces the centre; the
   door; the radius and height of the wall.

## Done when

- `npm run test:game`, `npm run check` and `npm run boundaries:audit` pass.
- Tests show, for all eight layouts: finite numbers, unit normals, no triangle without area; faces turned into the room; every tier at its
  `elevation_m`; the opening as wide and high as planned; every emblem at the height of its ring, and on stone, except a single inline one, which stands on the west aisle's carpet (I-0015); `W5-N1a`
  at −Z and `W5-N1b` mirrored at +Z; rooms with one ring have neither tier nor west aisle.
- The number of triangles per room is reported, and is under 30,000.

## Result (2026-12-30, Claude Opus 5.6)

- Built as described. 2,014 (torch room 9) to 11,863 triangles (torch room 1), as of package 2. Also `torch_room_floor`: what one stands on at a place, for the docents'
  way over the carpet and for walking (packages 8 and 9).
- The transport disk lies flush with the carpet. Where the aisle meets the wall it is 0.10 m wider than the opening on either side, as on the plan.
- A single inline emblem of the outermost ring (`W9-I1`, `W10-I1`, `W11-I1`, `W14-I1`) stands on stone: the west aisle ends before it.

- Changed in package 2: no stone lies under the carpet, because it flickered through from afar.
- Later that day (user): stone in blocks, `TorchRoomMasonry.js`. The rooms now have 45,000 (torch room 9) to about 188,000 triangles (torch room 1); the
  bound in the tests is 200,000.

## Report back

Set this brief to `done`; update package 1 in the area plan, `game/REGISTER.md`, `game/CONTRIBUTORS.md` and the project memory files.
