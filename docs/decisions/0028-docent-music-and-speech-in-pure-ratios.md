# ADR-0028: The docents' music and speech use pure ratios

- **Status:** Accepted for the docents' music and speech; open for all other music in the game. How it is carried out is to be discussed
- **Date:** 2026-12-24
- **Decided by:** user
- **Affects:** docent music, docent voices; `game/ideas/I-0027`, `game/ideas/I-0006`
- **Supersedes:** none
- **Sources:** user, 2026-12-24: "all music in the game should use pure harmonic tones in the music, details to be discussed at later time"; "All of these
  tonal relationships should be calculated in terms of the fractional quantity, not the chromatic 'well-tempered' equivalents"; "this form of sound
  generation goes against the basic capabilities of MIDI, but those issues can be resolved at a later time". Narrowed the same day: "There is a practical concern with making all the
  music pure tonal, which is that it all has to be composed from scratch, using an unexplored (except for pre-baroque works) set of tonal rules. But most
  definitely, the docent music, and their tonal inflections while speaking, should be based on their own understanding of tonic".

## Context

The docents live by the rational numbers, and the game is named for them. Equal temperament replaces fractions by twelve equal steps and so gives
different fractions the same key.

## Decision

- Pitches in the docents' music, and the rise and fall of their speech, are exact ratios to a tonic. Each world's own tone is its tonic.
- Pure ratios for the rest of the game's music are a wish, not a rule, until the cost of composing it is settled.
- Relations are calculated and stored as fractions, never as note numbers or rounded cents.
- Two different fractions are two different notes, however close (5/3 and 27/16, for example).

## Options considered

- **Equal temperament:** plays everywhere, but merges the differences this world is about.
- **Pure ratios in all music:** the first intention; held back because everything would have to be composed for it.

## Consequences

- Standard MIDI note numbers cannot carry these pitches. The way round it is undecided.
- What this means for existing music and for the MIDI player is undecided. Nothing is to be changed on the strength of this record alone.
