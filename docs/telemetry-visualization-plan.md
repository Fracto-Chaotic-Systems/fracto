# Single-server telemetry visualization plan

Status: implemented locally with memory-first recording; performance gate failed, local emission disabled and broader rollout held, 2026-12-17.

[ADR-0019](decisions/0019-demand-driven-telemetry.md) adds capture only while a viewer
is connected, at most three viewers per installation, fixed one-minute memory
history, explicit arming and observation boundaries.

[ADR-0018](decisions/0018-memory-first-telemetry.md) changes retention to recent
memory-only history by default, with optional durable recording. The tab discloses
mode; completeness applies to retained local records and cannot promise recovery
across memory eviction or restart.

See [implementation and validation](telemetry-visualization-validation.md) for the
as-built behavior, measurements and remaining limits. The detailed plan below
records intended scope; the bounded journal scan replaces the proposed new
maintained activity index to avoid extra capture writes.

Build a read-only administrator view of one installation, such as `.182`, showing
tiles fetched, cached, transformed into meshes, stored and shared. The operator
should recognize stalled work, failing stages and missing observations visually,
then follow a particular operation back to its originating action. This document
plans the UI and narrowly required read APIs; it does not implement them.

This extends [ADR-0014](decisions/0014-single-installation-telemetry.md) and
[ADR-0015](decisions/0015-correlated-telemetry-lifecycle.md). Preserve the measured
emitter constraints in [ADR-0016](decisions/0016-telemetry-performance-budget.md)
and [spool acceptance](telemetry-spool-optimization.md). Existing contracts are
described in [server telemetry](server-telemetry.md).

## Scope and entry point

Add a **telemetry** tab to Admin → Server Awareness → **This server**. The label
means the installation serving this UI, containing root and six service processes.
Use its stable deployment ID for data identity and the existing friendly server
title for presentation. Show the source explicitly above the graph. Opening
another installation's own UI is the way to inspect that installation initially.
Do not federate collectors or silently request diagnostics from address-book peers.

EC2 and mesh peers appear outside the local boundary as opaque endpoints. Their
activity means locally observed requests, responses and transfer acknowledgments.
No remote CPU, cache contents, internal stages or readiness is implied. This view
does not start mesh jobs, clear caches, retry transfers or change configuration.

MVP includes live topology, stage/service details, recent operations, errors and
paginated causal traces. Fleet views, arbitrary historical graph playback,
persisted dashboards, statistical anomaly detection and browser CPU instrumentation
are later work. Pausing the display is not historical replay.

## Screen and topology

Use another **telemetry** tab on the server's existing page, beside general,
config, meshes, database, instruments and clients. Within the selected installation,
rectangles represent major entities, volumes and prominent data structures. The
primary view is a system diagram, with activity stages displayed inside or attached
to their owning rectangles. Keep the seven service entities available; collapse
unrelated detail until selected. Stage activity must not replace structural identity.

Group rectangles inside a local installation boundary. Nested rectangles distinguish
service-owned structures from shared persisted resources. Label every rectangle's
kind: **service**, **worker**, **volume**, **data structure**, or **external**.
Volumes are logical resources unless verified mount metadata establishes otherwise;
paths, free space, occupancy and physical disk identity are not supplied by the
existing telemetry contract. EC2 and other servers stay opaque external rectangles.

All interaction connectors are **dashed directed lines**. Labels distinguish API
requests, responses, tile/mesh payloads, cache reads/writes and inventory commits.
Use separate directional ports/lanes where request and returned payload go in
opposite directions. Brightness, capped moving markers and outcome badges distinguish
observed activity; faint labeled connectors indicate configured possibilities.
Dashed styling itself does not mean inferred, missing or failed activity.

