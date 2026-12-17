# ADR-0020: Mesh flight shows the relief from beneath, scaled to altitude, with collisions

- **Status:** Accepted
- **Date:** 2026-12-17
- **Decided by:** user with thread `mesh-flight`
- **Affects:** fracto-ui Games "test" page and the future mesh flight renderer; later the play page
- **Supersedes:** none
- **Sources:** LOG 2026-12-17 [mesh-flight] "Decisions on the mesh flight plan"; `docs/mesh-flight-plan.md`

## Context

Flight over cached terrain meshes replaces the flat plane (plan in
`docs/mesh-flight-plan.md`). Stored mesh heights rise with the iteration count,
so the set's boundary is highest and the centres of bulbs and minibrot cores,
where counts are very low or zero, are lowest. Altitude can become arbitrarily
small, so a fixed height scale cannot keep terrain visible.

## Decision

1. **Relief from beneath is the preferred view.** Low iteration counts are the
   peaks: rounded tips at the exact centres of the attached circular nodes and
   minibrot cores. High counts at the edges are deep chasms.
2. **Interiors count.** The highest peaks include interior samples.
3. **Heights scale with altitude** through one user variable, the angle of the
   highest peak relative to the horizon (0° on the horizon, negative below,
   positive above). The angle is defined for a peak at a fixed reference
   distance of two altitudes, not by tracking the actual highest peak.
4. **Collisions are detected**, and the craft recovers in the most direct way
   possible.

## Options considered

- **Track the actual highest peak in view for the horizon angle** — rejected on
  the thread's recommendation: the whole terrain would swell as that peak
  approaches, and negative angles break down for distant peaks.
- **Fly through terrain when peaks are above the craft** — rejected by the user
  in favour of collision detection and recovery.
- **Peaks from escaping samples only** — rejected by the user; interiors count.

## Consequences

- Stored meshes keep their heights; the inversion and scale are render-time
  uniforms, so no mesh data changes for this decision.
- Because terrain scales with altitude, climbing does not clear a peak that is
  above the craft. Recovery has to move the craft along the surface normal,
  mostly sideways (see the plan).
- A relief-from-above option may remain as a non-default setting.

## Revisit when

The reference distance of two altitudes proves a poor match for how the angle
is perceived in flight.
