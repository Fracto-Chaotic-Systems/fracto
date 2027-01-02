# docs

Project-level documentation that belongs to the root repository and is tracked in git.

- [Clean-ups](CLEANUPS.md): what must not be forgotten, for now, before publishing, or later (ADR-0045).
- [Lab deployment timing](lab-deployment-timing.md) covers the measured rollout, incremental build inputs, managed image handoff and UI-only releases.

- [Server telemetry emitter plan](server-telemetry-plan.md): proposed emitter,
  collector, topology and transport contracts; visualization is a separate phase.
- [Server telemetry runtime](server-telemetry.md): startup settings, lifecycle/error
  trace queries, memory-only defaults, optional durable recording/recovery, coverage,
  schemas, three-viewer admission, demand-only capture and one-minute memory history.
- [Telemetry visualization plan](telemetry-visualization-plan.md): single-server
  entity/volume topology, dashed API/payload flows, package comparison, correlated
  event/error drill-down and UI validation.
- [Telemetry visualization validation](telemetry-visualization-validation.md): implemented
  React Flow tab, bounded read API, browser checks and viewer-load measurements.
- [Telemetry load validation](telemetry-load-validation.md): real tile/cache/mesh/
  storage/sharing measurements and the local rollout decision.
- [Durable spool acceptance](telemetry-spool-optimization.md): producer WAL/FULL,
  recovery checks, repeated representative gates and local enablement.
- [Scalable v3 mesh production](mesh-block-production.md) covers 25×25 block scheduling, shared source delivery, batched uploads, recovery and fleet sizing.
- [Mesh terrain flight plan](mesh-flight-plan.md): GPU flight over cached meshes on
  the Games feature tests page: altitude-scaled heights, horizon variable, level
  selection, edge findings and implementation steps.
- [Mesh correction plan](mesh-correction-plan.md): mesh profile version 2 with
  neighbour halos so stored meshes match exactly; code steps and migration.
- [Telemetry capture profile](telemetry-capture-profile.md): capture, validation,
  durable storage profiling, optimizations and historical acceptance results.

- [Telemetry group encoding validation](telemetry-group-encoding-validation.md):
  CPU/allocation diagnosis, reduced-copy memory groups, three-viewer validation
  and the resulting enablement decision.
- [Telemetry private transport validation](telemetry-transport-validation.md):
  callback delivery profiling, explicit-flush correctness and renewed three-viewer
  validation against the unchanged budget.
- [Pose and motion editor](pose-editor-plan.md): moving joints on the model in the UI:
  hand shapes and fingerspelling, body poses, motions, signs (ADR-0041). The trial is built.
- [Game development plan](game-development-plan.md): game design home
  (root `game/` + `sdk/game/`, ADR-0024), idea lifecycle, test levels, briefs and phases.

| Folder       | Purpose                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------- |
| `decisions/` | Decision records (ADRs): why Fracto is built the way it is. Start with `decisions/INDEX.md`. |
