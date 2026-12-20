# ADR-0024: Game design lives in the root `game/` folder; rules in `sdk/game/`

- **Status:** Accepted
- **Date:** 2026-12-20
- **Decided by:** user with thread `game-design`
- **Affects:** root `game/`, `sdk/game/`, `test/game/`; how the asset, AI, data and ui repositories relate to game design
- **Supersedes:** none
- **Sources:** LOG 2026-12-20 [game-design] "Game development plan proposed" and "Game design framework created"; user statements 2026-12-20 (chat); `docs/game-development-plan.md`

## Context

Game concepts were recorded only where they were built (ui page READMEs, ADRs, the
LOG), with no central place to sketch, refine and implement ideas. The user asked
which of the seven repositories should hold detailed game-play plans, considering
the asset server and the AI server, and wanted development to stay inside Fracto.

## Decision

- Game design is kept in the root repository under `game/`, as Markdown files
  organised in folders by purpose, written for agents to process and readable by
  people. `game/README.md` defines the structure and conventions.
- Executable game rules go in `sdk/game/` with tests in `test/game/`, so the ui, AI
  and data services can all use them through `@fracto/sdk`.
- The asset server keeps the content that design produces; the data server keeps
  player state; the AI server consumes the design and proposes actions that the
  rules validate; the ui presents, on the feature tests page before Play.
- The premise and game-play details are not decided here; they are recorded in
  `game/` as development proceeds.

## Options considered

- **Asset server** — already version-controlled, but it owns files and provenance,
  not behaviour, and shared rules cannot be imported from it (ADR-0002).
- **AI server** — will take part in play, but it is a consumer, can read documents
  from any repository, and the design must hold when no model runs.
- **A new repository** — isolation, at the cost of one more repository in startup,
  update and push before there is anything to isolate.

## Consequences

- Root gains design traffic; this effort commits only its own files by explicit path (ADR-0013).
- Play logic now inside ui page modules is expected to move into `sdk/game` and an engine package over time.
- `sdk/game/` and `test/game/` are created with the first rule module, not before.

## Revisit when

An engine package is extracted, or `game/` history becomes a burden on the root repository.
