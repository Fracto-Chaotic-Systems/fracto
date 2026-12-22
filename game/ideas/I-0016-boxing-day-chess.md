---
id: I-0016
title: Boxing Day chess — pawns behind the governing pieces
type: idea
state: prototyped
experiences: [world-14-justice]
layers: [design, rules]
links: [S-0001, I-0001, I-0002, I-0012, VISION]
updated: 2026-12-22
---

# Boxing Day chess — pawns behind the governing pieces

## In one line

Chess with the pawns starting behind the higher pieces; the aim is to get as many of your pawns as possible to the other side.

## The idea

The user, 2026-12-22. It may become a formal challenge or a side-room quest. Working
names: "boxing day" chess or "woke" chess.

- **Setup:** the row of pawns stands behind the row of higher-ranked pieces, not in front.
- **Meaning:** traditional chess implies an army of expendable soldiers protecting the
  ruling classes. Here the more powerful, governing pieces protect the ordinary people,
  "which should be the case in a truly progressive social order".
- **Movement:** in all other aspects the motion dynamics of all the pieces are exactly
  the same.
- **Goal:** as many pawns as possible reach the other side, symbolic of a "common" person
  expressing agency to reach their own goals.
- **Expected course:** well before the end the governing pieces will most likely be
  eliminated, letting the pawns take over the board and reach their goals without
  interference from the higher-ups, while still able to compete and knock each other out.
- **The king:** the initial "checkmate condition is not especially fatal", since the king
  has very little power here, barely more mobility than the pawns. Capturing it early is a
  poor move because the pawns right behind it recapture.
- **Protection:** the whole row of pawns protects the royal pieces in front of them against
  strikes in their original positions. Once the governors move outward, the line of pawns
  becomes exposed and the strategy begins.
- **The opponent is a competitor, not an enemy.** Both sides look out for the best results
  for themselves, so there is no moral ambiguity about attacking competitors "in the
  marketplace" and removing them from the board, even if this ends in pawns against pawns.

## What the player does

placeholder — plays one side against an opponent (who or what is not stated).

## Mathematics

None stated. The mirrored-pair rule of the worlds (I-0012) suggests the same game played
from the other side.

## Decided

All from the user, 2026-12-22.

- The idea as described above.
- **Governors may not capture pawns.** Letting them do so "is inherently unfair and
  downright cruel when viewed through the implied symbology"; the game has "civilized
  guardrails that prevent punching down".
- **For pawns to pass pawns, they must take each other out.** "It's ruthless, but the
  playing field is equal and it's a game of competition."
- **Arrival:** a pawn that reaches the other side steps off the board to be counted at the
  end, so a fellow pawn can land on the same square.
- **First move:** a pawn may move two squares on its very first move, as in regular chess.
- **No castling.**
- **No swapping or substitution of pieces** (no promotion); results are final.
- **Result:** when the board is clear, the player with the most pawns at the goal wins. A
  tie is possible when the counts are equal.
- The user expects nothing like stalemate: "as in life, it all plays out to the end where
  no pieces are left on the board". (See the analysis below: this needs a rule to hold.)
- Players who know only traditional chess strategy may be at a disadvantage, from the
  habit of pursuing other goals.

Second round of rulings (user, 2026-12-22):

- **Name: Boxing Day.**
- **Leftover governors may stay.** Blocking pawns without being able to overcome them is
  "very symbolic of governance impeding change or personal will", and keeps them useful.
- **A locked board still has a result:** win or tie is decided by the number of pawns that
  crossed the line.
- **The king is an ordinary governor**, "with all the status and no real power". It can be
  captured; clearing it off the board "is like ridding a nuisance". No check or checkmate.
- **Pawns may capture governors**: "the whistleblower phenomenon", though only against the
  opponent's.
- **Governors have two jobs:** eliminating each other, and blocking the progress of the
  common folk. Blocking is expected to be common, since a governor can travel quickly to a
  problem area; ultimately they can only "dance around the problem while avoiding attacks
  from other pawns".
- **No en passant.**
- **Why it belongs in this game:** the dynamics of chess change radically from simply
  altering the initial conditions, plus refinements. "This is the essence of chaos": the
  experts are stumped by the altered strategy, the little guy wins when the tables are
  turned, and the pieces representing authority can only seriously hurt each other or
  block real progress.
- **Opponent and engine:** whatever avatar appears across the board, "our first priority
  is creating an engine for a player to compete against fairly, and with a sliding scale
  of difficulty". The user asked whether `fracto-ai-server` can handle the moves.

## Analysis (game-design, 2026-12-22; start position checked with a chess library)

White: pawns on rank 1, pieces on rank 2. Black: pawns on rank 8, pieces on rank 7.

- **Neither king is attacked at the start**, so there is no check or checkmate in the
  opening position. A queen cannot take the king on move one.
