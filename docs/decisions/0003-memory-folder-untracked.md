# ADR-0003: Keep `memory/` out of git

- **Status:** Accepted
- **Date:** 2026-11-24
- **Decided by:** user
- **Affects:** root repository, `memory/`, startup
- **Supersedes:** none
- **Sources:** LOG 2026-11-24 [setup] "Stopped tracking memory/ in git" (root `010e01b`)

## Context

Every Claude session edits `memory/` (LOG, STATUS, BACKLOG, THREADS). Startup
fast-forwards every repository and aborts on tracked or staged changes.

## Decision

`memory/` is in the root `.gitignore`; files stay on disk. Distributing memory to
other machines is done outside git (user's choice).

## Options considered

- **Track `memory/` in git** — rejected: routine memory edits would abort startup's
  fast-forward check.

## Consequences

- Memory files have no version history; LOG is the history.
- Durable decisions go in `docs/decisions/` (tracked, ADR-0001), not in `memory/`.
