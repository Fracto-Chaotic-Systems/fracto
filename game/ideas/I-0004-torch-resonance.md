---
id: I-0004
title: Torch resonance
type: idea
state: concept
experiences: [torch-room, main-arc]
layers: [design, rules, presentation]
links: [X-0003, X-0002, I-0003, VISION]
updated: 2026-12-20
---

# Torch resonance

## In one line

A torch the player holds lights up, and glows in, the torch rooms of numbers related to it: fully for its own number and octaves, dimly for other harmonics.

## The idea

As the user described it (2026-12-20):

- The torches are limited to the eight. But **to see within a harmonic torch room you
  need the base torch, because of its "resonance"**.
- **The arc-shaped display of torches over the door to a room's main challenge has all
  8 torches, with only some of them lit.**
- **The resonating torch is displayed with a more prominent glow**, perhaps.
- When visiting a torch-9 room, **the 3-torch glows slightly brighter** because of the
  resonance, even though 9 is not purely harmonic (not an octave of 3).
- **A recurring visual motif:** resonating torches work in related environments,
  though dimly. With a 3-torch the player could only dimly light up a world-15 torch
  room, "if you were allowed in there in the first place".

## What the player does

placeholder — carries the torches already lit; on entering a torch room, sees how well
each one lights the room and which ones glow on the arc over the door.

## Mathematics

Divisibility between the torch's number and the room's number (harmonics and octaves;
see GLOSSARY). No SDK module yet.

## Decided

All from the user, 2026-12-20.

- Eight torches only; octave rooms have no torch of their own.
- The base torch is what lets the player see inside its harmonic torch rooms.
- The arc over the challenge door shows all eight torches, some lit, resonating ones
  glowing more.
- **The resonance rules "look good"**: own number strongest; octave full; other multiple
  dim; unrelated none.
- **Fractions:** in a world-15 torch room the 3-torch alone gives 1/5 of the
  illumination and the 5-torch alone gives 1/3. Held together they give exactly 100%,
  "not more or less".
- **Torch 1 is always available but of limited use**, "like the wooden sword in the
  first Zelda".
- **Light is sometimes an integral part of the game logic.**
- **Combining torches makes a composite illumination.** Example: holding a 7-torch next
  to a 5-torch opens a treasure chest with "35" written on it. This is how numerals are
  worked into the story.
- **Assumed knowledge:** all players know the basic multiplication table, or can be
  tutored on it in a conveniently located torch side room.
- **Colour combines by multiplication, not by real-world blending.** Mixing 5 (green)
  with 7 (purple) gives the colour for 35, a yellow-ochre hue.
- **The formula below stands "as it currently stands until a decision is made about the
  influence of octaves".**
- **Octaves need consideration.** As factors of 2 increase, other qualities besides
  intensity might change. The number 24 should look different from the number 3 in some
  observable way, if not in hue then perhaps in luminance.
- **No shared-factor light:** a 9-torch shows total darkness in a 15 room.
- **But a common factor could cause other lighting effects**: see the reverse shadow, [I-0008](I-0008-reverse-shadow.md).
- **Numbers on the flames:** a quick button press on a controller may draw the numbers
  on the flames, to remind any player of their values or combinations, disability or not.
- **Eligibility counts as full light.** If the player is eligible for a given torch, that
  "should qualify as being able to see at 100% illumination in that World". (user, 2026-12-21)
- **Octave torches.** Winning an octave (10) holds the ceremony again. A 10 torch looks the
  same as a 5 but is much more capable and influential, and shows "10" when the player
  requests flame identities. (user, 2026-12-21)
- **Even-numbered torches (2026-12-22):** the 14 torch has its own set of powers but looks
  the same as 7, and the ceremony gives no extra prize for even-numbered torches.
- **Story use:** resonance also governs communication; see [I-0006](I-0006-resonant-language.md).

## Suggestions

- **Formula (provisionally accepted, pending the octave decision).** Combine the held
  torches that divide the room's number `n` into their least common multiple `P`. Remove
  the factors of 2 from `n` to get its base `b`. Illumination is `P / b`.
  - room 15: torch 3 → 1/5; torch 5 → 1/3; both → 100%; torch 9 → darkness.
  - room 10: torch 5 → 100%. room 9: torch 3 → 1/3; torch 9 → 100%.
  - room 2 or 4: torch 1 → 100%. room 15 with torch 1 only: 1/15.
- **What the app's colours already do (read from `sdk/FractoColors.js`, 2026-12-20).**
  The pattern hue is the fractional part of log2 of the number, as an angle on the colour
  wheel. Two consequences:
  - Multiplying numbers adds their hue angles. 5 is 115° (green), 7 is 290° (purple),
    and 115 + 290 − 360 = 45°, which is the hue of 35 (46° by the SDK's rounding,
    yellow-ochre). The stated colour-mixing rule is therefore already how the colours work.
  - Doubling does not change the hue at all: 3, 6, 12 and 24 are all 210°. The octave is
    exactly the part of the number the hue ignores, so luminance (or another quality) is
    free to show it. 3 is octave 1 of its hue; 24 is octave 4.
- **These hues are also musical notes:** pitch within an octave is the same function (I-0027). (Claude, 2026-12-24)
- Hues of the eight torches by this function: 1 → 0° red, 3 → 210°, 5 → 115° green,
  7 → 290° purple, 9 → 61°, 11 → 165°, 13 → 252°, 15 → 326°.
- A specification should wait for the octave decision.

## Open questions

- Eligibility changes the formula: the world the player has reached in order is fully lit
  whatever torches are held, so fractions apply only to rooms visited out of turn. Confirm.
- With octave torches (5 becoming 10), the formula's "remove the factors of 2" step needs
  revisiting: what can a 10 torch do that a 5 cannot?
- **The influence of octaves:** which observable quality changes with each factor of 2
  (luminance, flame size, sound, something else), and whether illumination in an octave
  room should stay 100% from the base torch alone.
- How many torches can the player hold or combine at once?

## History

- 2026-12-20: captured from the design session; rules accepted and fractions, combination and colour stated the same day.
