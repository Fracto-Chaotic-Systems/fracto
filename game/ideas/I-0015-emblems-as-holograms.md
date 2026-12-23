---
id: I-0015
title: Emblems as floor-standing holograms in amphitheatre rings
type: idea
state: concept
experiences: [torch-room]
layers: [design, presentation, content]
links: [X-0003, C-0003, I-0011, I-0012, WORLDS-MANIFEST]
updated: 2026-12-22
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
ring. Each ring is one tier above the ring inside it. Two inline pedestals stand as a pair
straddling the axis, 66 units apart, with the west aisle between them. The east aisle runs from
the doorway to the centre floor; the west aisle runs from the centre floor back to the outermost
walking path. Each outer ring's path runs all the way round on both sides, joining both aisles.
The eight torches follow the wall across the doorway, torch 1 at the positive-i end.

Choices made in the drawings that the user has not ruled on:

- The innermost ring also stands on a tier, one step above the centre floor.
- A single inline pedestal stays on the axis, so in a room with outer rings it stands in the west
  aisle, which is drawn widening round it.
- A room with one ring (worlds 9 to 15) has no west aisle: its docents step straight onto the
  centre floor.
- Of an inline pair, the larger stands on the positive-i side (placeholder).
- Steps per tier ("a step or two") is not fixed; the drawings show one riser per tier.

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
  lintel (user, 2026-12-22). Not started.
- What "materials" are, and whether storage has limits.

## History

- 2026-12-21: captured.
- 2026-12-22: outer wall, doorway on the wall, straight lintel, torches on the curved wall,
  tiers, composition-led ring sizes and walking paths (user). The challenge door question is
  answered: on the outer wall at the east. Later the same evening: no ring for 1, west aisle,
  inline pedestals as pairs straddling the axis, more expanse throughout.
