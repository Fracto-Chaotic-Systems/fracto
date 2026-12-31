---
id: I-0015
title: Emblems as floor-standing holograms in amphitheatre rings
type: idea
state: concept
experiences: [torch-room]
layers: [design, presentation, content]
links: [X-0003, C-0003, I-0011, I-0012, WORLDS-MANIFEST]
updated: 2026-12-30
---

# Emblems as floor-standing holograms in amphitheatre rings

## In one line

Emblems stand on the floor on pedestals, in concentric rings that rise like an amphitheatre, and show a hologram the player can walk up to.

## The idea

The user, 2026-12-21, after seeing the plan drawings ("a great start"):

- The door on the main axis, with mirrored entities perpendicular to it, "works perfectly
  with the inline cases".
- **Emblems should be floor-standing icons rather than fixtures on a wall.** This replaces
  the earlier idea of octave emblems placed higher and smaller on the wall.
- **The difference in elevation of the concentric rings may make the layout resemble an
  amphitheatre.**
- **Rooms are outwardly expandable**: parental rings are added around the core for any
  particular world.
- **The player can walk amongst the emblems and ask the docent about their lore.**
- **Each emblem has an ornamental pedestal base and is like a hologram: it always faces
  the player directly**, whatever the viewing angle.
- **The hologram alternates between:**
  1. the rendering of the node or minibrot in question;
  2. the rendering of the Julia set for the core point of the location;
  3. an orbital diagram of the core point when calculated from 0, with animation as
     developed on the "orbital circuitry" page;
  4. interactive discussion with the remote docent, when requested.
- **Completed challenges: brightly lit.** Unmet challenges: visible but not emanating
  light, except while conversing with the remote docent, when the brightness "seems
  natural for conversation".
- **Around a victorious emblem is a sparkling, mist-like radiance** whose uppermost tip is
  tapered and in constant motion, like a candle flame.
- **No direct resemblance to fire in the emblem design**: "just a form of radiance that is
  fed by the candle, when lit".

## Decided

All from the user, 2026-12-21.

- Everything in "The idea" above.
- **The rings rise outward.** The amount is decided when the room is constructed and its
  proportions relative to the emblems can be defined.
- **The axis is an aisleway for the docents to travel**; it "should add a very dramatic
  touch as a cut scene".
- **Torch ceremony, staged in the rings:** each docent "materializes" onto its own
  pedestal, in real form, not as a hologram, holding its candle of challenge. The docents
  then proceed to tightly surround the central disk, while the arcs of light shine in
  pairs across the axis. All the candles are directed to the centre, above the centre
  plate, to ignite the world's torch.
- **Side rooms are downward staircases between emblems**, "like stadiums have points of
  entry to banks of seats". Once descended, any imaginable configuration or size of space
  is possible, without regard to the geometry above. Their number and positions are
  settled when each torch room's layout is finalized.
- **The octave is the parent of the base: 10 is the parent of 5.** Outer rings are
  therefore parental rings.
- **Which room this is:** the hologram of the room's own emblem is displayed above the
  central plate, at larger scale, to signify its prominence. At its pedestal the room's
  docent waits for the player in real form, so that pedestal is empty once the docent
  steps down from it.

Later the same night (user):

- **Each torch room has its own side-room count and positioning.** "That difference alone
  may be the most identifiable characteristic during game play (I was concerned about the
  similarity as well)."
- **Room geometry can be designed differently in each case**, according to what works
  best. Each torch room should have **individual character beyond the stated
  differences**, details TBD.
- **Each torch room remembers previous visits**: at the least, the player can store
  materials in certain rooms for easy retrieval later.
- **The centre takes turns.** When hyper-transit is requested, The Concierge has the
  primary emblem moved back to its staged pedestal, freeing the central disk. On arrival
  the player stands on the hub of the new room with all of the world's emblems in
  holographic form. When the player steps off the disk, that room's emblem moves to the
  central position, revealing the new docent standing on the now-empty pedestal, "ready
  to serve the new visitor".

## Room shell, tiers and walking paths (user, 2026-12-22)

Said while reviewing the plan layouts page:

