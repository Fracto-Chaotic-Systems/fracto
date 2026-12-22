---
id: I-0013
title: Alternative under test — eight torches numbered 1 to 8
type: idea
state: concept
direction: true
experiences: [main-arc, torch-room]
layers: [design, rules, content]
links: [VISION, X-0002, X-0003, I-0004, I-0009, I-0012, WORLDS-MANIFEST]
updated: 2026-12-21
---

# Alternative under test — eight torches numbered 1 to 8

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

## The two configurations

Both are generated in [../worlds/MANIFEST.md](../worlds/MANIFEST.md) at about 54 challenges.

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
  1; 6 is the child of 3) without being a rule about who gets a torch. (game-design, 2026-12-21)
- In B the ending could be the inline 8-node on the real axis, the third doubling from 1,
  keeping the "return to the home base" shape of I-0009. (game-design, 2026-12-21)

## Open questions

- Which configuration.
- In B, how the four torches of the red family are told apart.
- In B, what the final challenge is.

## History

- 2026-12-21: captured; both configurations generated for comparison.