```mermaid
flowchart LR
  EC2[EC2 tile source / external]
  Peer[Mesh peer / external]
  subgraph Local[Selected installation]
    API[Tiles API / service]
    Memory[Tile cache / memory structure]
    Index[Tile index / data structure]
    TileVolume[Tile cache / volume]
    Source[Authoritative tiles / logical volume]
    Queue[Mesh queue and claims / data structures]
    Worker[Mesh generation / worker]
    MeshVolume[Mesh artifacts / volume]
    Inventory[Mesh inventory / data structure]
    Admin[Sharing coordinator / admin service]
    API -. lookup .-> Index
    API -. cache read and write .-> Memory
    API -. tile read and write .-> TileVolume
    API -. source read .-> Source
    API -. enqueue and claim .-> Queue
    Queue -. work dispatch .-> Worker
    API -. tile payload .-> Worker
    Worker -. validate and publish .-> MeshVolume
    Worker -. commit metadata .-> Inventory
    Admin -. mesh read .-> MeshVolume
    Admin -. inventory query .-> Inventory
  end
  API -. fetch request .-> EC2
  EC2 -. tile payload .-> API
  Admin -. share request and mesh payload .-> Peer
  Peer -. response or incoming mesh payload .-> Admin
```

This is a conceptual view mapping, not a claim that every depicted structure has
its own emitted metrics or every connector is an HTTP API. Read/write, queue and
worker connectors are local interactions and must be labeled accordingly. Verify
ownership and transfer paths against the service contracts before implementation;
expand receive/validation/storage paths from their actual owning service evidence.

This diagram describes possible resource paths, not a mandatory pipeline. A cache
hit bypasses remote fetching; a mesh can use several tiles; shared tile work can
serve several requests. Show request direction separately from resource direction:
the fetch request goes to EC2 while tile bytes return. Draw return/receive evidence
only when actually observed. Do not infer a causal edge merely because two events
occur close together.

The top bar shows connection state, source freshness, live/paused state, latest
error count and telemetry loss/storage warnings. The graph occupies the center;
a right-side inspector opens for a stage, edge, service or operation. Below it,
use switchable **Recent operations**, **Errors** and **Trace** panels. At narrow
widths, replace the graph with the same ordered stages and accessible connections.

| Visual element     | Meaning and interaction                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Entity rectangle   | Kind, owner and activity badges; observed in-flight/completed/failed counts and age where supplied. Click for structures, operations and errors. |
| Service chip       | Supervisor availability, emitter freshness, CPU/RSS and capture/storage counters. Availability and freshness stay separate.                      |
| Active dashed edge | Locally observed interaction in the current observation interval. Direction and unit are explicit.                                               |
| Faint dashed edge  | Configured potential route; not proof of current traffic.                                                                                        |
| External node      | Opaque endpoint name and local interaction summary only. Unconfigured origins stay grouped as unknown external.                                  |
| Failure marker     | Shape/icon plus count; inspect the failed stage and retained error trace. A recovered retry remains visible in that trace.                       |
| Age marker         | Long-running local work with its observed age. Call it “long-running” unless a configured stage threshold establishes a stall.                   |
| Gray/hatched node  | Missing/stale observations; never present unknown as zero work or remote failure.                                                                |

Use a small fixed set of activity pulses, with intensity capped for bursts. A pulse
represents aggregated activity, not one tile or one packet. Distinguish normal
activity, successful completion, failure and unknown state with labels/icons as
well as color. Support keyboard selection, visible focus, reduced motion and a
tabular alternative. Keep layout positions stable as counters change; do not run
continuous force-layout simulation. Recommended renderer: React Flow custom React
rectangles with SVG dashed edges, plus ordinary React inspector/list controls.
See the package comparison below; no dependency has been installed.

## Package investigation and recommendation

Reviewed 2026-12-17 against official documentation and npm registry metadata. The
current UI uses React ^19.2.4, React DOM ^19.2.0, Vite and styled-components.
Versions below are the registry's current latest, not an installation instruction;
lock the selected version after a local production-build and load-validation spike.

