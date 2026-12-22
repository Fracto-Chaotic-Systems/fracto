---
id: I-0018
title: The ally — a lifeline in the final duel
type: idea
state: concept
experiences: [world-14-justice]
layers: [design, rules, presentation]
links: [X-0004, I-0016, I-0017, S-0001, VISION]
updated: 2026-12-22
---

# The ally — a lifeline in the final duel

## In one line

An ally who has promised to help the player in the final match offers clues, so that even a poor player has a reasonable expectation of winning under the same rules as the master.

## The idea

The user, 2026-12-22:

- "There should be a reasonable expectation of victory even for poor players, but the
  rules cannot be different for the master and the player either."
- "The gap can be filled by having an 'ally' that has promised to help the player out
  during the final match."
- "Since our game engine has perfect information about its own direction, the ally could
  offer clues that give the more challenged players an advantage, or 'lifeline' to victory."
- "Forming an alliance to foil a competitor is not unfair, and should be framed as a
  justified response to asymmetrical conflict."

Second round (user, 2026-12-22):

- **Warnings are the better approach**, "because the player still feels agency in the
  decision for any move". In dire circumstances the ally may make strong suggestions "that
  should ultimately make the difference".
- **Two strengths of warning.** "Warnings about imminent threats that may be unseen by the
  player should be more forceful than warnings that the player's strategy appears to be
  wrong or non-existent. Try to find that balance."
- **The most direct path to victory after repeated failure.** If enough is known about how
  allies and guardrails affect the outcome, the engine should find the most direct path to
  victory for the player after a certain number of failed challenges. Example: after three
  failures in a row the master may "tire of these struggles" and give the challenge over
  to a less capable docent, so the ally gives level 4 advice against an opponent capable
  of only level 3 play, and the player can move on to the next world.
- **The ally is a firefly**, earned by a deed in one of the same world's challenges. See
  [C-0004](../characters/C-0004-fireflies.md).

## What the player does

placeholder — during the duel, asks the ally (or is offered) a clue about the move to
make; decides whether to follow it.

## Mathematics

None. The clue comes from the same engine that plays the master (`sdk/game/BoxingDayEngine.js`).

## Decided

- The rules are the same for master and player. (user)
- Warnings, forceful for imminent threats and milder for strategy; strong suggestions only
  in dire circumstances. (user)
- After repeated failures the opponent gets weaker (the master hands over to a lesser
  docent). (user)
- The ally is a firefly earned within the world. (user)
- The gap for weaker players is closed by an ally's clues in the final match. (user)
- The alliance is framed as a justified response to an asymmetrical conflict. (user)

## Suggestions

- The engine can already supply a clue: its own choice for the player's side at any level.
  A clue can be a full move, the piece to move, or only the region of the board, so its
  strength is adjustable. (game-design, 2026-12-22)
- The ally is a source like any other under pillar 3: its clues are honest but can be
  partial, and the player still chooses. An ally who must be earned in an earlier
  challenge of world 14 would tie the alliance to play. (game-design)
- The number of clues available could itself scale with what the player has won.
  (game-design)

## How much help is needed (simulation, game-design, 2026-12-22)

The weakest engine level (level 1, half of whose own moves are random) stands in for a
poor player against the level 4 master, 24 games each. On a share of the player's moves,
chosen at random, the ally supplies the level 4 move and the player follows it.
"Guardrails" means a budget of 12 and a blocker limit of 2 on the master's governors.

| Moves guided by the ally | Guardrails on the master | Player wins | Master wins | Ties | Clues per game |
| ---: | --- | ---: | ---: | ---: | ---: |
| 25% | yes | 0 | 24 | 0 | 14 |
| 50% | no | 2 | 22 | 0 | 36 |
| 50% | yes | 2 | 19 | 3 | 29 |
| 75% | no | 4 | 19 | 1 | 56 |
| 75% | yes | 8 | 14 | 2 | 46 |

