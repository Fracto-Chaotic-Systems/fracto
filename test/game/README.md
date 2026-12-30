# test/game

Tests for the game rules in `sdk/game/` (design in the root `game/` folder).

| File | Purpose |
| --- | --- |
| `boxing_day_rules.test.js` | Rules of Boxing Day chess, one test per rule and worked example of `game/specs/S-0001-boxing-day-chess.md`. |
| `boxing_day_engine.test.js` | The computer opponent: legal moves at every level, reproducible play, sensible choices, deeper levels doing better. |
| `torch_room_shell.test.js` | The torch room shells: sound triangles, no holes, stone blocks never above their measure and no two alike, the level way to the door, carpet over the risers of the west aisle, wall and doorway, the doorway's frame and torches, places of the emblems, for all eight layouts. |
| `simulate_boxing_day.js` | Not a test. Self-play between two levels, printing wins by first and second mover, pawns across, game length and how games end. Run by hand: `node test/game/simulate_boxing_day.js 100 3 3`. |

| `simulate_boxing_day_ally.js` | Not a test. A weak player advised by the ally against a stronger opponent: wins, and how often the ally spoke. `node test/game/simulate_boxing_day_ally.js 20 1 4 --guard`. |

Run the tests with `npm run test:game`.