| Package                                                                                                                         | Current version / license            | Fit for this view                                                                                                                                                                | Assessment                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [@xyflow/react](https://www.npmjs.com/package/@xyflow/react)                                                                    | 13.1.0 / MIT                         | Custom React rectangles, parent/group nodes, multiple connection handles, selectable labeled edges, pan/zoom and edge animation. Current peers accept React/DOM >=18; Node >=20. | **Recommended renderer.** Most direct fit with existing React inspectors and bounded rich entity cards.                                                              |
| [@antv/x6](https://www.npmjs.com/package/@antv/x6) + [@antv/x6-react-shape](https://www.npmjs.com/package/@antv/x6-react-shape) | 3.1.8 + 3.0.1 / MIT                  | HTML/SVG diagrams with custom shapes and animation; React-shape adapter accepts React >=18 and X6 3.x.                                                                           | Strong alternative if diagram routing/editing becomes the dominant requirement; adds an imperative graph lifecycle and React adapter to maintain.                    |
| [cytoscape](https://www.npmjs.com/package/cytoscape)                                                                            | 3.35.1 / MIT                         | Compound graphs, rectangles, directed dashed edges and graph analysis.                                                                                                           | Worth considering for much larger network views; rich React cards require more integration. Its docs explicitly flag dashed edges/compound nodes as rendering costs. |
| [elkjs](https://www.npmjs.com/package/elkjs)                                                                                    | 0.12.2 / EPL-2.0 OR GPL-3.0-or-later | Optional layered layout and port-oriented placement, with Web Worker support; not a renderer.                                                                                    | **Optional companion** for nested service/volume layouts; use the EPL-2.0 option with its notices.                                                                   |
| [@dagrejs/dagre](https://www.npmjs.com/package/@dagrejs/dagre)                                                                  | 3.1.5 / MIT                          | Directed graph layout; not a renderer.                                                                                                                                           | Simpler option for flat left-to-right views; prefer fixed positions initially, ELK if compound routing is needed.                                                    |

React Flow documents [custom React nodes](https://reactflow.dev/examples/nodes/custom-node),
[parent/child grouping](https://reactflow.dev/learn/layouting/sub-flows),
[edge animation](https://reactflow.dev/examples/edges/animating-edges) and
[layout-engine integration](https://reactflow.dev/learn/layouting/layouting).
These address entity cards, containment and dashed API/payload connectors directly.
The [core is MIT licensed](https://github.com/xyflow/xyflow); paid support/examples
are not required for this proposal. This is a recommended choice pending the
implementation spike, not a package performance result.

[X6's HTML/SVG engine](https://github.com/antvis/X6) and
[animation API](https://x6.antv.antgroup.com/en/tutorial/basic/animation) also match
the visual style. [Cytoscape's documentation](https://js.cytoscape.org/) supports
live graph updates and explains its styling/performance tradeoffs. The
[ELK repository](https://github.com/kieler/elkjs) describes worker-based layout;
run layout on topology changes or explicit arrange actions, never per event.
ELK routing is not automatically applied to React Flow edges: the adapter must
consume its bend points in a custom edge if obstacle-aware routing is needed.

None of these packages provides telemetry ingestion, durable event history or
causal reconstruction. Keep the existing HTTP/WebSocket client and a bounded
telemetry model separate from the graph renderer. For React Flow:

- Map topology entities to stable node IDs; update node data and edge activity
  without rebuilding layout or changing keys. Custom React cards reuse UI styling.
- Disable connecting, deletion and diagram editing. Permit selection and pan/zoom;
  keep positions fixed initially. Use multiple handles for API and payload lanes.
- Use styled SVG dash patterns for every edge, and activate bounded dash-offset or
  payload-marker animation only on observed busy routes. Do not create one animated
  element per event. Preserve exact event timing in drill-down records.
- Follow its [performance guidance](https://reactflow.dev/learn/advanced-use/performance):
  memoize custom nodes/edges/callbacks and avoid broad state subscriptions. Lazy-load
  the telemetry tab; keep graph updates capped and stop animation when hidden.
- Prove nested rectangles, dashed orthogonal routes, labels, selection, keyboard
  navigation and reduced motion in the existing React/Vite build before adopting
  optional ELK. Measure bundle cost, browser CPU/memory and multi-viewer server cost.

## Data mapping and truthful metrics

The graph consumes topology IDs and ownerNodeId from the existing root endpoint.
Map event operation/stageId with nodeId to an activity stage; event stageId is an
operation label, whereas topology activityStages[].id includes deployment/service.
Never hardcode `.182`, ports, source origins or a seven-node installation name.
The current topology manifest lists service/stage nodes, not a volume/data-structure
inventory. Add a versioned safe presentation manifest for those rectangles and map
known stages onto them; verify stable logical IDs and ownership. New occupancy or
capacity gauges require explicit emitter evidence and separate performance review.
Version the view mapping and rebuild it when topologyVersion changes. Keep valid
unknown stages visible in an “Other activity” group rather than silently dropping
them. Document derived presentation edges separately from manifest edges.

Use summaries for overview and retained lifecycle records for diagnostics:

- Summaries arrive approximately every two seconds, independent of the 100 ms
  WebSocket delivery cadence. Their completed/failed/bytes/duration fields reset
  after each sample; in-flight and queue fields are gauges. Do not sum repeated
  snapshots or compute deltas as if interval counts were cumulative counters.
- MVP labels counts “latest reported interval” and shows sample age. Exact rolling
  rates require explicit window boundaries or cumulative sequence-safe counters;
  that contract is not present today. A reconnect leaves an observation gap.
- Mean duration is durationSumMs/count for a valid sample; durationMaxMs is a
  maximum, not p95. Unknown bytes remain unknown, never zero. HTTP body bytes and
  mesh bytes remain separate; caller/receiver records are not additive item counts.
- Queue depth, active age, cache hit/miss and storage completion appear only where
  the emitter supplies that evidence. Do not infer cache occupancy, disk capacity,
  percentage mesh completion or throughput from arbitrary span counts.
- Summary state is volatile and is not a retained historical time series. Old
  replayed lifecycle events belong to trace history, not current activity pulses.
- Classify freshness using current time and capture/received times: fresh under
  six seconds, stale under fifteen seconds, then unavailable, matching the current
  snapshot rules. Age stale values visibly instead of replacing them with zeros.

## Drill-down and causal reconstruction

Selecting a stage/edge opens its recent-operation list with capture time, operation,
outcome, duration, available resource label and trace/action identifiers. Filters
include owner, stage, outcome and bounded time range. An error opens at the failed
record immediately, while preceding and subsequent records load through trace
pagination. Text search initially accepts exact trace/action/error IDs; do not
promise full-text payload search or resource lookup the API cannot perform.

The Trace panel combines service/operation swimlanes with a chronological event
table. Display distinct issued, received, processing and response records; nested
tile/cache/mesh spans retain their actual parents. Show shared-work waiter links
and cross-trace links as links, not fabricated duplicated work. Allow navigation
to the originating action and its trace IDs, including detached child work.

Use captured timestamp for wall time, elapsedMs for within-span timing and
spanSequence for within-span order. Collector cursor is a pagination/delivery
position, not execution time. Equal timestamps and cross-process clock uncertainty
must not invent a total causal ordering. Retain late-arriving records and re-sort
the affected bounded view without changing recorded timestamps.

Error details show the permitted code, category, retryability, stage, status,
sanitized cause/frame information when present, and diagnosticsOmitted/redaction
indicators. No UI reconstruction can recover omitted exception text. Preserve the
original failure when later handling succeeds, and distinguish operation outcome
from trace completeness.

Always show the collector's trace status: active, complete, incomplete, expired or
unknown. Include missing sequences/parents/receivers, dangling links, interruptions
and retention tombstones. “Complete” means captured local boundaries; the
uncommitted process tail and remote internals can remain unknown. While pages are
still loading, show “loaded N records; more available” rather than imply the whole
trace is visible. Cycles or missing parents get explicit rows, never infinite tree
recursion. Deep links preserve trace/error/action selection in this local view.

## Existing APIs and required gaps

| Contract                                     | UI use / current limitation                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| GET /api/telemetry/v1/topology               | Seven services, local stages, opaque endpoints and potential routes. Does not contain a live observed-edge history. |
| GET /api/telemetry/v1/snapshot               | Latest summaries/health, supervisor evidence, epoch/cursor, collector counters. Not a historical metric store.      |
| /ws/telemetry                                | Topology then chunked snapshot, followed by health/summaries/gaps. Default stream has no operation trace IDs.       |
| GET /api/telemetry/v1/errors and /errors/:id | Paginated retained error list and direct error lookup; current list supports cursor/before, not stage filters.      |
| GET /api/telemetry/v1/actions/:id            | Action-to-trace navigation.                                                                                         |
| GET /api/telemetry/v1/traces/:id             | Fifty-record pages with next/after and completeness evidence.                                                       |
| /ws/telemetry?traceId=…                      | Live detail for one trace; requires HTTP backfill and event-ID deduplication.                                       |

Resolve these gaps before calling the drill-down complete:

1. **Stage-to-operation lookup.** Add a root-owned read-only activity index endpoint
   (proposed GET /api/telemetry/v1/activities), backed by worker-owned indexed
   telemetry metadata. Return one row per span with traceId/actionId/spanId,
   nodeId/stageId/target, start/last capture times and observed terminal outcome.
   Support bounded time, node, stage, target and outcome filters, 50-row pages and
   stable opaque keyset cursors. Rows may have unknown start/outcome after gaps;
   index summaries must preserve that uncertainty. Provide an indexed path for
   filtered errors as well. Retention/eviction must remove corresponding index rows.
   Never query application databases or load the entire journal into the browser.
2. **Readiness and storage visibility.** Define distinguishable disabled, forbidden,
   starting and unavailable responses before treating an absent endpoint as
   “telemetry disabled.” Add bounded read-only storage/backlog evidence if needed
   for spool age/bytes and last durable acknowledgment; current health counters
   do not expose all those values. Until supplied, omit those gauges explicitly.
3. **Snapshot/live and retention races.** Document chunk assembly, subscription
   cutover and bounded activity-index cursor behavior under late arrivals/eviction.
   Add contract tests before relying on ordering. No general historical replay or
   delivery-resume token exists today; reconnect must reload snapshots and traces.

These additions preserve all required emitter events and FULL durability. Measure
index maintenance cost against the accepted workload before enabling it. If the
index exceeds budget, optimize its bounded worker writes rather than replace
correlated lifecycle records with completion-only capture.

## Client lifecycle, transport and access

Use the existing service-origin discovery to reach this installation's root with
the existing administrator session or explicit anonymous lab operator policy.
Verify development and production HTTP credentials, CORS, Origin checks and
WebSocket upgrade authorization. Browser WebSockets cannot attach arbitrary auth
headers. Never expose producer tokens or context signing keys. If a transport
proxy is required, it must be a thin authenticated allowlisted HTTP/WS proxy with
the same access rules; it must not become an ingestion or cross-server proxy.

Prefer the WebSocket's initial topology/snapshot as one bootstrap. Assemble all
snapshot parts for the same epoch/cursor, buffer bounded updates until final,
then apply updates idempotently by ID and newest capture time. Keep at most one
overview and one selected-trace socket. For selected traces, subscribe first,
buffer bounded events, fetch retained pages and merge by event ID; repeat the
bounded catch-up fetch after reconnect. Pagination beyond the display cap stays
available through explicit next-page navigation.

Do not interpret nonconsecutive collector cursors or producer sequences as loss:
streams are filtered and producer sequences include other event types. Known gaps,
epoch/instance changes, socket disconnection and server completeness evidence
drive warnings. Reload when deployment/epoch changes; clear current-state gauges
for changed instances while preserving explicitly selected old trace history.

Reconnect with jittered exponential delay (one to thirty seconds), never an
unbounded tight retry loop. A 401/403 stops retries and shows an access message.
Use low-frequency snapshot/error polling only when streaming is unavailable,
with clear degraded-mode labeling; no background scanning of full traces.

Existing server tabs stay mounted after first visit. Pass active/visible state
explicitly so a hidden telemetry tab closes sockets and aborts fetches; remounting
must not create duplicate subscriptions. Page visibility/unmount does the same.
Pause freezes the displayed sample and its time, closes live subscriptions and
explains the ensuing gap; resume reloads current state. Keep selection where safe.

## Bounded rendering and ownership

Proposed client limits: 120 seconds / 2,000 summary samples, 200 recent operation
rows, 200 errors and 2,000 loaded trace records. Virtualize long event tables and
use explicit page navigation beyond those display limits. Keep the initial graph
under 100 displayed nodes, grouping overflow external endpoints. Client eviction
is a display limit, never evidence of server-side trace expiry.

Publish React overview updates at most four times per second; animate only while
visible, cap animation at 30 fps and disable it for reduced motion. Batch burst
updates and bound pending buffers to 1 MiB; on overflow resynchronize visibly.
Abort obsolete requests when filters/source/selection change. Do not retain raw
telemetry in browser persistent storage or run geometry/tile decoding for this UI.

Ownership and proposed files:

- UI repository: AdminServerTabs/AdminServers integration and AdminText labels;
  AdminTelemetry.jsx, TelemetryTopology.jsx, TelemetryInspector.jsx,
  TelemetryTrace.jsx, TelemetryModel.js and a TelemetryBackend client. Put transport
  and reduction logic outside render functions; update nearest READMEs and tests.
- Root: authenticated activity/error index routes, read contracts and documentation.
- SDK: bounded telemetry-worker index operations/migrations shared through the
  npm interface, with retention/recovery tests. No service implementation imports.
- Domain services: change instrumentation only for proven missing observations,
  in the owning repository and behind the existing emitter bounds.

## Delivery sequence and acceptance

1. **Contract fixtures and layout:** validate the React Flow recommendation in a
   bounded React/Vite spike; capture sanitized topology/snapshot/trace
   fixtures, document field semantics, add activity-index contract and a static
   accessible topology in the local telemetry tab. Use clearly labeled synthetic
   states during development; never show them as production evidence.
2. **Live overview:** connect bootstrap/stream, service chips, stage gauges,
   opaque endpoints and connection/freshness/gap states. Verify idle, burst,
   disconnect, hidden-tab cleanup and reduced-motion behavior.
3. **Operations and traces:** implement the bounded activity index, filtered errors,
   trace pagination/deep links, parent/shared-work navigation and completeness UI.
   Add HTTP-backfill/stream race, replay dedup and retention tests.
4. **Representative review:** inspect real cold EC2 fetch, disk/memory hits,
   mesh queue/build/validate/publish/commit and send/receive/ack paths using isolated
   existing owner fixtures. Confirm cache hits do not animate fetches and HTTP
   responses do not falsely finish detached child work.
5. **Performance and rollout:** compare disabled telemetry, emitter-only and
   emitter-plus-visible-UI under the same rotated representative workload,
   collector outage and aged storage. Include one and the permitted ten-client
   load cases for any new read/index path. Preserve the existing at-most-2%
   throughput loss and max(1 ms, 2%) p95 budget against telemetry-disabled; record
   CPU/RSS separately. Investigate before rollout if new reading/index work breaks
   that budget. Proposed browser target: bounded memory after thirty minutes,
   no sustained UI-caused long tasks over 50 ms at representative load, and
   summary receipt-to-display p95 under 500 ms in a foreground tab. Report actual
   measurements and hardware; the two-second source cadence still applies.

Acceptance scenarios must demonstrate:

- A tile's source/cache choice and nested mesh/storage/share work can be explained
  from actual observed paths; requests and resource transfers have correct arrows.
- A deliberately failed tile fetch or storage/share operation opens its failed
  record, earlier successful stages, originating action and subsequent handling.
- Concurrent work, multiple requests sharing one fetch, retries and out-of-order
  replay preserve distinct causal identities and accurate capture timestamps.
- Outage recovery, dropped capture, interrupted spans, expired traces, unknown
  byte sizes and unavailable gauges remain explicit and never look healthy/zero.
- Seven service health sources coexist with opaque remote nodes; no browser-direct
  EC2 traffic or browser compute progress is invented. Server-observed leases
  are labeled as leases, not proof of browser CPU execution.
- Authentication loss closes live access; hostile labels render as text, unsafe
  IDs never become arbitrary URLs, and no private tokens enter browser assets.
- Keyboard-only and reduced-motion users can inspect the same operations and
  errors; hidden/unmounted views release sockets, timers and pending requests.

Deliver a local reviewable UI and a validation report before broad rollout. No
emitter performance claim is inherited automatically by new indexing or fan-out.
