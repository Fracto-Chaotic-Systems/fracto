# ADR-0014: Single-installation telemetry with opaque external endpoints

Status: Accepted
Date: 2026-12-16
Affects: telemetry plan, SDK contracts and local service instrumentation

## Context

The administrator needs to visually detect problems in the activity of an
individual installation, for example `.182`: tiles fetched, cached, made into
meshes, stored and shared. Network and process metrics alone miss local stages.

## Decision

Collect the selected installation's local services and resource activity.
Represent other installations and the EC2 tile source as opaque endpoints with
summaries of locally observed interactions. Include inbound/outbound sharing and
tile downloads without requiring remote telemetry or exposing remote internals.
Define the emitter dataset now; visualization remains a separate phase.

Local activity stages and their outcomes/progress must be observable as a resource
flow in addition to the service topology. Distinguish authoritative local evidence
from inferred worker progress and unobserved browser activity.

## Alternatives

Cross-machine telemetry aggregation was raised in the initial plan review. The
user explicitly limited current collection to individual servers; remote systems
will be represented opaquely for now.

## Consequences

The collector needs local activity events, current gauges and bounded external
summaries. It does not need federation or remote process health. Server-only
instrumentation cannot observe browser-to-EC2 traffic bypassing the local server;
coverage must be documented rather than inferred.

## Sources

User clarification in the telemetry-plan discussion on 2026-12-16: telemetry is
for an individual server such as `.182`; other servers are opaque, and tile
fetch/cache/mesh/store/share activity should reveal problems through inspection.
See [emitter plan](../server-telemetry-plan.md) and the
`telemetry-plan-review` entry in `memory/LOG.md`.