- **Outer wall.** Each diagram gets "another concentric circle … indicating the wall surrounding
  the outer shell, spaced in a way that allows each emblem to occupy the space with the same
  surrounding 'personal space' as the inner emblems."
- **Doorway.** "The challenge doorway will be stationed along that new outer perimeter", which
  should be "a bit further away from each transport disk."
- **Lintel and torches.** "The lintel of the doorway should be linear, not curved to match the
  wall, but the arc of torches should be attached to the circular wall (this is not currently the
  way the existing torch wall is rendered, which is against a flat wall)."
- **Tiers.** "Each concentric ring of emblems should be on a higher elevation, probably just a
  step or two in height", shown on the diagrams.
- **Composition before formula.** "Pay close attention to the composition, and allow circles to
  be defined completely by the requirements of their emblem positions, and not some common
  standard formula that all layouts must obey. For example, the 13 and 15 layouts, which feature
  only one ring, should be on much larger circles to comfortably accommodate all the emblems
  side-by-side."
- **Walking paths.** "Docents will be stepping off their respective pedestals towards the center,
  then along a walkable path to an aisle, if stationed in one of the outer rings." The path is
  part of the diagrams.

Second review the same evening (user, 2026-12-22):

- **World 1.** "The ring which represents '1' is not necessary, it's implied by the central disk.
  That allows the room to compress in diameter a bit."
- **West aisle.** "The paths to nearby aisles should connect to the back as well, with a symmetric
  path to the center on the left side matching the path to the challenge doorway on the right",
  with "back row access to it for less docent walking."
- **Inline pedestals.** "The inline minibrots should be separated along the ring like the other
  elements, perhaps closer together, but straddling the axis as pairs."
- **Crowding.** The first rings of worlds 5 and 7 were "too crowded"; a ring must "comfortably fit
  the elements and the paired inline emblems."
- **Expanse.** "Empty space around the central disk should be generous in the higher worlds if
  necessary to give the rooms proper gravitas." Worlds 9 to 15 "expand to give more breathing
  room. The proportions should never feel restricted, these are sacred places like churches, so
  expanse is a positive quality to add drama."

How the layouts apply this (game-design, proposal; measures are at the top of `room_plan` in
`game/worlds/build_manifest.py`): every pedestal keeps one personal space (44 drawing units) to
every other pedestal, to the step in front and to the wall behind; a ring's radius is the smallest
that satisfies that, keeps the pair nearest the door clear of the aisle, and leaves room in front
for its step and (outer rings) a walking path. A number with no emblems of its own (1) has no
ring. The innermost ring is on the floor; each further ring is one tier above the ring inside it. Two inline pedestals stand as a pair
straddling the axis, 66 units apart, with the west aisle between them. The east aisle runs from
the doorway to the centre floor; the west aisle runs from the centre floor back to the outermost
walking path. Each outer ring's path runs all the way round on both sides, joining both aisles.
The eight torches follow the wall across the doorway, torch 1 at the positive-i end.

Choices made in the drawings that the user has not ruled on:

- A single inline pedestal stays on the axis, standing on the west aisle carpet (user: keep it there).
- A room with one ring (worlds 9 to 15) has no west aisle: its docents step straight onto the
  centre floor.
- Of an inline pair, the larger stands on the positive-i side (placeholder).
- The scale itself, and the widths of aisle, walking paths and doorway at that scale (see
  "Human scale").

## Human scale (user, 2026-12-22)

"The size of each emblem hologram will be proportional to human scale. My guess is that the Torch
15 room would measure between 6m to 7m across. It's important to establish these dimensions early
on so that all the 3D models work together when finally assembled."

The user then confirmed that "the aisles did look narrow", and asked to "refactor other things like
the stair dimensions to each ring, and the challenge door entrance to ensure they are not unusually
proportioned or the wrong sizes."

Third word on it (user, 2026-12-22, decided): "the walkway can go to the edge of the riser, and only
one step up is required. That means that steps aren't part of the diagram anymore since the riser
itself is the step up, but the carpeted walkway heading to the center disk (should be colored by
pattern hue by the way) should jag up to that riser level to fully blanket the path." Walkways
"slightly narrower as well". The aim: "a tighter and more efficient and elegant design, with an
overall coordination brought about by simple lines and a clear, functional purpose."

