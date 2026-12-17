# docs

Project-level documentation that belongs to the root repository and is tracked in git.

- [Server telemetry emitter plan](server-telemetry-plan.md): proposed emitter,
  collector, topology and transport contracts; visualization is a separate phase.
- [Server telemetry runtime](server-telemetry.md): startup settings, lifecycle/error
  trace queries, durable recovery, coverage, schemas and operational limits.
- [Telemetry load validation](telemetry-load-validation.md): real tile/cache/mesh/
  storage/sharing measurements and the local rollout decision.
- [Durable spool acceptance](telemetry-spool-optimization.md): producer WAL/FULL,
  recovery checks, repeated representative gates and local enablement.
- [Mesh terrain flight plan](mesh-flight-plan.md): GPU flight over cached meshes on
  the Games feature tests page: altitude-scaled heights, horizon variable, level
  selection, edge findings and implementation steps.
- [Mesh correction plan](mesh-correction-plan.md): mesh profile version 2 with
  neighbour halos so stored meshes match exactly; code steps and migration.
- [Telemetry capture profile](telemetry-capture-profile.md): capture, validation,
  durable storage profiling, optimizations and historical acceptance results.

| Folder       | Purpose                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------- |
| `decisions/` | Decision records (ADRs): why Fracto is built the way it is. Start with `decisions/INDEX.md`. |
