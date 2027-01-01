# sdk/game

Executable game rules, shared by the UI, the AI service and tests through
`@fracto/sdk/game/*.js`. Design documents and specifications are in the root `game/`
folder (ADR-0024); each module here names the specification it implements.

Modules here are pure: no rendering, storage, network or UI imports. Randomness is always
passed in, so play can be replayed exactly.

| File | Purpose |
| --- | --- |
| `BoxingDayRules.js` | Boxing Day chess rules (`game/specs/S-0001-boxing-day-chess.md`): start position for either first player, legal moves, applying a move, pass, end of play and result, text helpers for positions and moves. States are frozen; `apply_boxing_day_move` returns a new state. |
| `BoxingDayEngine.js` | Computer opponent for Boxing Day chess: depth-limited search over the rules module with levels 1 to 5 plus a level 0 that gives the game away (`BOXING_DAY_LEVELS`), `choose_boxing_day_move`, a seedable random generator and `play_boxing_day_game` for self-play. |

`RoomCodes.js` makes and reads the names of torch rooms, `W5-N2b` (root ADR-0030): world, kind and count, above or below the axis.

`TorchRoomShell.js` works out the fixed parts of a torch room from its layout (`game/experiences/torch-room/AREA-PLAN.md`, brief B-0001):
`torch_room_shell(layout)` gives floor, tiers, disk, carpet, its edges and wall as arrays of numbers in metres, and the places of emblems, door and torches;
`TorchRoomMasonry.js` lays its stone: rough blocks cut to the curve of wall and floor, no two alike, always the same for the same room.
`torch_room_floor(layout, x, z)` says what one stands on and how high, on the stairs beside the way to the door too (ADR-0042). Door at +X, positive i at −Z.

Notes for maintainers:

- A board is an array of 64 entries, index 0 = a1 and 63 = h8, holding a piece letter
  (upper case white, lower case black) or `null`.
- There is no check, so every move a piece can make is legal; governors (non-pawns) may
  capture only governors.
- `history` in a state holds board keys since the last pawn move or capture. A move that
  would reproduce one of them is illegal (the no-return rule); only quiet governor moves
  can, so only those are tested.
- Guardrails on governors (`limits` in a state; `boxing_day_limits`): the quiet limit, a
  per-side budget of quiet governor moves, and a per-side limit on turns spent directly in
  front of one enemy pawn, after which the governor is recalled. All default to the values
  in `BOXING_DAY_RULES`; the per-side form lets a player's skills bind only the opponent.
- `advise_boxing_day_move` is the ally: given a move the player is about to make it returns
  no comment, a mild strategy warning, a forceful threat warning with the overlooked reply,
  or (when the position is dire) the move it would play. Thresholds are in
  `BOXING_DAY_ADVICE` (`game/ideas/I-0018-the-ally.md`).
- The engine's evaluation is deliberately simple and untuned. Change it together with a
  simulation run (`test/game/simulate_boxing_day.js`).

## World layouts

`WorldLayouts.js` is generated: `WORLD_LAYOUTS` holds the proposed torch-room layout of each
torch world (1, 3 … 15) as data. `plan` is the room: centre floor, wall, aisle, doorway and
the arc of torches (angle on the wall, height, tilt; `torch_scale`, their size to the library's `fire-torch`), with the lintel in `plan.door`; `plan.passage` is where the way to the door, level with the centre floor, is cut through the tiers. Each ring (the base number, then its octaves) has its tier, radius, riser
and walking path, and each emblem its order of play, code, label, kind, angle (0 = the door at the
east, positive = the positive-i side), stack position on the axis, name, magnitude, mirror, core and first octave points and display window on the map.
Lengths are plan units; `plan.metres_per_unit` is the working human scale (13.5 mm per unit,
Torch 15 room about 6.5 m across; not yet confirmed). The sizes are worked out per world from what its emblems need (`room_plan` in the script). Do not edit it by hand. Change
`game/worlds/selection.json` and run `python game/worlds/build_manifest.py` from the repository
root. The UI's Games "layouts" page draws from it (`servers/fracto-ui/src/pages/games/layouts/`).

Tests: `npm run test:game`.