So, decided: one step per tier, the tier's edge being that step; walking paths run to the tier's
edge; the paths and aisles are **carpet in the world's pattern hue**; the aisle carpet runs over
each tier edge, stepping up with it, so the way to the centre is carpeted throughout.

Fourth (user, 2026-12-22, decided): "fill the basins, except for the transport disk, with the
colored carpeting. This allows the docents of higher Worlds to step directly onto the ceremonial
carpet." And: "The circular patch of carpeting around the inline 2 and in other examples through
the Worlds is not required. Just continue the carpet in a straight line towards the center disk,
and keep the singular inline emblems in the same position." The docents' rule for walking the
carpet is in C-0003.

Fifth (user, 2026-12-24, decided): "**there is no riser around the transport disk, just a circle of carpeting.** So torch room 9 should all be one level, with no
riser. This applies to all the layouts from 1-15." The innermost ring therefore stands level with that carpet, and every further ring is one step up from the
one inside it. The docents' hop is the same in every ring: 0.975 m ahead, and 0.10 m down from the pedestal.

**The pedestal (user, 2026-12-24).** "Basically a raised disk with sloping sides, about 10cm tall and 50cm in diameter. The outer sides of the pedestals should
appear to be **made of wood, but the main platform is metallic and white, as if it's a landing pad**. Along the base of each pedestal, **etched in brass, should
be the W# designation, in clearly readable text**. The generic pedestal should be **identical for all torch rooms and Worlds**, with the exception of **the light
emanating from it while the docent drops into position, which uses the torch color** when it happens."
It is the material `torch-room-pedestal` in the asset library. The docents page shows it in use, with the landing. A brass nameplate in front, only as wide as its text and half way up the side, carries the room code (ADR-0030). On the white deck the bare metal stands out: edge, rings, landing marks and rivets (user, 2026-12-24). (A fall of 2 m in 0.6 seconds, in a shaft of light that fades in 1.2: made in building.)

**Torches, height and stone (user, 2026-12-30).** The torches over the door are "the same dimension as created for the docents to carry", arranged above the
lintel "as proportional to the current design as possible". "Vertical space should be unending, turning too dark to see after about 10m (the docents arrive via
drops from this darkness)." Stone floors and walls are the same in every torch room. Each riser is one step.
**The doorway is a pi (user, 2026-12-30):** "The doorway should resemble the symbol for lowercase pi, and the proportions should be best for the docents, not average humans. The torch rooms were made by docents for docents, and not for the convenience or comfort of any other species." So it is 1.65 m high, over the tallest docent (1.37 m) the same
room as a door of 2.10 m leaves a person. Then: "There is no need to add curls to the tips of the letter, the rectangular columns supporting the lintel as before was good, but the lintel just needed to be wider. Show the opening as a golden ratio also." Two straight columns, a wide straight lintel, and an opening of 1.02 × 1.65 m. This replaces the doorway of 2026-12-22, 1.00 × 2.10 m, at human scale.
**Steps (user, 2026-12-30):** "The riser height should be best for docents, about the same as the height of the pedestals." So 0.10 m, not 0.17 m. "The pedestals and carpet width used in the docents page seemed the right proportion": those stay.
**Stone blocks (user, 2026-12-30):** "The floors and walls should consist of the same kinds of rough stone blocks as seen in the 'torch_wall' component. The blocks should have an arc to their shape, to conform to the diameter of the room, and each should appear have a unique texture, so that the eye doesn't catch similarities between them. The floor blocks should be even more curved to follow the concentric circles around the central landing pad." Numbers: [area plan](../experiences/torch-room/AREA-PLAN.md).

**The door at floor level (user, 2026-12-30).** "The door should be at base floor level. That means a path should be carved out of the risers that leads to the door from the central disk." So the east aisle no longer climbs the tiers. It is cut through them, 1.20 m wide and carpeted, between
sides of stone as high as the tier beside them. The west aisle still climbs, a step at each tier. This replaces the east aisle of 2026-12-22 in what is said above and below.

Working measures in the layouts (game-design; sizes still to be confirmed by the user). They are
set in metres at the top of `game/worlds/build_manifest.py`; plans are drawn at 13.5 mm per unit.

