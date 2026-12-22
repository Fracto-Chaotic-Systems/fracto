---
id: S-0001
title: Boxing Day chess — rules and engine
type: spec
state: prototyped
revision: 4
experiences: []
layers: [rules]
links: [I-0016, VISION]
updated: 2026-12-22
---

# Boxing Day chess — rules and engine

## Purpose

Specifies idea [I-0016](../ideas/I-0016-boxing-day-chess.md) exactly enough to test and to
play against a computer opponent. Implemented in `sdk/game/BoxingDayRules.js` and
`sdk/game/BoxingDayEngine.js`; tests in `test/game/`.

## Terms

- **Governor:** any piece that is not a pawn, the king included (GLOSSARY).
- **Ply:** one move by one player.
- **Far row:** the row a side's pawns are travelling to (the opponent's pawn row).
- **White / black:** the two sides. White's pieces start on ranks 1 and 2.

## State

| Field | Meaning | Start |
| --- | --- | --- |
| `board` | 64 squares, a1 first; a piece letter or empty | see rule 1 |
| `turn` | side to move | chosen outside the game (rule 2) |
| `arrived` | pawns across, per side | 0 and 0 |
| `quiet_plies` | plies since the last pawn move or capture | 0 |
| `history` | board configurations since the last pawn move, capture or recall | the start board |
| `limits` | the guardrails in force for this game (rule 14) | defaults |
| `governor_moves_used` | non-capturing governor moves made, per side | 0 and 0 |
| `blocking` | for each governor directly in front of an enemy pawn, the own turns it has ended there | none |

## Rules

1. **Setup.** Each side's eight pawns stand on its home row (white rank 1, black rank 8).
   Its governors stand on the next row in the usual order (white rank 2, black rank 7).
2. **First move.** Who moves first is decided outside the game. The rules and the engine
   accept either side.
3. **Movement.** Every piece moves as in chess, except as stated below.
4. **No check.** There is no check or checkmate. The king is an ordinary governor and may
   be captured; play continues.
5. **Governors capture only governors.** A governor may not capture a pawn. Pawns of either
   side block its path.
6. **Pawns capture pawns and governors**, diagonally forward, as in chess.
7. **First move of a pawn.** From its home row a pawn may move two squares, if both squares
   are empty.
8. **No en passant. No castling. No promotion.**
9. **Arrival.** A pawn that moves onto the far row, by a step or a capture, leaves the board
   and adds one to its side's count. The square it reached is left empty.
10. **No return.** A move may not produce a board configuration that has already occurred
    in the game, whoever's turn it was. (Only a governor's non-capturing move can do so,
    since pawn moves and captures cannot be undone.) Returning to a previous state is the
    mark of a periodic cycle, an orbital, and is not allowed.
11. **Compulsory move.** A player who has a legal move must make one. A player with none,
    including one whose every move would be a return, passes. A pass does not count as a
    return.
12. **End of play.** Play ends when any of these holds:
    - `no_pawns`: no pawn of either side is on the board;
    - `no_moves`: neither side has a legal move;
    - `no_progress`: the quiet limit (rule 14; 40 plies by default) has passed with no pawn
      move, capture or recall.
13. **Result.** The side with more pawns across wins. Equal counts are a tie. Pieces still
    on the board do not count.

14. **Guardrails on governors.** Three limits can be set for each game. The second and
    third are set per side and govern that side's own governors.
    - **Quiet limit:** play ends after this many plies with no pawn move, capture or recall.
    - **Governor move budget:** the number of non-capturing governor moves a side may make
      in the whole game. When it is spent, that side's governors may only capture.
    - **Blocker limit:** the number of consecutive own turns a governor may end directly in
      front of the same enemy pawn. If it ends one more turn there it is recalled: removed
      from the board. A recall counts as progress.

## Numbers

| Guardrail | Default | Range | Notes |
| --- | ---: | --- | --- |
| `quiet_ply_limit` | 40 | whole number ≥ 1 | Twenty moves each; a starting value. |
| `governor_move_budget` | none | none, or whole number ≥ 0, per side | Off unless set. |
| `blocker_turn_limit` | none | none, or whole number ≥ 1, per side | Off unless set. |

