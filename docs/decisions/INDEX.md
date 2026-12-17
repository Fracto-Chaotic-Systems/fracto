# Decision index

Read the records that affect the area you are about to change. Rules: `README.md`.

| # | Decision | Status | Date | Affects |
| --- | --- | --- | --- | --- |
| [0001](0001-record-decisions-as-adrs.md) | Record significant decisions as ADRs here | Accepted | 2026-12-09 | root, CLAUDE.md, memory protocol |
| [0002](0002-separate-repositories-sdk-only-sharing.md) | Seven separate repositories; shared code only through `@fracto/sdk` | Accepted | before 2026-11-24 | all repos, `sdk/` |
| [0003](0003-memory-folder-untracked.md) | Keep `memory/` out of git | Accepted | 2026-11-24 | root, `memory/`, startup |
| [0004](0004-flight-resident-root-tiles.md) | Flight tile cache keeps level-3 roots resident | Accepted | 2026-11-24 | `sdk/flight`, ui flight |
| [0005](0005-play-uses-published-component-packages.md) | Gameplay plays immutable published component packages | Accepted | 2026-11-28 | asset components, SDK, ui stage/Play |
| [0006](0006-one-catalog-for-all-asset-kinds.md) | One shared catalog for every asset kind | Accepted | 2026-11-28 | SDK catalog, asset server, ui assets pages |
| [0007](0007-release-through-main.md) | Release all outstanding code through `main` | Accepted (branch exception superseded by 0013) | 2026-12-01 | all repos, deployment |
| [0008](0008-shared-asset-code-on-main.md) | Shared asset code stays on `main`; `persona` branches only in ai-server and ui | Superseded by 0013 | 2026-12-06 | asset server, SDK, ai-server, ui |
| [0009](0009-persona-game-first-local-stack.md) | In-app persona: game-first, on Fracto's own AI stack | Accepted (open points) | 2026-12-06 | ai-server, ui |
| [0010](0010-concierge-character-pipeline.md) | Concierge: original MPFB character built in Blender, shipped as GLB | Accepted | 2026-12-07 | Blender files, asset characters, ui |
| [0011](0011-expressions-as-catalog-weight-recipes.md) | Expressions are catalog records of ARKit weights | Accepted | 2026-12-07 | SDK expression, asset server, ui |
| [0012](0012-asset-provenance-policy.md) | Asset provenance and licence: creators recorded for third-party sources; Fracto creations declared at import and licensed CC BY 4.0; gaps flagged before final publication | Accepted | 2026-12-09 | asset server import/catalog/scripts, ui import dialog |
| [0013](0013-all-repositories-on-main.md) | All repositories work on `main`; no feature branches; track files per effort | Accepted | 2026-12-09 | all repos, guidelines, THREADS |
| [0014](0014-single-installation-telemetry.md) | Single-installation telemetry; local resource flow and opaque external endpoints | Accepted | 2026-12-16 | telemetry plan, SDK contracts, service instrumentation |
| [0015](0015-correlated-telemetry-lifecycle.md) | Separate correlated lifecycle records and retained error traces | Accepted | 2026-12-16 | telemetry contracts, SDK context, service instrumentation |
| [0016](0016-telemetry-performance-budget.md) | Bounded telemetry work and measured performance budgets | Accepted | 2026-12-16 | SDK telemetry, collector, instrumentation, rollout |
