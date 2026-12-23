# G5 isolated transition rehearsal

The rehearsal uses two temporary SQLite inventories and mesh roots, separate loopback HTTP ports, and the peer names `owner` and `replica`. The capture tool makes GET requests to the two lab servers. The coordinator works from pinned local inputs. Its HTTP endpoints serve reads only. Transfer uses the real durable outbox, claim, read, receive, validation and acknowledgement code in-process.

The lab's existing v2 launch settings and production configuration stay in place. The local journal switches read routing between a pinned v2 baseline and v3 stores, holds reads across partial activation and rollback, and exposes a level only after both acknowledgements. The existing listener, Windows service restarts, live proxy, Docker startup and network delivery remain outside this rehearsal. The checked marker identifies the running **baseline**. A G6 release still needs its own coordinated check.

## Evidence

[Journal, digests, counts, phase history and flight results](mesh-v3-g5-results.json)

The two source indexes agreed on all 672 possible northern codes at levels 3–5. The capture compared both numerical payloads and both served v2 gzip files per indexed code. All 290 source hashes matched the original v2 headers. The 12 unindexed roots remain gaps. No missing quartet or visibility filter narrows the audit.

| Level | Indexed | Cumulative acknowledgements | Tone bytes per copy | Edge contacts | Corner contacts | Eligible tone pairs | Skipped |
|---|---:|---:|---:|---:|---:|---:|---:|
| 3 | 20 | 20 | 1,310,720 | 66 | 56 | 14,240 | 2,712 |
| 4 | 64 | 84 | 4,194,304 | 212 | 204 | 43,214 | 11,262 |
| 5 | 206 | 290 | 13,500,416 | 696 | 656 | 132,540 | 46,292 |

- One reconstruction per indexed tile was compared to both served copies. The verifier checks canonical gzip hashes and lengths, namespace, exact profile, window digest, mask, inventory, validation receipt, physical paths and outbox state. The independent reference uses integer placement coordinates and a separate palette and interpolation implementation from the G1 experiment.
- Zero discrepancies in height bits, validity or comparable tones across the full physical contacts, including mirrors. Eligible pairs share category and absolute iteration. Missing samples and different inputs count separately. The original northern preview metric excluded negative iterations and pattern −1 and required identical patterns and iterations. It reproduced 83,815 grey and 4,269 pattern pairs with zero absolute difference.
- Each level restarted after the first write with a pending delivery. Both SQLite stores reopened and the journal reloaded after each phase. Repeated requests kept one job ID per level. The final outbox held 290 delivered entries, with zero failures or pending work. The rollback rechecked all v2 hashes, sampled public v2 reads from both ports and retained the separate v3 directories.
- Matching local inventory epochs are unnecessary. A change in either host’s own epoch, revision, receipt or manifest invalidates its proof. A separate publication test changes a source after one acknowledgement and confirms that publication remains closed.

## Flight comparison

The browser reads SHA-addressed exports of the bytes served during verification. The runner checks every contributor against the G1 archive before comparing all 290 stored tone buffers on each replica. At each resolution the 12-second route covers fixed and adaptive detail with contact checks on both sides. The report binds flight exports to the completed rehearsal by checking the input manifest, both host manifests and every compressed file. Two separate local runs can therefore supply the flight and recovery evidence only when their contents match.

![Stored v2 at entry](mesh-v3-g5/v2.png)

![Stored v3 at the same pose](mesh-v3-g5/v3.png)

![Replica during the turn without haze](mesh-v3-g5/replica-turn.png)

The matched run used both exports from the final rehearsal. All eight flights stayed at full detail with zero frames over 100 ms. Each drawing buffer reached the same peak triangle count across the four modes. The two stored v3 exports and the blended preview produced byte-identical 540p entry images. The v2 rectangular color steps disappear on the foreground slope. The mixed-level turn still shows a fine diagonal density change. Some moving captures differ as the resident set changes.

| Buffer | Stored v2 FPS | Blended preview FPS | Owner FPS | Replica FPS | Worst p95 | Worst p99 |
|---|---:|---:|---:|---:|---:|---:|
| 960×540 | 119.92 | 120.00 | 120.00 | 120.00 | 8.5 ms | 8.6 ms |
| 1920×1080 | 119.42 | 120.00 | 120.00 | 119.92 | 8.5 ms | 8.6 ms |

First draw varied. At 1080p it took 555 and 770 ms for the v3 runs, versus 134 ms for stored v2. The initial pass measured 249 and 293 ms for v3. Startup merits tracking during deployment. In a separate run overlapping local verification work, the replica flight at 1080p dropped detail, averaged 93 FPS and reached 25 ms p95. The table uses the repeat after the tests and pipeline stopped. These are local measurements on Fracto-4, with no LAN transfer time.

## Repeat locally

Use Node 22.24.0 from the workspace root. The G4 blended preview archive and index are required for the visual comparison only. Use a fresh name for the browser output directory on each run.

```powershell
npm run test:terrain-cache
node scripts/capture_mesh_rehearsal.mjs
# Use the two generated directories printed by capture and rehearsal.
$snapshot = "tmp/g5-input-XXXXXX"
node servers/fracto-tiles-server/scripts/mesh_rehearsal.mjs $snapshot
$run = "tmp/g5-run-XXXXXX"
$shots = "tmp/g5-flight-$(Get-Date -Format yyyyMMdd-HHmmss)"
$log = "$shots.log"
node servers/fracto-ui/scripts/replay_mesh_flight.mjs $snapshot $run $shots "C:/Program Files/Google/Chrome/Application/chrome.exe" --pair *> $log
node scripts/report_mesh_rehearsal.mjs $run $run $shots $log
node scripts/capture_mesh_rehearsal.mjs --check $snapshot
```

The final check reads the live baseline, inventory epoch and revision, assignments, pause state, replication state and checked release again. Use a new capture if they changed. The scripts never select a production store for writing. On failure inspect the first failed phase and the local journal. Keep failed runs for comparison. The rehearsal tests restart and replay within the driver. A new CLI invocation creates a fresh isolated run.
