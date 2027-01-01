---
id: X-0003-AREAS
title: Torch rooms as 3D areas — plan of work
type: plan
state: proposed
experiences: [torch-room]
layers: [design, content, presentation]
links: [X-0003, I-0002, I-0004, I-0011, I-0015, C-0003, B-0001, ADR-0030, ADR-0034, ADR-0040]
contributors: ["Mike Hall (the rooms, their layout and measures)", "Claude Opus 5.6 (claude-opus-5-6: this plan)"]
updated: 2026-12-30
---

# Torch rooms as 3D areas — plan of work

How the plan layouts become rooms the docents can stand in. Everything here is a proposal by
Claude Opus 5.6 unless it is marked (user) or links to a decided item.

The Games page "areas" has a folder **torch rooms** under its root (2026-12-30). It holds all eight (package 2).

## What there is to build from

| Piece | Where | Use |
| --- | --- | --- |
| Eight room plans, in metres | `sdk/game/WorldLayouts.js` | Everything about size and position. No second set of numbers. |
| Pedestal with nameplate and light | asset `torch-room-pedestal`, ui `pedestal/` | As it is |
| Docents, 158, with drop, hop, walk | asset `populations/docent/`, ui `population/` | As they are |
| Triangle budget by distance | ui `population/CrowdDetail.js` | One budget for the whole room (ADR-0034) |
| Stone and carpet of the review stage | ui `population/StageFloor.js`, `TeamStage.js` | The look; there the rings are straightened, here they are round |
| Torch and its fire | asset `fire-torch`, ui `effects/FireEffect.js` | As they are |
| Doorway `torch_wall` | component, folder `interiors` | The proportions of door and torches (below); the piece itself is flat and too large |
| First-person walk | ui `ComponentStageWalk.js` | Its hidden button returns in package 9 (BACKLOG) |

## How a room is put together

1. **Eight shells, not 159.** Rooms of one torch share their rings, so there is one area per torch:
   `torch-room-01`, `-03` … `-15`. A single room, `W5-N2b`, is a shell plus a short record of its own differences. Stone is the same in all eight; carpet, light and emblems tell the world.
2. **The shell is worked out from the plan.** One pure module in the SDK turns a layout into named parts (floor, tiers,
   carpet, wall, doorway). The asset service writes them to a GLB for the areas page. When a layout changes, the shell is made again, not edited.
3. **The wall goes up out of sight.** It is built 12 m high and open at the top; its stone darkens with height and is black from 10 m. It is
   seen from inside only, so in design mode one looks into the room from any side as if the near wall were not there.
4. **What lives or changes is not in the shell:** docents, emblems, light. The pedestals are part of the area since 2026-12-30, "as they are shown in the layouts" (user), each with its room code, its front to the centre.
   Their white portions glow brightly (user), in the model itself. From each rises "a very faint upward beam of light", "just enough to cause some ambient light to fill the space" (user): ui `PedestalLight.js`, on the areas page only.
   The beams are "more like a laser that is focused, but extremely dim", and "can fade into the darkness" (user): parallel, even up to 5 m, gone at 10.5 m, as wide as the white of the deck, with the deck's grey pattern rising through it as dark shapes (user), one definition for all rooms (`PedestalBeam.js`). A pedestal's beam goes out while a docent stands on it (user).
   No budget of triangles as such: what looks right and is made efficiently goes in; detail by distance comes when the rooms fill (user).
5. **Axes.** Metres, Y up, the origin on the floor under the transport disk. The door is at +X (east). Positive i is at −Z:
   seen from the centre facing the door it is on the left, where torch 1 stands.

## Decided (user, 2026-12-30)

- **Torches:** "the same dimension as created for the docents to carry", with the arrangement above the lintel "as proportional to the current
  design as possible".
- **Height:** "Vertical space should be unending, turning too dark to see after about 10m (the docents arrive via drops from this darkness)."
  There is no ceiling.
- **Stone:** "Stone floors and walls are not different between torch rooms."
- **Blocks:** "The floors and walls should consist of the same kinds of rough stone blocks as seen in the 'torch_wall' component. The blocks should have an arc to their shape, to conform to the diameter of the room, and each should appear have a unique texture, so that the eye doesn't catch similarities between them. The floor blocks should be even more curved to follow the concentric circles around the central landing pad." Made so: courses of 0.70 m on the wall, in the lengths of `torch_wall`'s blocks; rows of about 0.40 m
  on the floor. Each block has its own worn outline, shade, grime and piece of the granite.