- **Clues scattered at random are an inefficient lifeline.** Even guided on three moves in
  four, with guardrails, this stand-in wins only a third of its games; one careless move
  in four undoes the rest.
- **Guardrails and the ally add up**: at 75% the guardrails double the wins.
- The stand-in is harsher than a real beginner, who does not move at random half the time.
- **A warning is likely worth more than a suggestion.** An ally who speaks up when the
  player is about to make a costly move would spend clues only where they matter. This has
  not been simulated yet.

## Built (2026-12-22)

`advise_boxing_day_move` in `sdk/game/BoxingDayEngine.js` judges a move the player is
about to make and returns one of:

| Advice | When | What the player is told |
| --- | --- | --- |
| none | the move is close to the best | nothing |
| strategy (mild) | over three plies it is at least 250 worse than the best | that the plan looks wrong |
| threat (forceful) | the opponent's very next reply gains at least 150 | that there is a threat, and which reply carries it out |
| suggestion (dire) | even the best move leaves the player 800 or more behind | the move the ally would play |

Units are the engine's evaluation: an arrival is 1000, a pawn roughly 60 to 250. A warning
never names a better move. The thresholds are in `BOXING_DAY_ADVICE` and are starting values.

## Does the warning ally give a weak player a fair chance? (simulation, 2026-12-22)

The weakest engine level stands in for a poor player (white). After a forceful warning it
thinks again, up to three times; after a mild one it thinks again half the time; a dire
suggestion it follows. Guardrails on the opponent throughout (budget 12, blocker limit 2).
16 games per row, so the numbers are rough.

| Opponent level | Ally | Player wins | Opponent wins | Ties | Ally speaks, per game (threat / strategy / suggestion) |
| ---: | --- | ---: | ---: | ---: | --- |
| 4 (the master) | warnings only | 2 | 12 | 2 | 9 / 1 / 0 |
| 4 | warnings and dire suggestions | 3 | 12 | 1 | 6 / 2 / 10 |
| 4 | the same, more sensitive (80 / 120) | 2 | 10 | 4 | 14 / 1 / 7 |
| 3 (a lesser docent) | warnings and dire suggestions | 3 | 9 | 4 | 12 / 2 / 13 |
| 2 | warnings and dire suggestions | 11 | 4 | 1 | 10 / 9 / 1 |
| 1 | warnings and dire suggestions | 15 | 1 | 0 | 18 / 11 / 1 |
| 3 | player follows the ally's level 4 move every time | 19 of 20 | 1 | 0 | every move |

- **Warnings alone do not close a large gap.** Against the master, or the next docent
  down, this stand-in still loses most games. Its trouble is not a few blunders that a
  warning can catch but many small aimless moves that no single warning covers.
- **The user's example holds when the advice is followed as advice:** level 4 guidance
  against a level 3 opponent wins 19 games in 20.
- **With warnings only, the opponent must drop to level 2** before this stand-in is
  favoured (11 wins in 16), and at level 1 it wins nearly always.
- **The balance of the two warnings:** at the starting thresholds, forceful warnings come
  6 to 18 times a game and mild ones 1 to 11 times, out of about 60 player moves. Making
  them more sensitive doubled the forceful warnings without more wins.
- A real beginner is better than this stand-in, so these are a floor, not a forecast.

A ladder that reaches "the most direct path to victory" (proposal, game-design):

| After | Opponent | Ally |
| --- | --- | --- |
| first attempts | the master (level 4) | warnings; suggestions only when dire |
| 3 failures in a row | a lesser docent (level 3) | the same, and names its move whenever asked |
| further failures | level 2, then level 1 | the same |
| a player who keeps losing on purpose | level 0, who gives the game away (I-0019) | bemused |

## Open questions

- (Settled 2026-12-22: clues are shown by the firefly's body language and light-signal
  dances; it speaks only small talk. See C-0004.)
- Whether the master knows about the ally.
- How many failures trigger the handover, and how far the opponent's level may drop.

## History

- 2026-12-22: captured.