- **Five captures are available on the first move:** queen takes queen (with check), each
  rook takes the rook facing it, and each bishop takes a rook on the far corner. Every one
  is recaptured by a pawn from behind (the queen also by the king), as the user described.
- **No pawn can move at the start**: each is blocked by its own piece.
- **Every file is blocked head-on.** A pawn meets the enemy pawn of its file and neither
  can pass, so no pawn can ever arrive unless something is captured.
- **Home pawns are defended only from the front.** A pawn on its home row is guarded by
  the pieces standing ahead of it; pawns do not guard each other there. Once the governors
  leave, an enemy rook or queen reaching that row can take pawn after pawn.

## Its place in the game (user, 2026-12-22)

- Boxing Day chess is the basis of an entire world: **14, justice**. Each challenge there
  wins a new way to limit governors, and the final challenge is a duel with the grand
  master, the docent of 14. See [X-0004](../experiences/world-14-justice/STATE.md).

## Final rulings (user, 2026-12-22)

- **Indefinite states end play.** Positions that can only repeat are "like stalemate
  (actually a form of orbital, in that the state transitions inevitably lead to a finite
  set of repeated conditions)" and "necessarily lead to end of play".
- **First move is decided outside game play; the engine is prepared for both.**

- **No return (added after the first simulations):** "If a move results in a board
  configuration that has already been encountered, then it should be disallowed as a
  return to a previous condition." It may prevent the tendency to shuffle governors
  aimlessly to block progress, and "returning to a previous state is a defining
  characteristic of a periodic cycle, which aligns with the orbital themes in the
  grand-scale of the overall project".

The complete rules are in [S-0001](../specs/S-0001-boxing-day-chess.md) (revision 2).

## Built (2026-12-22)

- `sdk/game/BoxingDayRules.js` (rules) and `sdk/game/BoxingDayEngine.js` (computer opponent,
  five levels), with 29 tests in `test/game/` (`npm run test:game`) and a self-play script.
- Not yet playable by a person: there is no board in the UI.

## Guardrails on governors (2026-12-22)

The user asked for all three candidate limits to be adjustable in the code, and decided
that adjusting them is a set of player skills ([I-0017](I-0017-skills-that-limit-governors.md)).
They are rule 14 of S-0001: quiet limit, governor move budget, blocker limit (recall).

Level 3 against level 3, 100 games each, same seeds, no-return rule in force.

Both sides bound equally:

| Setting | Pawns across per side | Scoreless games | Ties | Average plies | Usual ending |
| --- | ---: | ---: | ---: | ---: | --- |
| defaults (quiet 40, others off) | 2.4 | 8 | 20 | 172 | quiet limit |
| quiet 16 | 1.6 | 31 | 37 | 115 | quiet limit |
| budget 30 | 2.2 | 4 | 16 | 131 | no moves left |
| budget 12 | 2.1 | 1 | 13 | 97 | no moves left |
| blocker limit 6 | 2.4 | 7 | 21 | 154 | mixed |
| blocker limit 2 | 2.3 | 11 | 22 | 145 | mixed |
| quiet 20, budget 20, blocker 4 | 2.1 | 15 | 28 | 105 | no moves left |

Only black's governors bound (white holds the skill):

| Setting | White wins | Black wins | Ties | Across (white / black) |
| --- | ---: | ---: | ---: | --- |
| none (defaults) | 33 | 47 | 20 | 2.2 / 2.5 |
| blocker limit 2 on black | 66 | 20 | 14 | 3.0 / 1.6 |
| budget 12 on black | 69 | 19 | 12 | 3.2 / 1.7 |
| both on black | 82 | 12 | 6 | 3.7 / 1.6 |

What they show:

- **As skills, the guardrails work well.** Binding only the opponent's governors turns an
  even game into a clear advantage, and two skills together are stronger than one.
- **A governor move budget is the best way to shorten the game.** At 12 moves each, games
  are 97 plies instead of 172, almost never scoreless, and end because nobody can move,
  not on a timer.
- **A shorter quiet limit alone makes things worse**: it cuts games off before pawns get
  through (more scoreless games and ties).
- **Applied to both sides, no guardrail raises the number of pawns across.** It stays near
  2 to 2.5 per side. With governors curbed, the pawns still block each other head-on, so
  the ceiling comes from the pawn structure, not from governors.
- The 100 games share seeds across settings, so differences between rows are more reliable
  than any single row; the defaults row's 33 to 47 split is within chance.

## Effect of the no-return rule (game-design, 2026-12-22)

Same script and seeds, before and after the rule.

