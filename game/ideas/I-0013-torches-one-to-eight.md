---
id: I-0013
title: Torch configurations — odd torches, torches 1 to 8, and the hybrid
type: idea
state: concept
direction: true
experiences: [main-arc, torch-room]
layers: [design, rules, content]
links: [VISION, X-0002, X-0003, I-0004, I-0009, I-0012, WORLDS-MANIFEST]
updated: 2026-12-21
---

# Torch configurations — odd torches, torches 1 to 8, and the hybrid

## In one line

Replace the odd-numbered torches (1, 3 … 15) with torches 1 to 8, one per number, and keep 9 to 16 for version 2.

## The idea

The user, 2026-12-21: "Test an alternative configuration of just 8 torches, numbered 1-8,
because each World should be better represented, and the odd-numbered torch system is
starting to look too complex. If 1-8 works better, then 9-16 should be the version 2."

Also stated the same day, for either configuration:

- The first release should be **about half** the first proposal's 108 challenges.
- Each world's class of emblems is chosen **within its own number, by magnitude, "no
  matter how small"**; take **a roughly equal amount for each world, with a slight
  increase for higher numbers**.
- The inclusion rules will be adjusted back and forth until each number gets equal coverage.

## The hybrid (user, 2026-12-21, later the same day)

"I would like a hybrid design that may take some iteration to define completely."

- The shared colours of 1, 2, 4 and 8 are "a great point"; that "is not a problem in the
  odd-numbered 1-15 design". The hybrid keeps the **odd-numbered torches 1 to 15**.
- **Each world should have at least 12 challenges, or the most that its cardinality has
  available**: "all the available possibilities up to about 12, plus or minus, allowing
  that certain pairings should be honored".
- **For each numeral, all of the nodes connected to the main cardioid should be included
  if possible**; if those numbers are excessive, to be discussed further.
- **Reflected challenges use the exact same materials, reversed in some way**: a racetrack
  would be the same track in the reversed direction, or a mirrored path, "or some other
  variety that is inconsequential to the complexity of development".
- **A mirrored pair could and should be developed at one time**, for consistency of story
  and efficiency of process. The total "may be attainable" with enough cost sharing.

Rule changes the same evening (user):

- **The even numbers get the same treatment as the odd ones.** "This will not exactly
  double the counts because in many cases the numbers are consumed by equivalents. So the
  overall count is expected to be about 120, which is acceptable, though ambitious."
- **The inline, circular nodes representing patterns 2, 4, 8 and 16 are added to the
  manifest.** Their exact coordinates can be derived theoretically, since they are not in
  the bailiwicks table.
- **Freeforms should be better represented: each world should have at least two.**
- The user will check the current database for inline 13 and 15 minibrots, which should
  exist but may not have been identified yet.

Configuration C applies these to every number 2 to 16: every main-cardioid node, the
derived inline node where there is one, the largest inline minibrot, at least two freeform
entries, then further entries by magnitude while the world stays within 12 rooms.

| Number | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Torch rooms | 1 | 1 | 3 | 6 | 12 | 11 | 11 | 12 | 11 | 11 | 15 | 12 | 16 | 11 | 12 | 14 | 159 |
| Designs | 1 | 1 | 2 | 4 | 7 | 6 | 6 | 7 | 6 | 6 | 8 | 6 | 8 | 6 | 6 | 8 | 88 |

Notes on C (game-design, 2026-12-21):

- **159 rooms.** "Consumed by equivalents" (clarified by the user): some of the six node
  positions of 6 are represented by 2 and 3, and many even-pattern counts are already
  counted in lower patterns. The table already works this way: a node is listed once, under
  its lowest-terms pattern, so nothing further is removed. The user accepts 159 as "a good
  start"; the first round will probably be a subset (see [I-0014](I-0014-segmented-rollout.md)).
- 2, 3 and 4 are limited by what exists: 1, 3 and 6 rooms.
- 11, 13 and 16 exceed 12 because all their nodes plus two freeform entries are required.
- "At least two" freeform means two unique definitions, giving four torch rooms (confirmed).
- 12, 13 and 15 have no inline minibrot in the dump.
- Derived inline nodes (core point on the real axis; magnitude to the next doubling):
  2 at −1 (0.311), 4 at −1.310702641337 (0.0708), 8 at −1.381547484432 (0.0154),
  16 at −1.396945359705 (0.00331). Computed by Newton's method on the period equation.

## The first two configurations

All three are generated in [../worlds/MANIFEST.md](../worlds/MANIFEST.md); A and B at about 54 challenges.

| | A: odd torches, numbers 1 to 16 | B: torches 1 to 8 |
| --- | --- | --- |
| Numbers played | 16 | 8 |
| Torches | 1, 3, 5, 7, 9, 11, 13, 15 | 1, 2, 3, 4, 5, 6, 7, 8 |
| Torch rooms per number (3 and up) | 3 to 5 | 3, 5, 9, 11, 11, 13 |
| Total challenges | 53 | 54 |
| Numbers with no torch | 2, 4, 6 … 16 | none |

## What B changes in what is already recorded (game-design, 2026-12-21)

- **Simpler order:** every number won lights a torch; "numbers won with no trophy" disappears.
- **Better coverage:** worlds 5 to 8 get 9 to 13 rooms each instead of 3.
- **Small worlds stay small:** 3 has only 3 catalogued rooms and 4 has 5, so the early
  worlds are short in either configuration, which suits "earlier rounds simple and fewer".
- **Colour:** by the app's pattern hue, 1, 2, 4 and 8 share one hue (red) and 3 and 6 share
  another. Eight torches would show only four distinct hues: red ×4, 210° ×2, green,
  purple. The octave would have to be told apart another way (luminance was the user's
  earlier thought for 24 versus 3), or the torch colours would need their own rule.
- **Statements to revisit if B is chosen:** "2 shares torch 1"; even numbers as octaves
  with no torch; octave torch rooms opening after the base torch; the 10 torch from the 5;
  the 16 challenges as final bosses and the inline 16-node ending (I-0009); the resonance
  formula's treatment of factors of 2 (I-0004).
- **Themes:** 2, 4, 6 and 8 would each need a full world theme in the worlds table.
- **Existing work:** the `torch_wall` component and the SDK fire palette use cardinalities
  1, 3 … 15.

## Decided

- Test B alongside A; if B works better, 9 to 16 become version 2. (user, 2026-12-21)
- About half the size; selection within each number; roughly equal with a slight
  increase. (user, 2026-12-21)

## Suggestions

- In B the octave relationship can remain as lore and kinship (2, 4, 8 are the family of
  1; 6 is the parent of 3) without being a rule about who gets a torch. (game-design, 2026-12-21)
- In B the ending could be the inline 8-node on the real axis, the third doubling from 1,
  keeping the "return to the home base" shape of I-0009. (game-design, 2026-12-21)

## Open questions

- The final challenges (the 16s and the inline 16-node) in the hybrid.
- Inline minibrots for 12, 13 and 15 (the user is checking the live database).
- The layout proposals in `worlds/WORLD-NN.md`: axis and door, stacked inline entries,
  octave rings.

## History

- 2026-12-21: captured; A and B generated for comparison; hybrid C added the same evening.
