# ADR-0019: Capture telemetry only for connected viewers

Status: Accepted
Date: 2026-12-17
Decided by: user in the telemetry performance discussion
Affects: seven SDK producers, collector, telemetry tab, validation
Extends: ADR-0018; ADR-0016 performance budget remains unchanged

## Decision

Telemetry is an on-demand profiling feature. At most three authenticated viewing
connections may observe one server installation. Only an admitted connected view
activates capture. HTTP reads require its viewer ID and cannot activate capture.
Hidden, inactive or paused tabs release their connection. Overview/trace handoff
reuses one slot and capture window. No client may send workload telemetry.

Keep only the most recent 60 seconds in the default memory collector, subject to
its existing capacity cap. Durable recording remains an explicit option, with its
existing persistence and retention guarantees, but also requires a viewing client.

Producers fail closed when their private demand stream disconnects or its short
lease expires. Idle producers do not capture events, sample resources, or poll
storage. Late worker records cannot cross observation windows. Preserve original
capture timestamps, distinct unsampled lifecycle stages, causal IDs and error
context. Work that began before observation or crosses a stopped/interrupted
window has incomplete coverage; never reconstruct or imply unseen activity.

Do not hold application work open to finish telemetry. Bounded loss, expiry and
observation boundaries must remain visible in trace completeness. Enable locally
only after representative active-tab validation satisfies the existing throughput
and p95 limits. Profiling runs do not themselves establish acceptance.

## Alternatives considered

Always-on collection was rejected by the user because this feature is for
profiling design weaknesses and must minimize interference with actual services.

## Source

User: “Telemetry data should only be emitted while a connected client is
visualizing the data. No more than three clients should be allowed to view a
server's telemetry, to limit impact on actual services.” The same request limits
recent history to one minute and preserves timestamps, correlation and the budget.
