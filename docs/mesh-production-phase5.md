# Phase 5 performance and isolated rollout

December 12, 2026

**Decision.** The one-client isolated canary passed. Keep the live rollout disabled. Four clients are the most promising configuration for a future multi-host trial. Eight clients gained only 4.7% throughput over four and pushed the 95th percentile of concurrent reads above a second in both passes.

## Results after optimization

Each pass built 24 level-10 meshes. Throughput divides 48 commits by the two elapsed times combined. CPU is mean Node process time per commit including worker threads, the test server and concurrent reads. Each latency column shows the two per-pass 95th percentiles, rounded to milliseconds.

| Producers | Meshes/min | CPU ms/mesh | Client read p95 ms | Server read p95 ms | Commit p95 ms |
|---|---:|---:|---:|---:|---:|
| Existing server worker | 112.6 | 131.8 | 420 / 214 | 11 / 8 | 1,225 / 586 |
| 1 Chrome client | 94.1 | 113.6 | 121 / 116 | 12 / 9 | 245 / 203 |
| 4 Chrome clients | 140.5 | 90.5 | 163 / 203 | 23 / 14 | 307 / 435 |
| 8 Chrome clients | 147.0 | 64.1 | 1,440 / 1,527 | 99 / 90 | 404 / 325 |

Four clients increased combined throughput by 24.7% and reduced server CPU per commit by 31.3%. The faster local pass reached 160.2 meshes/min, ahead of every individual browser pass. The two local passes differed substantially. The combined figures are directional and cannot establish a sustained speedup.

Frame intervals were 8.3 ms median and 8.5 ms p95 across the optimized comparison. Each browser-only batch transferred 10,283,634 source bytes and 18,103,011 upload bytes, excluding HTTP overhead. Server validation rebuilt the expected numerical geometry on every upload.

The initial comparison exposed read stalls of 1.76–2.36 seconds at four clients and 3.32–3.83 seconds at eight. An already validated read matching the current inventory digest now bypasses unrelated writes. Changed and damaged files still trigger observation. The server also reuses serialized source JSON, returns metadata from numerical verification and commits the inventory observation and validation receipt in one SQLite transaction. All changes were tested together. The exploratory first local pass overlapped other tests and is excluded from the table.

## Canary and rollback

One browser could claim only short codes beginning with 0133. The local worker joined after 1.5 seconds. At the third browser commit the test disabled browser leasing, checked that another claim could not start and let the server finish the job. Four commits had completed at the cutoff. The remaining 20 were all local. Final counts were 3 browser and 21 local, with zero retries or client errors. A separate automated test revoked an outstanding lease and rejected its late upload.

Across the initial comparison, optimized comparison and canary, all 408 outputs matched the complete decompressed original bytes. Each isolated inventory had exactly 25 ready meshes, zero pending intents and unchanged reference bytes. Manifest order, checksums and durable validation receipts were verified. No live jobs, mesh migration, new accounts or deployment activation were part of the test.

## Scope and reproduction

The test used two passes in opposite order on Windows with Chrome, Node and SQLite on a single machine. Each client used the application's MeshGenerator and a dedicated browser worker with a distinct fixture principal. HTTP used loopback. The comparison disabled local fallback during the timed browser runs. Each run used a fresh SQLite store and included startup and manifest publication. Commit latency spans inventory intent through validation confirmation. The simulator rendered one 131,072-triangle native mesh with a moving camera at 640 × 360. A separate HTTP read fetched that mesh every 200 ms after the previous read completed. This is a rendering and read-contention probe. Multi-machine bandwidth, deployed authentication, Docker storage latency and full navigation under load remain unmeasured.

[Raw results and selected checksums](../benchmarks/mesh-production-2026-12-12.json) include browser and GPU details. The first fixture entry is the read-only reference. The source tiles and gzip meshes were selected by compressed-size quantiles from 881 ready level-10 entries with local sources. Data files stay outside version control.

From the repository root, use an isolated copy of the remote-default shortcode tree with the original numerical files and matching meshes under its meshes subdirectory. Set CHROME_BIN if Chrome is outside the default Windows location. The harness uses a fresh subdirectory of tmp for each execution.

    node -e "const fs=require('fs'),r=require('./benchmarks/mesh-production-2026-12-12.json');fs.mkdirSync('tmp',{recursive:true});fs.writeFileSync('tmp/selection.json',JSON.stringify(r.selection))"
    node scripts/mesh_benchmark/run.mjs tmp/phase5-data tmp/selection.json 2
    node scripts/mesh_benchmark/run.mjs tmp/phase5-data tmp/selection.json 1 --canary

For future deployment controls see the [operations guide](mesh-production-operations.md).
