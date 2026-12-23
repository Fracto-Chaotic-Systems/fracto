# G4 reader and pipeline measurements on Fracto-4

[Raw runs, timings and capacity sweep](mesh-v3-g4-results.json) · [Transition plan](mesh-v3-plan.md#g4--integrate-readers-and-measure-the-pipeline)

## Flight

Chrome WebGL2 on Intel Arc 140V, competing simulator tab switched away. Local HTTP replay used the same 290 stored level 3–5 centers (20/64/206) from the .98 v2 capture. The v3 replay used their decoded samples and original source digests. This checks rendering and leaves source provenance and cross-host qualification to the pilot.

Three alternating 12-second circuits per mode per drawing buffer. Pixel ratio was fixed to one. The figure eight climbs from 0.13 to 1.3 at 540p or 2.6 at 1080p, then descends. Each run displayed levels 3/4/5, 3/4 and 3. First draw is the median in milliseconds. FPS is the lowest run in each group, frame percentiles are the worst run in milliseconds.

| Buffer | Mode | First | FPS | p95 | p99 | Peak triangles | Resident files at finish |
|---|---|---:|---:|---:|---:|---:|---:|
| 960×540 | v2 stored | 133.3 | 119.92 | 8.5 | 8.6 | 1,466,370 | 129 |
| 960×540 | v2 blended | 191.2 | 120.00 | 8.5 | 8.6 | 1,466,370 | 129 |
| 960×540 | v3 stored | 132.0 | 119.75 | 8.5 | 8.6 | 1,466,370 | 129 |
| 1920×1080 | v2 stored | 131.7 | 119.67 | 8.5 | 8.6 | 1,941,506 | 161–165 |
| 1920×1080 | v2 blended | 200.9 | 120.00 | 8.5 | 8.6 | 1,941,506 | 159–161 |
| 1920×1080 | v3 stored | 126.5 | 119.75 | 8.5 | 8.6 | 1,941,506 | 161–165 |

Zero governor changes and zero frames over 100 ms. All measured frames ran at full detail. Beneath and topside contact heights agreed across modes. The benchmark measures animation frame cadence and the scene's first draw, including startup work. A refresh-limited result does not measure spare GPU capacity.

**Visual review.** The large rectangular color steps across the near pink slope in v2 disappear in v3. Grey iteration bands and the colored peaks along the coast remain distinct. In a separate 960×540 pass the stored v3 and blended preview PNGs matched byte for byte at the entry pose and on the turn, both with haze 25 and haze off.

**Mixed levels.** A fine diagonal change in sample density remains visible on the right of the turn in both blended modes. No new open gap was apparent there. Streaming can change the resident set between runs. The 1080p captures did not all match pixel for pixel. Keep mixed-detail transitions separate from same-level palette comparisons.

## Isolated production replay

One existing compute lane, one output in flight, identical spatial order over the 4×4 level-5 block under 032. Reconstructed numerical JSON from compact samples is parsed on each cache miss. Fresh temporary SQLite stores per pass, production worker and telemetry, local file publication, outbox claim, transfer, peer validation and acknowledgement. Warm repeats reuse the producer reader and worker. The validation stores start empty each pass. RSS is the process high-water mark including both stores, source fixture and worker. No LAN or Docker costs are included.

| Profile | Pass | Producer reads/output | Hits | Validation reads/output, both stores | Bytes/file | Peak MiB | Tiles/min |
|---|---|---:|---:|---:|---:|---:|---:|
| v2 | cold | 1.875 | 102 | 8.25 | 249,921 | 297 | 244.5 |
| v2 | warm | 1.875 | 102 | 8.25 | 249,921 | 309 | 257.0 |
| v3 | cold | 3 | 292 | 6 | 250,708 | 420 | 245.2 |
| v3 | warm | 0 | 340 | 6 | 250,708 | 472 | 307.3 |

Median milliseconds per tile. Build includes pack and compression. V2 measures its entire tone pass. V3 separates histogram lookup/build and corner palette work. Replication runs from publication to local acknowledgement.

| Profile | Pass | Tone or histogram | Palette | Build | Pack | Owner validation | Replication |
|---|---|---:|---:|---:|---:|---:|---:|
| v2 | cold | 43.40 | — | 73.78 | 0.40 | 115.82 | 21.08 |
| v2 | warm | 39.81 | — | 67.32 | 0.39 | 115.89 | 21.13 |
| v3 | cold | 0.09 | 30.54 | 59.28 | 0.46 | 53.94 | 43.51 |
| v3 | warm | 0.04 | 26.74 | 53.64 | 0.48 | 53.21 | 39.10 |

- For capacities 25, 40 and 64 the cold/warm source read counts were 72/64, 48/25 and 48/0. Use 64 with a 64 MiB ceiling per v3 reader. Production uses immutable digest snapshots and shared sample buffers. Tone caches budget an estimated 32 MiB per builder. The worker saw 48 histogram misses cold and zero warm, with 24 of 64 corners reused each pass.
- The first v3 trial rebuilt every receiver window from scratch and managed 115/133 tiles per minute. Reusing verified samples within one immutable snapshot cut median warm replication from 183 to 39 ms. V3 still independently validates received content. Offline audits bypass this cache. All 16 transfers per pass were stored and the queue drained.
- The two-store v3 replay used more memory and took longer to acknowledge each tile than v2. Serial acknowledgement cannot establish queue stability under concurrent load. Keep concurrency unchanged until sustained cross-host measurements show stable memory and backlog.

## Reproduce from a local capture

Run from the root with a v2 directory containing `records.json` and SHA-named gzip files. The comparison also needs the matching G1 blended preview archive and index under the UI checkout. Only the v2 preview mode requests them. Use new output directories.

```powershell
node servers/fracto-ui/scripts/prepare_mesh_replay.mjs tmp/tone25 tmp/g4-replay
node servers/fracto-ui/scripts/replay_mesh_flight.mjs tmp/tone25 tmp/g4-replay tmp/g4-trial "C:/Program Files/Google/Chrome/Application/chrome.exe"
node servers/fracto-tiles-server/scripts/benchmark_mesh_pipeline.mjs tmp/tone25 3 --capacity
node servers/fracto-tiles-server/scripts/benchmark_mesh_pipeline.mjs tmp/tone25 2
node servers/fracto-tiles-server/scripts/benchmark_mesh_pipeline.mjs tmp/tone25 3
```

Append `--inspect` to the flight command with a different output directory for one pass through the three 540p modes. Each live compact plan and inventory must include its exact profile. Update the server and reader together before using these readers with a pre-G4 lab deployment.
