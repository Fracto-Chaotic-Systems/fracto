---
id: I-0006
title: Resonant language
type: idea
state: concept
experiences: []
layers: [design, content, rules]
links: [I-0004, I-0026, I-0027, VISION]
updated: 2026-12-24
---

# Resonant language

## In one line

How well the player understands a character depends on how the character's number resonates with the torches the player has won.

## The idea

The user, 2026-12-20: resonance "has great story-telling potential as well".

- **Resonating characters (family, kin):** the player communicates perfectly well.
- **Characters of other harmonics:** a similar language is spoken, not perfectly understood.
- **Individuals of completely unrelated factors:** they speak some unknown dialect,
  which is subsequently understood when the applicable torch is won.

The user, 2026-12-24, on what a mismatch sounds like:

- "The mis-matched harmonies could occur in the form of **a language other than the player's selected dialect**. So when there is a mismatch in tones, **a
  particular selection of words and phrases are spoken in a different language, interspersed with the words the player understands**."
- "**Complete incongruence** occurs when the speaker communicates in a different language all the time."
- "There is already a system to extract text messages from the logic using AppText, and the ability to translate individual words within character
  statements is ambitious and **should be designed carefully before attempting such a feature**."

## What the player does

placeholder — meets characters; understands some fully, some partly, some not at all;
returns after winning a torch and finds a dialect has become clear.

## Mathematics

Same relations as resonance (I-0004): same number or octave, other harmonic, unrelated.

## Decided

- The three tiers above. (user, 2026-12-20)
- Docents follow it: clear communication only where the room's number shares factors with
  the torches held, or where the player is eligible for that world's torch. (user, 2026-12-21)

- **Less congruity between speakers, less coherence in the words.** The congruity is that of their music, each on its own tonic (I-0027). (user, 2026-12-24)
- **The form of incoherence is another language:** some words and phrases of a statement in it, or all of them when nothing agrees. Not garbling, not
  gaps. (user, 2026-12-24)
- Nothing is built before the design is done. (user, 2026-12-24)
- It applies outside the torch rooms too: the clans of docents show the same language harmony among themselves (I-0026). (user, 2026-12-24)

## Design notes (Claude, 2026-12-24; for discussion, nothing built)

**What exists.** `AppText` (ui `src/AppText.jsx`, `src/text/`) looks up one string per key, in English only. It has no choice of language, no fallback, no
variable values and no parts within a string; its README says so and warns against joining translated fragments. Its games catalog holds labels and
messages for the interface, no docent speech.

**The problem.** Words do not correspond one to one between languages. Order, endings and gender differ, so exchanging single words by dictionary gives
nonsense in both.

**Proposal: phrases, marked by the author.**

1. A statement is written as a few phrases that can each stand alone: *[Before the bell rings] [you must carry the flame] [to the far pedestal]*.
2. Every language has the **whole statement**, naturally worded, and **each phrase** in a form fit to be set into another language's sentence.
3. Partial mismatch: the player's sentence keeps its own order, and chosen phrases are swapped in place, as people who share two languages do. Full mismatch:
   the whole statement in the other language, not the sum of its phrases.
4. Which phrases are swapped follows from the notes of the speaker (I-0027), never from chance: the same docent says it the same way each time, and winning
   a torch visibly gives phrases back.

**One set of translations serves twice.** If the docents' other languages are the same ones a player can select, then translating the game for players is also what
makes the clans' speech. That suggests an order: language choice in AppText first; then phrases, for character speech alone; then the mixing.

**The player's own language is their tonic.** No clan would own a language outright. Whatever the player selects is what they and their kin
speak, and the others are assigned around it. This avoids a player who selects French meeting a "foreign" clan that speaks French. (extends I-0027)

**To be careful about**

- Menus, controls and warnings are never mixed. Only characters' speech is.
- What the player needs in order to go on must be obtainable another way: gesture, colour, another docent, a later return (I-0007, pillar 1).
- A real language is somebody's mother tongue. None should be made the sound of strangeness, or matched to a clan's character; assignment around the player
  helps here too.
- Translations need review by people who speak the language. A machine's draft is not enough where one phrase stands alone.
- Voices must pronounce each phrase in its language, and captions must mark it for screen readers. Scripts written from right to left need their own layout.
- Every statement costs a translation per language, so the number of languages is a budget. Two or three would show whether the idea works.

**A small trial before any building:** five docent statements, two languages, three degrees of mismatch, on paper. It would show whether half-understood
speech is a pleasure or a chore.

## Suggestions

- Partly understood speech is a natural carrier for honest misunderstanding, one of the
  forms of misdirection in I-0002 and pillar 3. (game-design, 2026-12-20)

## Open questions

- Which languages, how many, and how they are assigned (Q36). What if the player happens to know the other language (Q37)?
- Whether congruity of music replaces shared factors as the measure (Q34 in [LORE.md](../LORE.md#to-discuss)). 3 and 5 share no factor, yet agree well in music.
- Whether the concierge and the TV set are subject to it.

## History

- 2026-12-20: captured.
- 2026-12-24: incoherence takes the form of another language (user); AppText examined, design notes added.
- 2026-12-24: extended to the clans; coherence of words follows congruity of music.
