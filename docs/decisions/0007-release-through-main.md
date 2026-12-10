# ADR-0007: Release all outstanding code through `main`

- **Status:** Accepted; branch exception superseded by ADR-0013 (2026-12-09)
- **Date:** 2026-12-01
- **Decided by:** user
- **Affects:** all seven repositories; deployment
- **Supersedes:** none
- **Sources:** LOG 2026-12-01 [sidebar-release] and [release-policy] "Release all outstanding code through main";
  `PROJECT_GUIDELINES.md` "Collaboration and maintenance" (default release policy)

## Context

Several agents commit across seven repositories. On 2026-12-01 the user found the
production Games sidebar missing recent additions: the previous storage-only release
had kept the older Games UI, leaving out the MIDI and media pages (LOG 2026-12-01
[sidebar-release]).

## Decision

Before deployment, inventory outstanding changes in the root and all six services,
commit and push them to `main`, and deploy the matching `main` revisions together.
Ask the user for permission for the full scope when it is not already authorized,
rather than silently cherry-picking a smaller release. Separating incomplete work
is an exception: explain the plan and agree it with the user before creating a branch.

## Options considered

- **Cherry-pick a smaller release per deployment** — not the default; allowed only
  as an agreed exception.

## Consequences

Feature work that should not ship goes on an agreed branch (for example `persona`,
ADR-0008). The deployment checklist (`deploy/DEPLOYMENT_CHECKLIST.md`) gates public releases.