| Equal levels | Pawns across per side | Games with nobody across | Ties | Average plies |
| --- | --- | --- | --- | --- |
| 1 v 1 (200 games) | 3.1 → 3.3 | 1 → 0 | 34 → 38 | 163 → 170 |
| 2 v 2 (200) | 3.0 → 3.1 | 0 → 0 | 30 → 37 | 130 → 144 |
| 3 v 3 (200) | 1.7 → 2.2 | 47 → 19 | 60 → 37 | 140 → 170 |
| 4 v 4 (30) | 2.2 → 2.8 | 1 → 0 | 2 → 1 | 133 → 162 |

- **It helps where it was needed.** In stronger play more pawns get across, and games in
  which nobody crosses fall from 47 to 19 in 200 at level 3.
- **It does not stop the shuffling.** A governor may not go back, but it has many fresh
  squares to go to, so blockades still hold. Most stronger games now end on the quiet
  limit (131 of 200 at level 3) instead of by repetition.
- **Games got longer**, because repetition no longer cuts them short: about 145 to 170 plies.
- The difficulty scale still holds: level 3 won 96 of 100 against level 1, level 4 won 30
  of 30 against level 2.

## First simulation results, before the no-return rule (game-design, 2026-12-22)

Self-play, first mover alternating. "Across" is pawns across per side, per game.

| Pairing | Games | Stronger side wins | Ties | Across (stronger / weaker) |
| --- | ---: | ---: | ---: | --- |
| Level 2 v level 1 | 200 | 145 | 20 | 3.8 / 2.1 |
| Level 3 v level 1 | 200 | 199 | 1 | 4.1 / 0.4 |
| Level 4 v level 2 | 60 | 60 | 0 | 4.7 / 0.4 |

| Equal levels | Games | First mover wins | Second mover wins | Ties | Across per side | Games with nobody across |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 v 1 | 200 | 81 | 85 | 34 | 3.1 | 1 |
| 2 v 2 | 200 | 85 | 85 | 30 | 3.0 | 0 |
| 3 v 3 | 200 | 81 | 59 | 60 | 1.7 | 47 |
| 4 v 4 | 30 | 13 | 15 | 2 | 2.2 | 1 |

What they show:

- **The difficulty scale works.** Each step up wins clearly against lower levels.
- **The first move matters little** at low levels and modestly at level 3 (81 wins to 59);
  the level 4 sample is too small to say.
- **Better play means fewer pawns across.** Careless play gets about 3 pawns across per
  side; level 3 gets under 2, and in almost a quarter of level 3 games nobody crosses.
  Governors block, the board locks, and play ends by repetition.
- **Boards rarely clear.** Between equal levels 3 and up, fewer than 5% of games end with
  no pawns left; about 60% end by repetition. The picture of a game that "plays out to the
  end where no pieces are left" holds for casual play, not for strong play.
- **Games are long:** about 130 to 160 plies, much of it governors moving while nothing
  can progress.
- **A lone blocker cannot hold.** Because a move is compulsory, a single governor guarding
  a pawn's path must eventually step aside unless its side has a spare move elsewhere.
- The engine's evaluation is untuned, so these numbers describe this engine as much as the
  game; they are a baseline for comparing rule changes.

## Suggestions

- (Accepted 2026-12-22: governors do not capture pawns.)
- (Retirement of governors was proposed and not taken up: leftover governors stay and block.)
- **Engine:** a classical search engine written as a pure module in `sdk/game/`, not a
  language model. Legal-move generation plus depth-limited search gives lawful, instant,
  repeatable play; difficulty slides with search depth and a controlled error rate. It can
  run in the browser or be served by `fracto-ai-server`, which can add the opponent's
  voice and commentary but should not choose the moves. This matches the AI server
  roadmap's rule that game rules validate anything a model proposes. (game-design, 2026-12-22)
- **The king finds a purpose:** it is the one piece that guards three home pawns at once
  and loses little by staying with them. (game-design)
- **Stepping aside:** a governor that stays in front of its pawn blocks that pawn, so the
  governors must move away for the people to advance, and are then no longer guarding.
  That tension is the game. (game-design)
- **Mirrored pair:** play the same position from the other side for the reflected torch
  room; it also cancels the first-move advantage. (game-design)
- **Pillar 1:** a practised chess player has an obvious advantage here, which is the case
  the two-player test (I-0001) warns about. It may sit better as a side-room quest, or
  need a scoring rule that rewards something other than tactical skill. (game-design)
- **First use of `sdk/game/`:** the rules are small enough to write as a tested module and
  simulate, to measure first-move advantage, how many pawns usually arrive, game length and
  how often play locks up, under each candidate ruling. (game-design)

## Open questions

- Starting values for the guardrails, and the values at each skill level (I-0017).
- Whether more pawns should get across in an even game. If so the lever is the pawns
  themselves (how they pass each other), not the governors.
- Which avatar plays the opponent.
- A playable board on the feature tests page.

## History

- 2026-12-22: captured, analysed, ruled on, specified (S-0001), built in `sdk/game/` and simulated.
