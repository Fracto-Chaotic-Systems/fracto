# ADR-0008: Shared asset code stays on `main`; feature branches only where needed

- **Status:** Superseded by ADR-0013 (2026-12-09)
- **Date:** 2026-12-06
- **Decided by:** user
- **Affects:** asset server, SDK catalog types (root), `persona` branches in ai-server and ui
- **Supersedes:** none
- **Sources:** LOG 2026-12-06 [ai-persona] "`persona` branch; game-first direction",
  "`persona` branch in fracto-ui too", "`character` catalog category in the SDK (root main)"

## Context

The in-app persona work (ADR-0009) needed a branch under the release policy
(ADR-0007), but it also adds asset types that other work depends on.

## Decision

- Persona work is on branch `persona` in `fracto-ai-server` and `fracto-ui` only.
- Asset-server code and shared catalog types in the SDK stay on `main`, because they
  manage resources shared between branches. New asset types created for the persona
  (for example `character`, `expression`) must keep working on `main`.

## Options considered

Not recorded.

## Consequences

- When the shared `servers/fracto-ui` checkout is on `persona`, every thread working in
  fracto-ui is on that branch until it is switched back.
- Every branch must list the same catalog categories (ADR-0006).
