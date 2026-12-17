# ADR-0016: Keep telemetry within a small, bounded performance budget

Status: Accepted
Date: 2026-12-16
Decided by: user in the telemetry discussion
Affects: SDK telemetry, collector storage, instrumentation and rollout

## Context

The user requires telemetry collection and emission to avoid significantly
weakening server performance or adding computational complexity. Required
correlated lifecycle stages and recoverable error traces remain in scope.

## Decision

Telemetry must not change the complexity of application algorithms. Request hooks
operate on bounded metadata, independent of tile/mesh payload size and trace
history. No payload cloning, extra geometry computation, filesystem traversal,
database calls or awaited telemetry I/O belong in an application request path.

Disabled tracing delegates directly. Enabled tracing uses bounded queues and
batched worker-owned persistence. Failed storage and transport back off. Empty
spools are not continuously queried. Retention uses indexed per-trace summaries
rather than repeatedly aggregating the entire event history.

Keep required lifecycle records distinct and unsampled. If bounded capture fails,
report incomplete history; never delay application work to preserve telemetry or
silently claim a complete trace. Optional progress may be coalesced.

The plan's 2% throughput / max(1 ms, 2%) p95 targets are the current proposed
acceptance budgets, to be tested repeatedly against representative workloads,
outages and aged storage. A synthetic benchmark alone does not authorize a claim
that production overhead meets these budgets.

## Alternatives considered

Not recorded.

## Sources

User statement: “Telemetry collection and emmision should not weaken performance
significantly or add computational complexity.” See
[runtime documentation](../server-telemetry.md) and `telemetry-plan-review` in
`memory/LOG.md` for 2026-12-16.
