# ADR-0035: Every contribution has a stored attribution

- **Status:** Accepted
- **Date:** 2026-12-26
- **Decided by:** user
- **Contributors:** user (rule); Claude Opus 5.6 (`claude-opus-5-6`: where and how it is stored)
- **Affects:** all repositories; `PROJECT_GUIDELINES.md`, `AGENTS.md`, `game/CONTRIBUTORS.md`, `game/templates/`
- **Supersedes:** none; stands beside ADR-0012 (third-party assets)
- **Sources:** user, 2026-12-26: "mark the attributions properly whenever these collaborations occur, citing your exact model designations as appropriate. This applies to future sessions where game elements are constructed, not just
  with characters but all aspects of the game. And this also applies to agents of other origins; all contributions should have stored attributions"

## Context

The game is made by the user together with AI agents. Lore named "Claude" without the model; most commits named no agent; asset records name only "Fracto" and third parties.

## Decision

- Every contribution is attributed where it is stored: commit trailer, `game/CONTRIBUTORS.md`, the header of a game item, the lore table, the session log.
- Agents give their exact model designation. What is not known is written as "model not recorded".
- The rule is the same for people and for agents of every origin.

## Options considered

- **Commit trailers alone:** do not say who had an idea, and are out of sight of whoever reads the design.
- **Trailers added to old commits:** would rewrite published and tagged history. The register names those commits instead.

## Consequences

- `game/CONTRIBUTORS.md` is the source for the game's credits, with the asset server's generated `CREDITS.md` for third parties.
- Work before this date is only partly attributed. Some commits carry a trailer; for the rest the model is not recorded.
- Asset records (`fracto-provenance.json`) have no field for contributors yet; see BACKLOG.