| Measure | Size |
| --- | ---: |
| Pedestal diameter | 0.50 m (user, 2026-12-24) |
| Pedestal height | 0.10 m (user, 2026-12-24); its white parts glow brightly, and a very faint beam rises from it, "much lighter than the drop motion, but just enough to cause some ambient light to fill the space"; "more like a laser that is focused, but extremely dim", fading only high up in the darkness, "the same diameter of the white portion of the pedestal", its grey pattern "projected through the beam"; no beam while a docent stands on it (user, 2026-12-30) |
| Personal space round a pedestal (radius) | 0.60 m |
| East aisle (doorway to centre) | 1.20 m |
| West aisle (centre to the back) | 0.90 m |
| Walking path of an outer ring | 0.75 m |
| Doorway, a pi: clear width × height, a golden rectangle | 1.02 m × 1.65 m (user, 2026-12-30; was 1.00 × 2.10 m) |
| Step up to each tier after the first | 0.10 m (user, 2026-12-30; was 0.17 m) |
| Transport disk diameter | 1.20 m |
| Centre floor, least radius | 1.80 m |
| Inline pair, centre to centre | 1.40 m |
| Torches of the arc, apart along the wall | 0.67 m (2026-12-30; was 0.25 m) |

Room diameters, wall to wall: Torch 1 17.7 m, 3 13.8 m, 5 12.0 m, 7 9.9 m, 9 6.0 m, 11 7.5 m,
13 8.2 m, 15 6.7 m. (Torch 5 is 12.4 m since the pedestals are 0.50 m.) The outermost ring of Torch 1 stands 0.68 m above the centre floor.

Still open:

- An inline pair stands 1.40 m apart, a little more than the least spacing of other pedestals, so a
  person can pass between; it is not "closer together" as first wished.
- The west aisle is narrower than the east one (0.90 m against 1.20 m).
- Hologram size is not set; the spacing leaves room for one up to about a metre wide.

## Suggestions

- The three renderings already have sources in the app: bailiwick thumbnails
  (`free_bailiwicks.thumbnail_name`; nodes have none yet), the Julia set canvas
  (ui `pages/study/points/PointsJuliaSet.jsx`) and the orbital overlay
  (ui `pages/study/StudyOrbitalDetector.jsx`, `pages/assets/surveys/SeedSurveyOrbitalOverlay.js`).
  (game-design, 2026-12-21; file names found by search, not read)
- "Radiance, not fire" keeps a clear visual difference between a lit emblem and a torch,
  so the eight torches stay the only flames. (game-design, 2026-12-21)
- The rings of emblems are common to every torch room of a world, so that part can be built
  once per world; side rooms, geometry and character are designed per room (user's
  direction, above). (game-design, 2026-12-21)
- "Stored materials" is player state and belongs to the data service under the project's
  rules; it is the first concrete item for a player state model. (game-design, 2026-12-21)

## Open questions

- With an unreleased world or octave (I-0014), is its ring present but empty or dark?
- During the torch ceremony, where the large central hologram goes while the candles meet
  above the plate.
- The existing 3D torch wall is flat; it needs rebuilding as a curved wall with a straight
  lintel (user, 2026-12-22). Built 2026-12-30: package 4 of the [area plan](../experiences/torch-room/AREA-PLAN.md).
- What "materials" are, and whether storage has limits.

## History

- 2026-12-21: captured.
- 2026-12-22: human scale: Torch 15 room guessed at 6 to 7 m across; measures reset in metres
  (aisles, paths, doorway, disk); one step per tier, carpet in the pattern hue (decided);
  Torch 15 comes to 6.7 m.
- 2026-12-22: outer wall, doorway on the wall, straight lintel, torches on the curved wall,
  tiers, composition-led ring sizes and walking paths (user). The challenge door question is
  answered: on the outer wall at the east. Later the same evening: no ring for 1, west aisle,
  inline pedestals as pairs straddling the axis, more expanse throughout.
- 2026-12-30: the door level with the centre floor, the way to it cut through the tiers (user).
- 2026-12-30: torches in the carried size, no ceiling, one stone for all (user).
- 2026-12-24: the pedestal designed and built (user). Later the same day: no riser round the transport disk (user).
