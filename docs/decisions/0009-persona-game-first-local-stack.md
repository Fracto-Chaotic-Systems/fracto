# ADR-0009: In-app assistant persona — game-first, on Fracto's own AI stack

- **Status:** Accepted (direction); several points still open
- **Date:** 2026-12-06
- **Decided by:** user
- **Affects:** `fracto-ai-server` and `fracto-ui` (`persona` branches), future destinations catalog
- **Supersedes:** none
- **Sources:** LOG 2026-12-06 [ai-persona] "Feasibility of an in-app 'Claudia'-like assistant
  persona" and "`persona` branch; game-first direction"; user statement 2026-12-06 (chat);
  BACKLOG "In-app assistant persona"

## Context

`fracto-ai-server` already runs a local Ollama model with streaming admin chat,
app-reference retrieval, a knowledge store, a gated skill registry and a construction
planner. The user wanted a "Claudia"-like assistant inside the app.

## Decision

- Build the persona inside `fracto-ai-server`, independent of outside MCP servers.
- **Game-first:** the first use is in the game, for example the player picks a
  destination field of play and the persona produces a flight plan (fits
  `pilot.set_plan()`; needs a destinations catalog and a `transit` plan type).
- Presentation wanted: face and shoulders, cinema quality, with voice; sometimes an
  NPC whose dialog tree grows through player interaction.
- Dialog progress belongs to player accounts: it stays in its owning service under the
  personal-information policy; the AI service sees an anonymous session.
- The character is the `concierge` (ADR-0010).

## Options considered

From the feasibility review (Claude's assessment, not a user decision): local TTS is
feasible; cinema quality is realistic only for pre-rendered authored lines; real-time
talking-head video needs a strong NVIDIA GPU (the AI host has an integrated GPU); a
real-time 3D head is feasible but not cinema quality. A hybrid was suggested.

## Consequences

Open decisions (BACKLOG): checkout approach, lab GPU inventory, grounding policy, and
where dialog progress is stored under the personal-information rule.
