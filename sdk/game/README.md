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

Tests: `npm run test:game`.