The limits are meant to be driven by the player's skills (see
[I-0017](../ideas/I-0017-skills-that-limit-governors.md)): a skill tightens a limit on the
opponent's governors. Simulation results for different settings are in I-0016.

## Engine

- Looks ahead a fixed number of plies and scores positions by pawns across first, then by
  each pawn's advance and whether its file ahead is clear, then by governors remaining.
- Uses the rules module for every move, so it cannot make an illegal one, and it has no
  information the player lacks.
- Chooses at random between equally good moves, so games differ. The random source can be
  seeded to replay a game exactly.

| Level | Plies ahead | Chance of a random move |
| ---: | ---: | ---: |
| 0 | 1 | gives the game away: never crosses while it has another move, and otherwise plays its own worst move |
| 1 | 1 | 50% |
| 2 | 1 | 15% |
| 3 | 2 | 5% |
| 4 | 3 | 0% |
| 5 | 4 | 0% |

- **The ally.** `advise_boxing_day_move` judges a move the player is about to make: no
  comment, a mild strategy warning, a forceful threat warning naming the overlooked reply,
  or, when the position is dire, the move the ally would play. Thresholds are in
  `BOXING_DAY_ADVICE`; see [I-0018](../ideas/I-0018-the-ally.md).

## Worked examples

All are tests in `test/game/boxing_day_rules.test.js`.

1. **Opening.** No pawn can move. Five captures exist: a2xa7, h2xh7 (rook takes rook),
   d2xd7 (queen takes queen), c2xh7 and f2xa7 (bishop takes rook).
2. **Governor and pawn.** White rook d3, black pawn d5: the rook may go to d4 but not to d5
   or beyond.
3. **Pawn takes governor.** White pawn d3, black rook d4, pawn c4, queen e4: the only moves
   are d3xc4 and d3xe4.
4. **Arrival.** White pawn a7 moves to a8: it leaves the board and white's count is 1.
5. **Locked board.** White pawn a3 facing black pawn a4, nothing else: neither side can
   move; play ends at once and the counts decide.
6. **Lone blocker.** White rook e1 in front of black pawn e2, white to move, nothing else:
   the rook must move, and the pawn then arrives. A blockade needs a spare move elsewhere.
7. **No return.** White rook a1, black rook h8, a locked pawn pair. After a1-b1, h8-g8,
   b1-a1 (allowed: the black rook has moved, so the board is new), black may not play
   g8-h8, which would restore the starting board.

8. **Budget.** With a budget of 2, a side that has made two quiet governor moves may still
   capture with a governor but may not otherwise move one.
9. **Recall.** With a blocker limit of 2, a rook that ends three consecutive own turns in
   front of the same pawn is removed at the end of the third.

## Out of bounds

- A player who keeps losing is given weaker and weaker opponents, down to level 0, who gives
  the game away. Any win, even against level 0, counts in full (I-0019).
- A player who also refuses to win reaches a 0 to 0 result every time. Nothing is taken
  away; the duel stays available for as long as the player likes.

## Out of scope

Presentation, the opponent's avatar and voice, which world or side room it belongs to, and
storage of results.

## Test plan

- Rules: `npm run test:game` (34 tests: rules and engine).
- Simulation: `node test/game/simulate_boxing_day.js <games> <white level> <black level>
  [--quiet=N] [--budget=N] [--block=N]` (add `-white` or `-black` to limit one side).
  Results of the first runs are in I-0016.
- Play: not yet playable; needs a board on the feature tests page.

## Revisions

- 4 (2026-12-22): engine only: the ally's advice and a level 0 opponent that gives the game
  away. Rules unchanged.
- 3 (2026-12-22): three adjustable guardrails on governors (quiet limit, move budget,
  blocker limit), per game and per side, at the user's request.
- 2 (2026-12-22): the user ruled that a move may not return the board to a configuration
  already encountered. Ending by repetition is removed, since repetition cannot occur.
- 1 (2026-12-22): first version, from the user's rulings of the same day.
