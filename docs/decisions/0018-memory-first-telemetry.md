# ADR-0018: Memory-only telemetry by default, optional durable recording

Status: Accepted
Date: 2026-12-17
Decided by: user in the telemetry performance discussion
Affects: SDK producers, collector retention/acknowledgements, telemetry UI
Supersedes: ADR-0015

## Decision

Preserve ADR-0015's separate, unsampled, correlated lifecycle records and error
context. Default to bounded memory buffers and a recent in-memory collector
history. Disk persistence is optional: `FRACTO_TELEMETRY_RECORDING=durable` enables
the existing FULL-durability spools and collector journal. Unset or `memory`
performs no telemetry journal I/O and does not open or delete old recordings.

Memory acknowledgements explicitly report `durable:false`. Durable producers
require durable acknowledgements. Expose recording mode, collector epoch,
retention/eviction and incomplete/unknown history in diagnostics. Memory history
cannot survive process restart; required records remain distinct until bounded
eviction, which is reported. Never delay application work to preserve telemetry.

ADR-0016's throughput and p95 budgets are unchanged. Validation must exercise the
real-time tab, complete causal error recovery within retained history, collector
outage/retry, and both recording modes' distinct guarantees.

## Context and alternatives

Durable SQLite commits dominated measured telemetry overhead; the optimized
durable implementation still failed representative acceptance. The user confirmed
real-time visualization is the priority and explicitly authorized memory-only
default with optional durable recording. Always-on recording was rejected as the
default because it imposed persistence work on a real-time feature.

## Sources

User: “Go ahead and make telemetry memory-only by default, with optional durable
recording. Preserve timestamps and correlated events, then rerun representative
validation with the telemetry tab active and keep the existing performance budget.”
See [validation](../telemetry-visualization-validation.md).
