# ADR-0005: Gameplay plays immutable published component packages

- **Status:** Accepted
- **Date:** 2026-11-28 (publish-to-game); the package rule predates it
- **Decided by:** user
- **Affects:** asset server (`components/publications.js`), SDK
  `FractoComponentPublication.js`, ui components stage and Play
- **Supersedes:** none
- **Sources:** `PROJECT_GUIDELINES.md` "Component and state ownership"; LOG 2026-11-28
  [materials-ui] "Publish to game button with commit-like messages" and
  "Committed; tagged milestone/publish-to-game-v1"

## Context

Components are authored collaboratively and saved as revisions. Play needs a stable
version that editing does not disturb.

## Decision

- Play consumes explicitly published, immutable component packages and never queries
  authoring tables or catalog APIs. Saving a component does not change what Play runs.
- "Publish to game" on the components stage publishes the saved revision with a
  commit-like message (1–200 characters) into a per-component publication log; Play
  follows the newest entry.
- Variants always move forward with each publish, and publishing needs no extra
  confirmation (user decisions, 2026-11-28). Publishing is a lab step; deploying to
  public servers is the step where user-facing consequences are assessed.

## Options considered

- **Release hash and variant pinned in Play's code** — the previous approach; replaced
  by the publication log so Play no longer needs a code change per release.

## Consequences

- Disk grows about 95 MB per grass-strip publish; pruning unoptimized releases is open.
- Published packages do not carry fire `effects` yet (manifest runtime is limited), so
  `torch_wall` cannot be published for play until the SDK runtime and loader are extended.
