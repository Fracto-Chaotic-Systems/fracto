# Browser mesh workers ? investigation and pilot proposal

Start with opt-in, authenticated operator browsers helping an existing region transform. Keep the tiles service as sole publisher. Retain local execution for unattended work and bailiwick jobs.

## Cost per tile

Run `node scripts/benchmark_mesh_offload.mjs` from the repository root. Local Node 22.19.0 results use seven timed samples after one warmup per synthetic 256?256 tile. Times are medians and compressed sizes are bytes.

| Input | Build including source hash (ms) | Pack and gzip (ms) | JSON gzip | Mesh gzip | Heights alone gzip |
| ---|---:|---:|---:|---:|---:|
| Flat | 11.5 | 52.1 | 1,167 | 723,590 | 297 |
| Gradient | 12.5 | 52.6 | 5,307 | 861,068 | 11,919 |
| Noisy | 12.9 | 95.6 | 259,322 | 1,185,193 | 209,978 |

The benchmark uses minimal metadata and excludes disk, inventory, validation, network and browser costs. At 10 Mbps upstream the mesh alone takes about 0.58?0.95 seconds to send. Multiple browsers can help aggregate throughput when the server is CPU-bound. Measure shared ingress first. Moving only smoothing leaves the dominant measured cost on the server.

## Integration points

- In servers/fracto-tiles-server/terrain/Queue.js one active plan owns the worker and a ten-minute timeout. sdk/terrain/Worker.js delegates to Cache.js which loops serially and writes a plan manifest. Keep the parent plan, counters, cancellation and manifest on the server. Assign individual missing or forced tiles to workers. Preserve reuse checks and deduplicate overlapping work by namespace and short code. Local fallback must claim through the same scheduler.
- Follow handlers/handle_automation.js for the claim interaction. The UI's TilesBackend.upload_points sends an unawaited cloud write. Mesh completion needs a durable acknowledgement from the tiles service. Add an opt-in worker control beside MeshTransformOperations and use one dedicated Web Worker per participating tab initially.
- Extract pure typed-array construction from sdk/terrain/Mesh.js and binary packing from Cache.js. Keep Node crypto, filesystem and inventory outside browser imports. Supply the canonical source digest from the server, or verify it against exact source bytes with Web Crypto. Preserve little-endian layout, aligned offsets, profile and header serialization. Use CompressionStream for gzip and transfer binary buffers. Compare decoded arrays across engines and test compressed hash differences against sync behavior before rollout.

## Proposed protocol

1. POST /mesh-work/claim with supported profile. Return 204 with backoff when idle. Otherwise issue an opaque expiring attempt token bound to principal, parent job, code, generation, namespace, bounds and source digest. Provide a scoped URL for the exact numerical source, including missing samples. Start with a 60-second lease and renew every 20 seconds during slow transfers. Apply existing operator authorization and limit outstanding leases per principal.
2. PUT /mesh-work/{attempt}/result with gzip bytes as application/octet-stream. Enforce compressed and expanded limits before allocation. Check identity against server state, validate format, attribute lengths, finite geometry, index ranges, topology and source attributes. Never accept a browser peer receipt or path. Structural checks and source hashes cannot prove correct heights. Restrict the pilot to trusted operators and audit random builds independently. Require independent verification before admitting untrusted results.
3. Serialize commits through the inventory owner. Recheck lease, cancellation, generation and existing winner under the commit lock. Reuse capacity check, pending intent, atomic publication and inventory observation from Cache.js and Worker.js. Compute the stored digest locally. Acknowledge only after durable observation. Return the same receipt for identical retries and reject conflicting or superseded results with 409. Count each tile once and assemble the manifest in plan order.
4. Requeue expired leases, fall back locally after bounded failures, and pause dispatch on capacity errors. Replace the fixed plan timeout for distributed jobs with a progress watchdog. On restart recover pending writes and replan from inventory. The current in-memory queue needs persisted plan selections for automatic restart.

## Storage experiment and rollout

Benchmark a versioned compact format separately. Store a contiguous Float32 height plane plus original patterns and iterations, preserving missing values. Derive X/Z, UVs and triangle indices from grid coordinates and the existing validity rules at decode time. The heights-only column excludes palette data and cannot represent a complete mesh. Keep v1 readable and isolate new writes by profile. Repacking compact uploads to v1 on the server would restore the compression cost.

Before enabling writes, shadow real tiles across levels, sparse boundaries and high iteration counts. Compare decoded geometry, palette, source identity and rendered seams with local output. Test duplicate PUT, lost acknowledgement, tab suspension, cancellation during upload, generation change, malformed data, disk full and crash recovery against test/MESH_LIFECYCLE.md. Compare 1, 4 and 8 clients with local execution using committed tiles/minute, server CPU seconds/tile, ingress, disk bytes, validation latency and retries. Enable only if throughput or CPU improves within available bandwidth and correctness checks pass.
