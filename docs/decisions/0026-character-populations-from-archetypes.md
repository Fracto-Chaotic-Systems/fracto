# ADR-0026: Character populations are built from archetype files

- **Status:** Proposed (the user asked for the workflow; the method below is the agent's choice)
- **Date:** 2026-12-23
- **Decided by:** user (goal); docent-characters thread (method), to be confirmed by the user
- **Affects:** `skills/character-archetype/`, `game/characters/*/archetype.json`,
  `Claude outputs/characters/`; asset-server `models/characters/`
- **Supersedes:** none. Extends ADR-0010.
- **Sources:** user, 2026-12-23: build new characters "in such a way that many variations can easily
  be constructed to assemble a population of unique individuals derived from an archetype", as "a
  common workflow with this project"

## Context

The concierge (ADR-0010) was built by hand as one character. Docents need at least one individual
for every torch room, alike within a world and different between worlds.

## Decision

- A species is an **archetype file** of genes in `game/characters/<name>/`, which is design data in git.
- A generic **builder** in `skills/character-archetype/` makes an individual from (archetype, world,
  individual). The same names always give the same individual, so characters need not be stored to be kept.
- Same base as ADR-0010: MakeHuman mesh through MPFB, the `game_engine` skeleton with added bones, and
  the 52 ARKit shape names, so expressions (ADR-0011) apply; body clips should carry over but have not been tried.
- Built `.blend` files and renders stay in `Claude outputs/`. Accepted GLBs go into the asset library with their genome or
  recipe, listed in the archetype's `library.json` (first done 2026-12-23).

## Options considered

- **Hand-made variants of one .blend:** each costs hours, and a change to the species must be repeated in all.
- **MPFB's own randomizer:** human proportions only; cannot make the docents' heads, eyes, hands or ears.
- **Generated or purchased models:** unclear provenance (ADR-0012) and a different skeleton each time.

## Consequences

- Changing the archetype changes every individual at the next build; keep the exported `genome.json`
  beside each released GLB.
- Depends on MPFB's data files and Blender version; `check` in the exporter guards the output.
- Crowds need lower-detail versions first.
