# ADR-0013: All repositories work on `main`; no feature branches

- **Status:** Accepted
- **Date:** 2026-12-09
- **Decided by:** user
- **Affects:** all seven repositories; `PROJECT_GUIDELINES.md` "Collaboration and
  maintenance"; `memory/THREADS.md`
- **Supersedes:** ADR-0008; the branch exception in ADR-0007
- **Sources:** user, 2026-12-09 ("Put all repos on the main branch moving forward");
  LOG 2026-12-09 [decisions]

## Context

The persona work used a `persona` branch in `fracto-ai-server` and `fracto-ui`
(ADR-0008). Because the fracto-ui checkout is shared, every thread working there
followed that branch, and unrelated work (the import dialog's "Fracto original"
option) landed on `persona`. On 2026-12-09 the user had `persona` fast-forwarded
into fracto-ui `main`; ai-server's `persona` already equalled `main`.

## Decision

- Every repository is checked out on `main` and all development is committed there,
  including efforts that run at the same time.
- Each effort keeps track of the files it changes (its THREADS row and LOG entries)
  and commits only those files, by explicit path.
- When one file is being changed for two different features, the user is told
  before work continues.

## Options considered

- **Feature branches per effort (ADR-0008)** — replaced: a shared checkout can only
  be on one branch, so other efforts' work ended up on the feature branch.

## Consequences

- The local `persona` branches remain (both equal `main` on 2026-12-09) but are no
  longer used; they can be deleted, locally and on GitHub, when the user chooses.
- Unfinished work is on `main` and is part of the release inventory (ADR-0007). Work
  that must not reach production is kept out by agreement with the user (left
  uncommitted, or hidden behind a setting), not by a branch.
- `main` must keep working at every commit, so each effort runs its tests before committing.
