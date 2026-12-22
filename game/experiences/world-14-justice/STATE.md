---
id: X-0004
title: World 14 — justice (the Boxing Day world)
type: experience
state: exploring
experiences: [world-14-justice]
layers: [design, rules, content, presentation, state]
links: [I-0016, I-0017, S-0001, X-0002, X-0003, C-0003, WORLD-07]
updated: 2026-12-22
---

# World 14 — justice: current state

The challenges of 14, built on Boxing Day chess: each wins a new way to limit governors,
and the last is a duel with the grand master.

## Now

- Stated by the user; nothing built as a world. Boxing Day chess itself exists as tested
  rules and an engine with three adjustable guardrails (`sdk/game/`, S-0001).
- In the working selection, 14 has **11 torch rooms from 6 designs**: three nodes and two
  freeform minibrots, each with its reflection, and one inline minibrot. See the 14 ring in
  [../../worlds/WORLD-07.md](../../worlds/WORLD-07.md).

## Decided (user, 2026-12-22)

- **The work on Boxing Day chess is the basis of an entire world.**
- **Each challenge of that world involves some new way to limit "governors"**: bureaucrats,
  administrators and other leaders of authoritarian structures, including religious,
  class, media and governmental forms.
- **It must be an even number**, since chess is an adversarial contest (two players, a
  binary result). **The best candidate is 14, justice.**
- **Each challenge deals with fairness and a just result to conflict.**
- **The final challenge is a Boxing Day chess duel with the grand master himself, the
  docent of 14.** The limitations the player has won constrain the master, "but with the
  guardrails won in the other challenges, it should be a satisfying victory for a player
  of any level".

Further rulings (user, 2026-12-22):

- **Same rules for both.** There should be a reasonable expectation of victory even for
  poor players, but the rules cannot differ between master and player. The gap is filled
  by an **ally** who gives clues in the final match: see [I-0018](../../ideas/I-0018-the-ally.md).
- **Torch.** The 14 torch has its own set of powers but looks the same as 7. The ceremony
  gives no extra prize for even-numbered torches.
- **The grand master** is a presiding docent. Presiding docents are the docents of inline
  minibrots; 14 has one inline room in the working selection, so one presiding docent.
- **Built out of order.** World 14 was designed first "due to the randomness of the
  creative process". When world 7 (value) is built, the existing world 14 "should work as
  a logical extension of that basis". Detail added here will need reconciling with
  adjacent parts of the story as it evolves.

- **The ally** is a firefly earned in one of this world's challenges; in some challenges
  the goal is to capture the firefly that can help against the grand master (C-0004).
- **Order:** the eleven rooms are met largest first; the inline room, with the grand
  master, is last. See the 14 ring in `worlds/WORLD-07.md`.
- **After repeated failures** the master "tires" and hands the duel to a less capable
  docent (I-0018).

- **Out of bounds (I-0019):** a player who loses on purpose meets ever weaker docents, down
  to one who gives the game away; any win earns the torch; refusing to win is not punished.

## The theme as it stands (read from `backup/wordnet-mappings (2).csv`, exported 2026-11-01)

- 14 = 2 × 7, **justice: the quality of being just or fair**; note: "relation x value. The
  value of how entities are treated in relation to one another".
- Its base is 7, **value**. The live table may have changed since the export.

## Suggestions (not decided)

- **Fit with the rooms.** Five mirrored pairs and one inline room suggest five guardrails,
  each won in a pair of rooms, and the duel in the inline room, which has no reflection
  and so suits a single final opponent. (game-design, 2026-12-22)
- **Five forms of authority for five pairs**, from the user's list plus one: governmental,
  religious, class, media, and administrative (bureaucracy). Three guardrails exist
  (I-0017: courts, legislation, term limits); two more would be needed. (game-design)
- **The reflected room reverses the roles.** In one room the player wins a limit on
  governors; in its mirror the player plays under that limit, to learn what it costs.
  Same materials, reversed. (game-design)
- **First test of "any level"** (simulation, 30 games each, the weakest engine level as
  the player against level 4 as the master): see the table in I-0017. (game-design)

## Next

- The user's view on the points under Open questions.
- A playable board on the feature tests page, so the duel can be tried by hand.

## Open questions

- The individual challenges: which form of authority and which guardrail each one covers.
- Who the ally is, and how clues are given (I-0018).
- World 7 (value), which 14 must extend, has not been discussed.

## Linked items

- [I-0016](../../ideas/I-0016-boxing-day-chess.md), [I-0017](../../ideas/I-0017-skills-that-limit-governors.md),
  [S-0001](../../specs/S-0001-boxing-day-chess.md), [../torch-room/STATE.md](../torch-room/STATE.md)
