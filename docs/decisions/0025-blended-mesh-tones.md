# ADR-0025: Store corner-blended 5×5 tones in mesh profile v3

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decided by:** user with thread `mesh-flight`
- **Affects:** SDK terrain profile, numerical windows, production, replication, simulator and flight rendering
- **Supersedes:** none for active v2. [ADR-0023](0023-mesh-tone-from-surrounding-tiles.md) defines the nine-tile v2 contract. This decision defines the new v3 contract.
- **Sources:** user selection “Yes 5x5 blended is best” and subsequent request for the v3 plan, UI reference in `be81902`, [comparison and rollout plan](../mesh-v3-plan.md)

## Context

The 3×3 equalization used by v2 leaves visible rectangular tone steps. In a read-only comparison of the 290 level 3–5 meshes on .98, enlarging a single map reduced the average step but left disagreements on both grey and colored regions.

## Decision

For v3 compute a shared 4×4 same-level histogram window around each corner, with separate grey, negative and positive categories. Interpolate the four mapped tones for each centre sample with endpoint-exact weights and round once. The combined dependency footprint covers the centre and 24 surrounding placements. Store the resulting byte and preserve v2 geometry and surface validity.

## Options considered

- **Keep v2 tones.** Visible boundaries remain distracting during flight.
- **One 5×5 map per tile.** Neighboring maps still disagree for identical samples.
- **Shared corner maps.** Selected after visual comparison and zero differences across the 88,084 comparable same-level sample pairs in the preview.

## Consequences

The wider dependency set changes namespace, validation, invalidation and replication. The renderer still reads one tone byte. Equality applies to corresponding same-level samples with matching category and absolute iteration. Cross-level transitions remain separate. Acceptance of this design does not activate a store, authorize a deployment or advance production.
