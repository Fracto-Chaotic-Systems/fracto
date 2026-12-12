# Distributed mesh production implementation plan

Keep the v1 geometry, namespace rules, storage layout, sync protocol and gameplay loader unchanged. Only dedicated generator sessions opt in. The tiles service remains the sole publisher. See [benchmark and protocol notes](browser-mesh-workers.md).

## 1. Establish the baseline and protect the existing collection

Treat 131K as the operator estimate. Record the actual inventory by level, active source generation, namespace, layout, bytes, pending writes and coverage. Export a consistent inventory and checksum manifest before any repairs. Confirm a restorable snapshot before replacing files. Use existing receipts and a stratified read-only sample across levels first. Throttle deeper scans off peak. Report unverified files separately. Avoid a forced full rebuild at startup.

| Finding | Action |
|---|---|
| Current ready mesh | Keep its exact bytes, path and digest. Exclude from dispatch and recheck at commit. |
| File absent from inventory | Reconcile through the inventory owner. Recover valid files before scheduling work. |
| Legacy identity with compatible profile | Use the existing explicit legacy validation path in sdk/terrain/Validation.js. It checks the numerical source, rebuilds expected arrays for comparison and re-encodes verified legacy data. Budget this CPU separately. |
| Missing, corrupt, incompatible or confirmed stale | Restore a verified current copy if available, otherwise queue an individual replacement from authoritative source. |
| Unreadable, conflicting identity or unavailable source | Report and hold for investigation. Never relabel or overwrite blindly. |

Require an itemized dry run before repairs. Reconcile totals against the initial file set and count missing indexed tiles separately. Verify untouched checksums after rollout. No bulk restructuring is required.

## 2. Extract and verify the shared builder

Separate typed-array construction in sdk/terrain/Mesh.js and v1 packing in Cache.js from Node hashing, compression and filesystem operations. Preserve existing Node exports. Build an isolated browser worker using the same code, canonical source serialization and gzip. Run fixtures covering sparse tiles, boundaries, invalid input and real samples. Require exact decoded attribute and maximum-height parity with Validation.js. Verify simulator decode and sync round trips even if gzip bytes differ. Keep incompatible browser versions disabled.

## 2.5 — Legacy Mesh Recovery

The [December 12 baseline](mesh-production-baseline.md) identified 116,453 stale meshes. Of these, 93,323 had local numerical sources and 23,130 lacked them. All 12 legacy samples with sources passed numerical validation. Treat the full set as candidates and verify each independently. Preserve the 14,635 ready meshes.

1. **Run a read-only assessment.** Refresh the inventory and reconcile changes against the baseline. Reserve stale codes from ordinary generation. Record each code, original checksum, namespace, target generation, source availability and proposed action in a resumable manifest. Start with cached sources after confirming provenance. Retrieve missing sources separately from the authoritative service with bounded retries.
2. **Verify each candidate.** Use `validate_mesh_source` in `sdk/terrain/Validation.js` with `allow_legacy: true`. Check the source digest, profile, bounds, all five attribute arrays and maximum height. The validator rebuilds reference geometry and re-encodes compatible legacy files. Measure CPU time, throughput and space needed for backups before scaling up.
3. **Classify the results.** Mark verified legacy meshes for recovery. For proven corruption, incompatible profiles or numerical mismatches, prefer a verified current copy and otherwise request individual regeneration. Hold unresolved identities, missing sources and read failures for investigation. A stale namespace alone never authorizes replacement.
4. **Publish a small pilot, then bounded batches.** Verify a restorable backup and free space first. Under the tiles service inventory owner, recheck the original checksum and target generation before writing. Skip newly ready files and reassess changed entries. Use the existing pending intent and atomic replacement path. Read back the result, verify its digest and current identity, and record the receipt and inventory update. Pause on failure and restore affected originals through the same owner if necessary.
5. **Verify completion.** Test interruption, restart, repeated execution and rollback. Reconcile every candidate to a recovered, already current, regeneration-required or held outcome. Report counts by level, confirm coverage and verify previously ready checksums remain unchanged. A second run must skip completed recoveries.

## 3. Add scheduling and durable publication

Use the Phase 2.5 manifest alongside the live inventory. For existing legacy codes, dispatch only confirmed regeneration cases with an authoritative source. Exclude held, unclassified and in-progress recoveries from both browser and local fallback queues. Continue scheduling genuinely new tiles independently.

Extend servers/fracto-tiles-server/terrain/Queue.js behind a disabled feature flag. Start with region transforms, retaining TransformPlan.js selection and canonical mirror handling. Persist parent selection and progress for restart. Dispatch bounded pages of pending codes and enforce one live attempt per namespace and code across local and remote workers. Keep one inventory owner. Coordinate pending-write recovery with active commits.

Implement authenticated claim, source download, renewal, result and release routes as described in the protocol notes. Enforce quotas and backpressure. Reject expired, cancelled and superseded attempts. Bind source digest and identity server-side. Use one commit path for local and remote work with capacity checks, atomic replacement, receipt, inventory and idempotent acknowledgement. Preserve progress, cancellation and manifest order. Resume from inventory after restart.

## 4. Pilot the generator UI and measure

Add start, pause, drain and stop controls alongside MeshTransformOperations. Show active clients, queued, leased, committed, retried and failed counts, throughput and bytes. Start with one worker per browser. Pause claims on storage pressure. Keep local fallback available and separate from gameplay.

Run shadow jobs without publishing. Then run a small isolated canary with full server numerical validation on every upload. Measure this cost separately because the validator repeats geometry work. Keep full validation by default. Consider sampled numerical checks only after explicit acceptance of the integrity tradeoff for trusted clients. Always bound decompression and validate structure and identity.

## 5. Release gates and rollback

- Compare the same pending tile set in isolated stores using local production and 1, 4 and 8 browsers. Record committed tiles/minute, CPU seconds/commit, network traffic, disk latency, retries and gameplay frame times during concurrent reads.
- Require zero fixture mismatches, unchanged previously ready files, correct coverage and manifests, and no duplicate commits. Exercise stale uploads, lost responses, suspended tabs, disk full, cancellation, crash recovery and mixed local/browser work. Run existing mesh lifecycle, terrain cache, sync and UI transform suites.
- Expand by region only when throughput improves or server CPU falls without degrading gameplay or storage reliability. If the pilot fails, disable claims, revoke outstanding leases, drain commits and resume pending codes locally. Keep verified committed results.
- Evaluate shared grid buffers or a compact format as a separate future project. Require measured gameplay and storage benefits before proposing any conversion of the existing library.
