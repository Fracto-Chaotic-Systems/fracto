# ADR-0002: Seven separate repositories; shared code only through `@fracto/sdk`

- **Status:** Accepted
- **Date:** before 2026-11-24 (recorded retroactively)
- **Decided by:** user
- **Affects:** root and all six `servers/*` repositories, `sdk/`
- **Supersedes:** none
- **Sources:** `CLAUDE.md` ("Things that trip people up"); `PROJECT_GUIDELINES.md`
  "Architecture and compatibility"; LOG 2026-11-24 [setup] baseline (audit 0 violations);
  rationale from the user, 2026-12-09

## Context

Fracto is a root orchestrator plus six independently versioned services (data,
asset, tiles, admin, ui, ai).

## Decision

- Each service is its own git repository; the root ignores them.
- No imports root↔server or server↔server. Shared code lives in the SDK and is
  consumed by package name; services talk through documented endpoints.
- `npm run boundaries:check` must report zero violations; existing violations are
  defects, not precedents.

The full rules live in `PROJECT_GUIDELINES.md` and are not restated here.

## Options considered

Not recorded.

## Consequences

- A root commit cannot include service changes; run git in the owning repository.
  Multi-repo milestones are tagged in all seven repos (`TAGGING.md`).
- A change to SDK shared definitions (for example catalog categories) needs the
  consuming services restarted before it takes effect (LOG 2026-12-06, 2026-12-07).

## Rationale

The separate repositories were imposed to enforce separation of concerns between the
servers' responsibilities. Each repository manages its own microservice, isolating
its functionality for both architectural and performance reasons (user, 2026-12-09).
