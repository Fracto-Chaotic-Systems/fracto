---
id: I-0027
title: Harmonic speech — the clans talk in music
type: idea
state: concept
experiences: [main-arc, torch-room]
layers: [design, content, presentation]
links: [LORE, I-0026, I-0006, I-0004, I-0007, I-0024, C-0003]
updated: 2026-12-24
---

# Harmonic speech — the clans talk in music

## In one line

Each clan speaks in the harmonic of its number; when two clans meet, they build a small scale that holds both.

## The idea

The user, 2026-12-24:

- "The idea of **music being a form of communication, using only selected harmonics**, should be explored in more detail."
- "When communicating to other clans, **a unique tonal framework is created that incorporates both harmonic systems**."
- "'**Harmonious**' clan interactions will involve the more common factors like 3 and 5, whereas the **dissonant** combinations of 11 and 13 could
  be more difficult to reconcile."

**Listen:** `Claude outputs/characters/docents/music/The clans in harmony.mp3` (73 s): the scale 0:00, 3 meets 5 0:10, 11 meets 13 0:23, the
same with 3 between them 0:38, all eight 0:56. Made by [clan_music.py](../characters/docents/music/clan_music.py), which also prints the tables below.

## Mathematics

**A clan's note is its colour.** Fracto's hue for a number is the fraction of log2 of the number, turned round the colour wheel (`sdk/FractoColors.js`,
I-0004). Musical pitch within an octave is the same fraction. One turn of the wheel is one octave, and 100 cents are 30 degrees. Nothing needs to be
assigned: every world has had its note since it had its colour.

| Clan | Note above home (cents) | Hue | Known as |
| ---: | ---: | ---: | --- |
| 1 | 0 | 0° | home |
| 3 | 702 | 210° | the pure fifth |
| 5 | 386 | 115° | the pure major third |
| 7 | 969 | 290° | the natural seventh, lower than a piano's |
| 9 | 204 | 61° | the whole tone |
| 11 | 551 | 165° | between fourth and tritone, on no piano |
| 13 | 841 | 252° | between two sixths, on no piano |
| 15 | 1088 | 326° | the major seventh |

**A meeting has four notes: home, mine, yours, ours.** For clans a and b these are 1, a, b and a × b. The fourth is not in either language. It is the
product, which is already the game's rule for combining torches and colours ("mixed colours give the colour of the product", VISION).

- **3 with 5: ours is 15.** That is itself a clan. Clan 15 is born of the meeting of 3 and 5, and speaks for both.
- **5 with 7: ours is 35**, the number on the user's treasure chest (I-0004). The chest could open to a chord.
- **11 with 13: ours is 143.** It belongs to no clan and lies far from everything.

**All 21 meetings, measured.** Roughness is how much the four notes and their overtones rub (smaller is smoother); distance is how large the numbers are
once what they share is taken out (smaller is closer kin).

| | Meeting | Roughness | Distance |
| --- | --- | ---: | ---: |
| smoothest | 3 × 5 | 0.115 | 3.9 |
| | 3 × 7 | 0.131 | 4.4 |
| | 3 × 9 (kin) | 0.135 | 1.6 |
| middle | 11 × 13 | 0.176 | 7.2 |
| roughest | 9 × 15 (kin) | 0.247 | 3.9 |
| farthest | 13 × 15 | 0.182 | 7.6 |

- **The user's ear is confirmed:** 3 with 5 is the smoothest of all, and 11 with 13 is among the three farthest apart.
- **Two kinds of difficulty.** Strangers such as 11 and 13 have little in common; that is distance. Close kin such as 9 and 15 rub, because their notes lie
  side by side; that is roughness. Families quarrel, strangers misunderstand.

**The note nobody sings.** Two notes sounded together make the ear hear a third, at the difference of the two. Neighbouring torches (3 and 5, 5 and 7, up to
13 and 15) all differ by 2. So whenever two neighbouring clans meet, what appears between them is the number 2: **relation**, which has no torch and
no world of its own.

## Decided

- The quoted statements: music as communication, a framework made of both systems, and which meetings are harmonious. (user, 2026-12-24)

## Extensions (Claude, 2026-12-24; they stand unless the user objects)

- **Greeting.** Each says home, own note, home. Then each tries the other's note. Then both together, and "ours" sounds. Among kin this takes a breath; strangers
  slide about to find the note, and may give up. (extends I-0006)
- **Agreement is the fourth note.** Docents of different clans have not understood each other until "ours" has been sung. It is their handshake,
  their promise and their signature. (extends the product rule, VISION)
- **Relation is present in every meeting of neighbours,** heard and sung by nobody. (extends the lore of 2, VISION)
- **Someone may stand between.** 12, an octave of clan 3, lies exactly halfway from 11 to 13. With it the steps are even, and the two can walk toward
  each other. Clan 3 are the natural go-betweens. (extends I-0024)
- **World 1 is understood by all and says the least.** Its clan has only home and its octaves: rhythm, height and warmth, but no words of difference.
  (answers Q24)
- **Octaves are generations.** The same note higher or lower is the voice of parent or child. (extends "the octave is the parent", I-0015)
- **Hair keeps time.** The roll of the hair follows the pulse of the singing, so the music can be seen. (extends C-0003, gestures)
- **Colour is the note, seen.** The same angle shows as a hue and sounds as a pitch, so either can stand in for the other when one is missing. (extends I-0007)

## Suggestions (Claude, 2026-12-24; rules of play, for the user to decide)

- **The player's voice grows by one note with every torch,** from home alone to the full scale. What the player can say and understand is what
  they hold.
- **Partial understanding, heard:** in another clan's phrase the notes the player holds ring clear, the others are blurred. This would answer how partial
  understanding is shown (I-0006).
- **A challenge of finding "ours":** two clans that cannot agree, and the player who must find the note between them, by listening and by colour.
  It asks for observation, not musical knowledge (pillar 1).

## Open questions

Q27 to Q29 in [LORE.md](../LORE.md#to-discuss).

## History

- 2026-12-24: captured, computed and made audible.
