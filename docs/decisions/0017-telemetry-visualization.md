# ADR-0017: React Flow telemetry on the individual server page

Status: Accepted
Date: 2026-12-17
Decided by: user in the telemetry visualization discussion
Affects: UI server page, telemetry read contracts and visualization

## Context

The administrator needs a live system diagram for one installation and a path
from an observed failure to its correlated records and originating action.
The user specified rectangles for major entities, volumes and data structures,
dashed API/payload connectors, and a tab on the server's existing page.

## Decision

Use React Flow for the telemetry tab. Show local entities and logical resources
as rectangles, with directed dashed API and payload flows. Other servers and EC2
remain opaque. Selecting an entity/flow exposes retained correlated events and
error/action/trace navigation. Preserve observed timestamps, completeness and
unknown states; do not infer remote internals or unmeasured volume occupancy.

Keep the bounded telemetry data model and authenticated transport separate from
the renderer. Lazy-load the tab, bound buffers/rendered history and release live
subscriptions while inactive. Preserve ADR-0016's performance gate. This decision
accepts the UI architecture, not a claim of passing performance acceptance.

## Alternatives considered

AntV X6, Cytoscape.js, optional ELK/Dagre layout and a custom SVG view were reviewed
in the [visualization plan](../telemetry-visualization-plan.md). The user selected
React Flow following the recommendation for integration with the existing React UI.

## Sources

User request on 2026-12-17: implement the telemetry tab using React Flow, rectangles
for entities/volumes/data structures, dashed API/payload flows and correlated
event/error drill-down while preserving the performance budget. See the
`telemetry-plan-review` entries in memory/LOG.md and
[implementation validation](../telemetry-visualization-validation.md).
