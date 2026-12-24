---
id: I-0019
title: Latitude for absurdity — following a player's oddball choices to their logical end
type: idea
state: concept
direction: true
experiences: [world-14-justice, main-arc]
layers: [design, rules, content]
links: [VISION, I-0018, I-0016, S-0001, C-0003]
updated: 2026-12-22
---

# Latitude for absurdity — following a player's oddball choices to their logical end

## In one line

Players who test the boundaries, or act in bad faith to see what happens, are answered with game states that grow more and more absurd, instead of being pushed back onto the scripted path.

## The idea

The user, 2026-12-22:

- "It should be accepted that some players will test the boundaries of the system, or
  otherwise operate in bad faith to see what happens if outrageous situations are pursued."
- "In order to honor the spirit of disruption that some enthusiasts of chaos choose to
  explore, there should be provisions for game states that increasingly prove absurd."
- Example: a player deliberately loses every game of chess so many times that the masters
  swap in "progressively less and less capable opponents, until a Level 1 player is
  offered, who doesn't appear (comedically) to even know the purpose of the game, making
  it impossible to lose".
- "This apparent loss of capability may not be due to a player's inability, as much as
  their fascination with pushing boundaries, and may also be an important aspect of the
  game that draws people into the experience."
- "Most video games don't allow much latitude beyond the well-scripted path to victory,
  but this game should allow those boundaries to be crossed, while pursuing the logical
  outcome of those oddball player decisions, no matter how ridiculous."

## Decided

All from the user, 2026-12-22.

- The game provides for increasingly absurd states and follows oddball decisions to their
  logical outcome.
- **Every world has provisions for players to be subversive in ways unrelated to pursuing
  game goals.** Example: "it may be possible to break out of a side room somehow and walk
  down a sandy beach, in defiance of the objective of the room in question".
- **Some excursions act like "cheat codes"**: backroom passages or other secret outcomes
  that appear when certain disruptive decision-making patterns are exhibited. Details TBD.
- **Each world has this acceptance of out-of-bounds conditions built in**, "if only with a
  single example as with the chess masters".
- **Any win earns the torch.** "Winning against any opponent deserves the torch, no matter
  how absurd the win. Many people play for the sense of accomplishment, but many others
  just want to have fun in their own way and we should be grateful for the time and not
  cast the shame of defeat."
- **Refusing to win is not punished.** "All we can do in that situation is let the player
  'win' by stalling progress indefinitely. If that's their personal goal, we shouldn't
  even try to stop them."

## Built for the chess example (game-design, 2026-12-22)

- The engine has a **level 0** opponent "of last resort", who does not seem to know what
  the game is for. It gives the game away: it never sends a pawn across while it has any
  other move, and otherwise plays the move that is worst for itself.
- Checked by simulation, 100 games each:
  - the weakest ordinary level against level 0 wins all 100;
  - level 0 against level 0, which stands for a player who is also trying to lose, ends
    0 to 0 every time, after the quiet limit. A player cannot lose to it, and cannot make
    it win.

## Suggestions

- The 0 to 0 result is the absurd end state itself: two sides politely refusing to win. It
  deserves its own scene, for instance the docents, CCTV and the firefly reacting to a
  duel in which nothing can happen. (game-design, 2026-12-22)
- A stalled duel simply stays available: the player can replay it for ever, leave to fly,
  or come back; nothing counts down and nothing is lost. (game-design, 2026-12-22)
- Every challenge specification gets a short "Out of bounds" section naming at least one
  designed way to defy it and where that leads, so the provision is not forgotten when
  challenges are written. (game-design, 2026-12-22)
- It fits the theme: a deterministic system pushed far from its usual conditions behaves
  strangely but lawfully. (game-design)
- Fair play still holds: absurd outcomes are the player's own doing, never a trap. (game-design)

- Inside the story: every outcome is an expression of reality, so the docents must catalog the absurd ones too (I-0022). (Claude, 2026-12-24; stands unless the user objects)

## Open questions

- The out-of-bounds example for each world other than 14.
- What "disruptive decision-making patterns" the game watches for, and how a secret
  passage reveals itself.
- Whether excursions such as the beach connect to anything, or are places simply to be in.

## History

- 2026-12-22: captured; level 0 built and simulated.
