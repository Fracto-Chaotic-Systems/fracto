# ADR-0015: Correlated lifecycle telemetry and recoverable error traces

Status: Superseded by ADR-0018 (2026-12-17)
Date: 2026-12-16
Decided by: user in the telemetry-plan discussion
Affects: telemetry event/transport contracts, SDK context, local service instrumentation

## Context

Requests and their nested tile/resource work can span seconds. A completion-only
event cannot show intermediate activity, and summaries cannot reconstruct the
context preceding an error.

## Decision

Emit separate records for request issuance, receipt, processing and response,
and for each executed child activity stage. Carry originating-action, trace,
span and parent/link context through instrumented local services and async work.
Retain causal history so an error can be traced back to its origin, including
earlier successful stages and subsequent handling/recovery.

Required lifecycle records are unsampled. Bounded durable spooling, collector
retention and authorized trace queries are part of this phase. Exact budgets
remain proposed in the plan. Report capture gaps, crashes, redactions and expiry;
never label an incomplete trace complete. Do not capture arbitrary request data
or secrets as diagnostic context.

## Relationship to ADR-0014

This extends, rather than replaces, the single-installation scope. Remote systems
remain opaque and appear as summaries in topology views. Locally observed stages
of external interactions remain in the diagnostic trace; remote internals do not.

## Alternatives considered

Completion-only events and sampled/volatile detail were proposed earlier. They
cannot fulfill the user's requirement to recover preceding activity after an
error, so they are insufficient for required lifecycle records.

## Consequences

The implementation needs async context propagation, trusted local trace headers,
multi-parent links for shared work, durable retry/deduplication and bounded
diagnostic retention. Non-blocking capture still has a failure window; completeness
must reflect known and unknown loss instead of promising unlimited recovery.

## Sources

User clarification: requests are issued, received, processed and responded to in
different records; nested tile activity carries request context; an error must be
recoverable and traceable to its originating action. See the
[emitter plan](../server-telemetry-plan.md) and the `telemetry-plan-review` entry
in `memory/LOG.md` for 2026-12-16.
