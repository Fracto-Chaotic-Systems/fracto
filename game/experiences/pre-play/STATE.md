---
id: X-0001
title: Before active play
type: experience
state: active
experiences: [pre-play]
layers: [design, presentation, state, content]
links: [ADR-0005, ADR-0009]
updated: 2026-12-20
---

# Before active play — current state

Everything that has to happen between opening Fracto and the moment the player
controls the game.

## Now

- A first flow chart exists in [FLOW.md](FLOW.md): 16 steps, of which 9 are built,
  2 partial and 5 placeholders.
- Built today: prelude, confirmation, content loading and entry into flight.
  A normal page load skips straight to play; the prelude runs only after
  Settings → control → Reset game.

## Decided

- Nothing specific to this experience yet.

## Suggestions (not decided)

- Treat the flow's placeholder steps as the list of questions for the first design session.

## Next

- Design session with the user: premise, then walk the flow and replace placeholders.

## Open questions

- Is there a new-player path distinct from a returning one?
- What does the player choose before play, if anything (destination, experience, character)?
- Is progress saved, and what is restored on return?
- Should the prelude run on every start, the first start only, or on request?

## Linked items

- [FLOW.md](FLOW.md)
