---
id: I-0017
title: Skills that limit governors
type: idea
state: concept
experiences: []
layers: [design, rules, state]
links: [I-0016, S-0001, VISION]
updated: 2026-12-22
---

# Skills that limit governors

## In one line

The limits on what governors may do in Boxing Day chess are skills the player acquires; each skill tightens a guardrail on the opponent's governors.

## The idea

The user, 2026-12-22:

- All three guardrail options "should be scalable in the code at this stage of
  development, so that the best combination of guardrails can be understood".
- "The adjustment of these limits should be separate skills possessed by the player, and
  by acquiring the skills that limit governors (for example, the way legislation and the
  courts limit the executive branch) then a player is better able to succeed at boxing
  day chess, or at least end the game more quickly."

## What the player does

placeholder — earns a skill elsewhere in the game; in a later game of Boxing Day chess the
opponent's governors are bound by a tighter limit.

## Mathematics

None. The three guardrails are defined in [S-0001](../specs/S-0001-boxing-day-chess.md),
rule 14: quiet limit, governor move budget, blocker limit.

## Decided

- Guardrails are adjustable, and their adjustment is a set of separate player skills.
  (user, 2026-12-22)

## Suggestions

- Three skills, one per guardrail, each with levels (game-design, 2026-12-22):
  - the blocker limit as the **courts** (an injunction: a governor may not obstruct one
    citizen indefinitely);
  - the governor move budget as **legislation** (a cap on what the executive may do);
  - the quiet limit as **term limits** or an election clock (the game ends sooner).
- This is the first concrete instance of "every challenge builds on the previous one by
  acquiring skills" (`VISION.md`), and of player state that must be stored. (game-design)
- The code already takes each limit per side, so a skill can bind only the opponent.

## Open questions

- Where each skill is earned.
- Whether the opponent can hold the same skills against the player's governors.
- The values at each skill level; see the simulation table in I-0016.

## History

- 2026-12-22: captured.
