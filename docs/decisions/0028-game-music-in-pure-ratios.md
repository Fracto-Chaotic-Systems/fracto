# ADR-0028: Music in the game uses pure ratios

- **Status:** Accepted (the rule); how it is carried out is to be discussed
- **Date:** 2026-12-24
- **Decided by:** user
- **Affects:** all music in the game, whatever makes or plays it; `game/ideas/I-0027`
- **Supersedes:** none
- **Sources:** user, 2026-12-24: "all music in the game should use pure harmonic tones in the music, details to be discussed at later time"; "All of these
  tonal relationships should be calculated in terms of the fractional quantity, not the chromatic 'well-tempered' equivalents"; "this form of sound
  generation goes against the basic capabilities of MIDI, but those issues can be resolved at a later time".

## Context

The docents live by the rational numbers, and the game is named for them. Equal temperament replaces fractions by twelve equal steps and so gives
different fractions the same key.

## Decision

- Pitches in the game's music are exact ratios to a tonic. Each world's own tone is its tonic.
- Relations are calculated and stored as fractions, never as note numbers or rounded cents.
- Two different fractions are two different notes, however close (5/3 and 27/16, for example).

## Options considered

- **Equal temperament:** plays everywhere, but merges the differences this world is about.

## Consequences

- Standard MIDI note numbers cannot carry these pitches. The way round it is undecided.
- What this means for existing music and for the MIDI player is undecided. Nothing is to be changed on the strength of this record alone.