- **The door is at floor level:** "The door should be at base floor level. That means a path should be carved out of the risers that leads to the door from the central disk." In the layouts, the drawings and the 3D rooms since 2026-12-30.
- **Outer rings' docents walk round to the west aisle:** correctness above all else (C-0003).
- **The stone is right** "in proportions and texture"; the floor "a bit darker in tone": two thirds of the light of the walls (`floor_tone`).
- **Rough enough to catch the light:** "some roughness on the stones should catch the light in an interesting way". Bevelled, worn edges are geometry; the hewn face and its
  glints are relief and roughness pictures, turned another way on every block. Judge them by torchlight close to the wall, not by even light.
- **Made by docents for docents:** the doorway has their proportions. Steps are 0.10 m, as high as a pedestal: "best for docents". Pedestals (0.50 m) and carpets (0.75 m) stay as on the docents page, "the right proportion". The aisles (1.20 and 0.90 m) are unchanged.
- **Steps and stairs beside the way to the door** (user, 2027-01-01, ADR-0042): the path of the first tier is one step above it; from each further tier stairs of 0.10 by 0.25 m are cut into the tier, and the carpet runs over them. A docent on the carpet closes it.
- **Each riser is one step.** Until 2027-01-01 no staircase was on the layouts. The entrances to side rooms (I-0015, 2026-12-21: "downward
  staircases between emblems") are settled when side rooms are designed.
- **The player walks as a docent:** "There should be a first-person walk-through mode where the player drops down onto the center disk, just like a docent, facing the door. The on-screen game controller should allow navigation through the room, only on the carpet. The player is a docent as well, so eye-level with the other docents."
- **Design mode first**, walking through a room from the player's point of view afterwards.

## The door and its torches, in numbers

Torches, flames and lintel have the proportions of `torch_wall`, 1.95 times smaller; the docents' own torch was made 1.42 times larger to match, so that it still has the
same size as those on the wall. Worked out from `torch-wall.construction.json` by Claude Opus 5.6:

| | `torch_wall` | Torch rooms |
| --- | ---: | ---: |
| Torch with its bracket, wide × high | 0.40 × 0.97 m | 0.21 × 0.50 m |
| Opening, a golden rectangle | 1.54 × 2.50 m | 1.02 × 1.65 m |
| Lintel, long × high | 5.20 × 0.56 m | 2.67 × 0.24 m |
| Columns, wide | | 0.39 m |
| Mounts from the middle, left and right | 0.65, 1.97, 3.30, 4.60 m | 0.33, 1.01, 1.69, 2.36 m |
| Mounts above the floor, from the middle outward | | 2.54, 2.41, 2.12, 1.65 m |
| Tilt | 4.3°, 12.9°, 21.4°, 30° | the same |

- The sideways distances are measured along the curved wall. The arc covers 31° of it in torch room 1, 90° in torch room 9.
- **The arch:** "The fan pattern of torches should rise higher above the entrance; the ends are fine where they are, but the arch should rise higher. The torch handles themselves should cast shadows on the wall and lintel." The shadows of torches are to be "filled with the colors of the torches on either side", and torches and flames as large as in `torch_wall` (user, 2026-12-30).
  The ends stay at 1.65 m; the crown is 0.90 m above them, half the width of the arch ÷ φ² (Claude Opus 5.6).
- **Shadows:** each fire's light casts the shadows of torches and doorway; where one light is hidden, its neighbours still shine. The light stands higher in the flame and nearer the wall than in `torch_wall`,
  so that the shadows run down to the lintel. The blocks cast none, for speed. The areas page dims its own light in such rooms.
- The mounts are worked out in `game/worlds/build_manifest.py` (`torch_fan`) and come with the layouts, so the drawings show them too.
- **The doorway is a lowercase pi**, for docents (user, 2026-12-30; words in I-0015). "There is no need to add curls to the tips of the letter, the rectangular columns supporting the lintel as before was good, but the lintel just needed to be wider. Show the opening as a golden ratio also." All of it follows from the height by the golden ratio φ (the opening: user; the rest: Claude Opus 5.6):
  width, height and lintel are as 1 : φ : φ²; a column is the width of the opening ÷ φ², the lintel as high as a column ÷ φ. Stones are `add_beam` in `TorchRoomMasonry.js`.
- The lintel is straight. In small rooms its ends come near the curved wall, so there the whole frame stands further into the room, at least 0.10 m clear of it at the ends. The opening is closed with plain dark for now.
- All eight torches burn. Which are lit, and which glow more, belongs to play (I-0004); it is for whoever draws the room to decide.

## Work packages

One repository each where that is possible. A brief is written when its turn comes.

| | Package | Repository | Done when | Needs |
| --- | --- | --- | --- | --- |
| 1 | **Shell from the plan** ([B-0001](../../briefs/B-0001-torch-room-shell.md)) | root (`sdk/game/`) | **Done 2026-12-30:** all eight shells come out without holes, with the plan's measures, tested | — |
| 2 | **Areas in the library:** a script writes the shells as GLB, with records in folder `torch rooms` (`scripts/generate_torch_rooms.js`) | asset server | **Done 2026-12-30, all eight:** torch rooms 9 and 5 are seen on the areas page; the other six follow from the same script | 1 |
| 3 | **Design mode:** a room on the areas page, seen from outside and above, turned and zoomed; docents on their pedestals, facing the centre; each part shown or hidden; docents drop out of the dark; it opens facing the door, without the preview's measuring grid, which shows through the carpet, and without the joints of the near wall, which show from outside as thin lines | ui | **Done 2026-12-30, all eight** (`src/pages/games/torchroom/`): every room with all its docents, each on their own pedestal; they fall 10 m, freely, a ring at a time | 2 |
| 4 | **Door and torches:** new stone frame, eight torches on the curved wall, burning | root, asset server | **Done 2026-12-30:** door and arc agree with the plan in all eight rooms | 2 |
| 5 | **Light:** a dark room lit by its torches and emblems; one number from 0 to 1 for how much is seen | ui | The same room at 0, 1/5, 1/3 and 1 (I-0004) | 3, 4 |
| 6 | **Emblems:** holograms that face the player; destination, Julia set, orbital; dark or radiant with mist, never fire (I-0015) | ui | Every emblem of a room, and the room's own over the disk | 3 |
| 7 | **What makes each room its own:** a record per room code: which emblem is over the disk, whose pedestal is empty, further character TBD. Side rooms and their entrances are designed separately (I-0002) | root, asset server, ui | Two rooms of one torch are told apart at a glance | 3 |
| 8 | **Docents on the carpet:** the way from every pedestal to the disk, from outer rings by the west aisle, in the middle of the carpet with tight turns (C-0003) | root, then ui | Any docent reaches the disk without a foot on stone | 3 |
| 9 | **Point of view:** walking through a room as the player, dropped onto the disk, on the carpet only, with the on-screen controller | ui | **Done 2026-12-30, all eight** (`torchroom/RoomWalk.js`): all of the carpet can be reached, each riser one step up, by the west aisle | 3 |

Packages 4, 5, 6 and 8 do not wait for one another. Later, on top of these: the torch ceremony, hyper-transit,
memory of past visits, the remote docent in the emblem.

**Order of rooms.** Torch room 9 first: the smallest, on one level, and the tightest, so its proportions show soonest.
Torch room 5 second: tiers, both aisles and a walking path. Then 1 and 3, which a first release of numbers 1 to 5
would need (I-0014), then 7, 11, 13 and 15.

**Watch.** The drop falls 2 m in 0.6 seconds today. From 10 m up a fall takes about 1.4 seconds, so package 3 needs a longer one, seen coming out of the dark.
Torch room 1 holds 33 docents, and its stone has about 188,000 triangles that count in the one budget (ADR-0034): distant blocks may need a rougher level. Eight torches that all cast live shadows would draw the room dozens of times
per frame: at most one or two should; as stored, none does. A torch has 13,500 triangles, eight of them 108,000, for things 35 cm tall: they need a rougher level
when far away. Colour is never the only sign (I-0007): the nameplates and the number of the
torch stay readable.

## Open

- Whether steps, aisles and paths should be made to docents' measure too, now that the doorway is.

## History

- 2026-12-30: written; folder "torch rooms" made on the areas page at the user's request.
- 2026-12-30, later: the user's answers: torches as carried, no ceiling, one stone, no staircases, design mode before point of view.
