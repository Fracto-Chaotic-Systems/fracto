---
id: I-0027
title: Harmonic speech — the clans talk in music
type: idea
state: concept
experiences: [main-arc, torch-room]
layers: [design, content, presentation]
links: [VISION, LORE, I-0026, I-0006, I-0004, I-0007, I-0024, C-0003, ADR-0028]
updated: 2026-12-24
---

# Harmonic speech — the clans talk in music

## In one line

Every world has the same music built on its own tonic; docents live by the fractions between those tonics, and speak in them.

**This is a new side of the world and is being designed with care.** Only what stands under Decided is settled.

## The idea

The user, 2026-12-24, first:

- "The idea of **music being a form of communication, using only selected harmonics**, should be explored in more detail."
- "When communicating to other clans, **a unique tonal framework is created that incorporates both harmonic systems**."
- "'**Harmonious**' clan interactions will involve the more common factors like 3 and 5, whereas the **dissonant** combinations of 11 and 13 could
  be more difficult to reconcile."

And then:

- "The separate World harmonic systems should be thought of consisting of **exactly the same musical structures, except that each calls its own tone the
  'tonic'**."
- "**A caroler singing in the key of C, next to another singing in the key of G**, will in most cases agree on the scales being used. When the major key of C
  is mixed against the major key of E, there are still some corresponding notes, but the differences are starting to accumulate."
- "All of these tonal relationships should be calculated in terms of **the fractional quantity, not the chromatic 'well-tempered' equivalents**. In many
  cases there are close congruences between pure harmonic intervals that are grouped together by the equally-tempered note arrangements, but that should not
  occur in the music generated here."
- "This discussion is more about **how the docents incorporate the rational number system into their very existence, and it's the basic reason the game is
  called 'Fracto'**."

## Decided (user, 2026-12-24)

- One musical structure for all worlds; each world's own tone is its tonic.
- All music in the game uses pure harmonic tones, reckoned as fractions ([ADR-0028](../../docs/decisions/0028-game-music-in-pure-ratios.md)). How is for later;
  so are the limits of MIDI.
- Notes that are close but not equal stay different notes.
- Multiplying is not the only way to a note. The fourth is the tonic **divided by 3** (4/3 after two octaves up). 11 does not stand in for it.
- 3 and 5 give traditional classical harmony; 7 is close to the dominant seventh; harmonics up to 10 lie near the chromatic notes, 11 does not.

## Mathematics

Computed exactly by [world_keys.py](../characters/docents/music/world_keys.py). Octaves are ignored throughout.

**The two carolers.** World 1 and World 3 each sing a major scale on their own tonic:

| | do | re | mi | fa | sol | la | ti |
| --- | --- | --- | --- | --- | --- | --- | --- |
| World 1 (C) | 1 | 9/8 | 5/4 | 4/3 | 3/2 | 5/3 | 15/8 |
| World 3 (G) | 3/2 | 27/16 | 15/8 | 1 | 9/8 | 5/4 | 45/32 |

- **Five of seven notes are exactly the same:** 1, 9/8, 5/4, 3/2, 15/8.
- **The final tone differs,** as the user says: 45/32 (F sharp) where World 1 has 4/3 (F).
- **One more differs that a piano hides:** the A. World 1 has 5/3, World 3 has 27/16. They are 81/80 apart, about a fifth of a semitone. This is one of
  the user's "close congruences": here the two clans hear two notes.

**World 1 and World 5 (C and E)** share three of seven: 5/4, 5/3, 15/8.

**The same step gives the same friendship.** Only the fraction between two worlds matters. 3 to 9 and 5 to 15 are the same step as 1 to 3, so those pairs
also share five of seven. 3 and 5 themselves are 5/3 apart and share three.

**The major scale has no place for 7, 11 or 13.** It is made only of 2, 3 and 5. If every world used it, Worlds 7, 11 and 13 would share not one exact note
with any other world, only near misses.

**A scale made of the eight torches always leaves a meeting place.** If the shared structure is 1, 3, 5, 7, 9, 11, 13, 15 on each tonic, any two worlds a and b
have the note a × b in common: b's place in a's scale is a's place in b's. Some pairs share more (1 and 3 share three). Which structure is meant is open (Q30).

**Dividing looks back.** From World 3, World 1 is one third: the fourth. In the same way World 3 is the fourth of World 9, and World 5 of World 15.
Multiplying goes out from home, dividing returns.

**Colour is reckoned the same way.** Fracto's hue is the fraction of log2 of the number (`sdk/FractoColors.js`), which is also a note's place within the octave.

## Ideas to weigh (Claude, 2026-12-24; none adopted)

- **A docent has no absolute names for notes.** Everyone calls their own tone 1 and names all else by its fraction. Two docents name the same sound differently,
  and both are right; to translate is to multiply by the fraction between their worlds.
- **The 81/80 as a misunderstanding.** Two friends of Worlds 1 and 3 agree on nearly everything, and there is one word, the A, that each hears as slightly wrong.
- **Greeting by finding the common notes;** agreement sung as the note a × b, "ours".
- **Someone may stand between:** 12, an octave of 3, lies halfway from 11 to 13.
- **World 1** is a tonic like any other, so it need not be the clan that says least, as was proposed before (Q24).
- **The note nobody sings:** neighbouring torches differ by 2, and the ear hears that difference: relation.
- Octaves as generations; hair keeping time with the singing; colour standing in for pitch, for those who cannot hear (I-0007).
- The player's voice growing by a note with each torch; a challenge of finding the common note.

## The first study

`The clans in harmony.mp3` and [clan_music.py](../characters/docents/music/clan_music.py) were made before the second set of statements. The tuning is
pure, but every clan is placed on one common home instead of singing from its own tonic, so its table of 21 meetings is **not** the measure of how worlds agree.

## Open questions

Q24 and Q27 to Q33 in [LORE.md](../LORE.md#to-discuss).

## History

- 2026-12-24: captured, computed and made audible.
- 2026-12-24: put on the user's foundation (own tonics, fractions only); earlier extensions returned to ideas to weigh; Q24 reopened.
