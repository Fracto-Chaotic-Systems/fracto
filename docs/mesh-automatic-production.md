# Continuous v3 mesh production

The [block production guide](mesh-block-production.md) covers transport, fallback and timing counters. The operator controls work with both individual and grouped submissions.

## Daily operation on the lab servers

Use the browser on the server you want to do the work. Once that server has the local operator release, ordinary level changes need no coordinator, listener, release, AI session, or matching peer version.

1. In **Admin → Servers → this server → meshes**, compare saved and active levels. Enter the levels to keep and the levels to add. For example, change `3,4,5,6,7,8` to `3,4,5,6,7,8,9`. Use levels 3–34 in any order, including gaps.
2. Select **Save this server's levels**. The server counts indexed column lengths. New levels read and pin numerical sources as each 5×5 window is built. A missing or corrupt tile is discovered when its window is needed. Previously prepared levels keep their saved source hashes. The prior assignment stays active until the new one commits.
3. Open **Automation → Mesh Production** on that server. Start a client in each browser tab you want to use. A waiting client can pick up new work. The default queue skips finished meshes. If discovery is paused, resume it in Manager.
4. When all assigned levels are complete, add more levels on that server or divide work between servers. One server can produce 9 while another produces 10. Adding levels leaves existing work in place. Finish active work and drain pending deliveries before removing a level.

### Spatial production

Automate groups eligible v3 tiles into 25 by 25 squares. Compatible tabs claim a square and walk alternating rows in six-column strips. Arriving workers can take unstarted work when all squares are occupied. Each mesh retains its own completion, gap and replication records.

With block transport, two uploads can overlap computation. A tab sends a group at 16 results, 8 MiB or two seconds after its first result. Pause flushes the current group and waits for local completion. Stop releases remaining work. Accepted results can still commit after Stop. **Accepted** counts queued items for this client. The completion count advances after local publication. The replication count covers the server, including other workers.

Add `?singleMesh` to the page URL before starting a tab to compare the individual pipeline. Older servers and clients continue using individual results. The owner can group up to 16 new block meshes for storage. Each file retains its own write guards and recovery record. Repairs keep their original serial path.

### Recovering source gaps

When an operator client encounters a missing, malformed or changed numerical source, the server records the affected mesh and the source code together before the tab stops. Select **Resume** to continue elsewhere. Other tabs keep working. Several windows can depend on one source. The server records additional gaps for the same known source without repeatedly stopping browsers.

Check **Failures** on the producing server. Correct the numerical source shown in the record, which may be a neighbour of the mesh. Restore the original data for previously pinned sources. Select **Retry gaps for this source** to queue its open meshes or **Retry** for one mesh. **Retry all** includes other open build failures on assigned levels. Dismissed gaps need to be reopened. The registry persists through restarts. Successful rebuilds resolve the records. Compare ready and indexed totals to confirm level completion.

### Replication throughput

V3 operator production leases up to 16 meshes or 16 MiB of compressed data at a time. Each batch sends up to two parallel groups of eight files. When more work is due, a second batch for the same destination can use a free sender slot. Other ready peers get priority. The default sender has two slots. Setting `FRACTO_MESH_ACTIVE_PEERS=1` limits it to one batch at a time.

A fully acknowledged batch can continue on the next 50 ms scheduler tick. Empty queues cool down and failures retain retry delays. Each lease settles independently. A slow receive has up to 90 seconds to finish. Background checks still cover up to 64 records, with a 64 KiB request limit. If an older peer rejects a check or offer as too large, the sender splits the read-only request and verifies both replies before proceeding.

### Sharing and taking over work

Assignments persist locally. The admin service retries publishing the level count and ownership for new levels in the background. Mesh transfers queue while a peer is offline or incompatible. The peer must have the same indexed count and accept the assignment before receiving meshes. It checks actual coverage and source hashes for each incoming window. A sharing warning can be investigated while local production continues. Keep an eye on disk space during long outages.

Give each level to one producer. Saving a level with a known peer claim is an explicit takeover. The former owner drops just that level when it confirms the replacement against its prior claim. Avoid running clients for the same level on disconnected hosts. If both assigned a new level independently, their local data may differ. Resolve the overlap before relying on replication.

### Earlier automated flights

The commands below describe the older coordinated workflow. For a flight still under automatic control, use `node scripts/mesh_ui_handoff.mjs RUN_ID check` on Fracto-4 at a paused grant boundary, then use `finish` to retire that run. Do not repeat the handoff on an operator-controlled server.

**Level 10 is the first production milestone.** Continue past it automatically while the pair has usable numerical inputs and disk space. For early development, prioritize short iterations and actual flight results. Run focused tests while editing and the full gate once per coordinated release. Do not make additional telemetry, repeated rehearsals or manual level approvals prerequisites to production.

## Release and deployment

Listener 1.16.0 and its matching tiles-server release stop at 10. The 1.17.0 changes remove that stop. Publish related changes together with `npm run push:repos -- mesh-automatic-production`. A listener update alone cannot change the running tiles-server code. Keep the level-3 stores, activation manifest and roster. Both applications must support the requested range and agree on the v3 run, namespace and proof.

Use one coordinated deployment from Fracto-4. Each server verifies the checked release and builds its local image in parallel while the existing application stays available. The coordinator waits for both image IDs, then restarts .182 and checks readiness before restarting .98. Each host checks its own mesh files before and after the change. Deployment does not run the full test suite again. Production stays paused until started.

## Operating the v3 pair

On Fracto-4, after deployment, inspect the baseline with these read-only commands.

~~~powershell
$ctl = Join-Path $env:LOCALAPPDATA 'FractoLabH1\labctl.ps1'
& $ctl auto status
node scripts/verify_mesh_replicas.mjs 3
~~~

When ready to start, run `& $ctl auto start` once. It requests all levels supported by the tile SDK (currently 34). Use an optional number only for a deliberately shorter run. The enrolled pair keeps the signed v3 run until completion or an operator stop. Its status shows `expires: null`. Pauses, offline time and coordinator restarts do not require renewal. The agents still check the enrolled hosts, selected store, application revisions and production grant. Missing sources, insufficient disk space or conflicting replicas can pause progress earlier. Inspect progress with `& $ctl auto status`. Use `auto pause`, `auto resume` or `auto stop-after-level` with the same wrapper. In-flight batches can finish after a pause. Advancing levels requires no deployment or restart.

Timeouts apply to individual operations. If a running batch reports no progress for an hour, the listener reports `job-stalled` and checks the live job before retrying. Repeated stalls can pause dispatch for investigation. A worker that stops reporting progress for 24 hours can be replaced, and individual Docker commands have a 24-hour limit. The production authorization remains valid. Deployment and other maintenance approvals retain their own deadlines.

1. Fracto-4 compares level 3 and verifies the generation grant on .98. For levels 4 and 5 both servers must reproduce the original 5×5 window proofs.
2. From level 6, .98 supplies its indexed codes. Through 10 it uses a bitmap. Higher levels use sorted fixed-width shortcodes so storage scales with actual inputs and even the longest codes remain exact. This handles the twelve level-6 index omissions on .182 without editing either numerical index. Both servers read and validate their own numerical inputs, in pages of up to 512 tiles. A missing input or differing window digest holds admission. Check the affected numerical source and retry. Never substitute zeros or omit an owner tile.
3. The replica admits each level first. Each server persists the source hashes, level proof and paused queue together. Replication follows the admitted level. Only .98 gets the production grant. It generates up to 4,096 missing meshes per batch while the replication queue transfers validated files to .182.
4. In listener 1.17.1 with the matching tiles server, wait for transfers to drain and compare the recorded file checksums, byte totals, tile coverage and window hashes. The normal level transition uses the validation records from publication and receipt. It does not fetch each file or rebuild the terrain. A gap or conflict holds advancement.

If a visual defect appears, run `node scripts/verify_mesh_replicas.mjs N` with the affected level number. It reads both copies, compares the compressed bytes and decodes the matching mesh. Matching copies can still share a rendering defect. The separate `mesh-work/audit` diagnostic checks the numerical inputs and seams.

## Historical v2 workflow

Listener **1.11.0** implements A1 and A2 for the existing paired stores. Fracto-4 coordinates, .98 generates and .182 receives. Installing the listener leaves production at its current level. A3 adds a read-only flight renderer in the UI. A4 remains future work.

The original v2 rollout instructions below predate the [v3 transition](mesh-v3-plan.md).

## Operator controls on Fracto-4

After the coordinated listener rollout to all three hosts, use the enrolled operator account. Check the baseline before starting.

```powershell
$ctl = Join-Path $env:LOCALAPPDATA 'FractoLabH1\labctl.ps1'
& $ctl hosts
node scripts/verify_mesh_replicas.mjs
& $ctl auto status
```

**Only when ready to advance**, run `& $ctl auto start 5` once. Use 4 instead to stop after one new level. The command authorizes the run, including a serial restart of the existing containers if the replication ceiling needs raising. Expect a brief interruption on each server, replica first. No image build, deployment, re-enrollment, or new store is needed. Repeating start during a run with the same ceiling returns its status.

| Command | Effect |
|---|---|
| `& $ctl auto status` | Show the journal, current step, retries, hold reason, audits and replica watermark. Check `context.paused` for a held run. |
| `& $ctl auto pause` | Stop issuing new steps. An in-flight step can finish, including a bounded job and its transfers. |
| `& $ctl auto resume` | Retry from the saved checkpoint after addressing a hold. |
| `& $ctl auto stop-after-level` | Finish and compare the current new level, then stop. During preflight this selects level 4. |
| `node scripts/verify_mesh_replicas.mjs 5` | Independently read and compare level 5 from both public endpoints after completion. Also accepts 3 or 4. |

One request lasts up to 24 hours. If it expires, check both queues and any outstanding job first, then start again with the same ceiling once idle. An admitted level is reused. For an index conflict, check the first differing code in status and the owner agent's `auto-index-<run>-<level>.json` for the complete differences. Resolve source errors separately and resume. Keep both hosts on the same application build throughout. Do not combine manual M3 changes with an active run.

## A1. Restore the pair and establish the starting point

1. Bring .182's application and agent back online. Check the last successful contact separately from the last successful delivery. From Fracto-4 run `node scripts/verify_mesh_replicas.mjs` while still at level 3. Expect 20 identical indexed files and 1,631,357 bytes for the audited set. The other 12 northern roots are known coverage gaps.
2. Read both live summaries and inventories. Confirm the same v2 namespace, seed roster, current code coverage and compatible application revisions. Confirm .98 owns [3], .182 owns no levels, both queues are paused, no active jobs or invalid/stale files, and a current owner audit. Reuse the audit if its inventory revision and coverage match. If missing, repeat only the level-3 audit. Distinguish an offline peer, retrying transfers, and actual content conflicts. A cumulative failure count need not return to zero.
3. Keep the original launch release, roster, volumes and `--mesh-v2=...:3:3` seed. Do not initialize or activate again. The present launcher reads `replicaMaxLevel` from each host's `config/mesh-m3/launch.json` at startup and defaults to 3. Before level 4, set the same ceiling on both hosts and restart the services, one host at a time. Verify both live settings. Changing the ceiling alone cannot recover higher-level publications missed while the limit was lower.
4. Budget **both** destinations. Include numerical cache growth, remaining outputs, queued replica bytes, temporary files, free inodes and the configured reserve. Start with the existing 1,250,000 bytes per missing mesh plus 2 GiB working allowance, then adjust from measured sizes by level. Never extrapolate the small, sparse level-3 average to deep levels. Stop scheduling before either disk reaches reserve. Keep the last accepted terrain readable.

The original activation chain remains pinned to level 3. The separate `mesh.auto` operation checks the deployed application marker, both image IDs, the enrolled pair and the reviewed M3 scripts. The [manual M3 procedure](mesh-m3-lab.md#advance-one-level-at-a-time) already supports higher levels. Run it only after the pair and replica ceiling are ready. Its checkout and running-release checks still apply.

## A2. One operator decision, one resumable run

The enrolled listener accepts a bounded production request. Reuse the existing group, identity checks, transport, grants and operation journal. Offer start-through-level, status, pause, resume and stop-after-level. Bind the request to this namespace, roster, owner and a maximum level. Let it survive agent restarts. Use the installed compatible application and its actual revision set, independently of the original seed and newer documentation-only commits. Keep application deployment separate. No new per-batch approvals, key exchange, full release tests, legacy surveys or v1 reconciliation.

Persist the run ID, level, expected index and window hashes, admission state on each host, grant revision, active job ID, last accepted audit and replication watermark. Make the current stores authoritative after interruption. A repeated command attaches to an existing run. Never blindly resubmit after a timeout. Give the operator one concise reason for a hold, with affected host, level, code, expected and observed value, retry count and next action.

For each consecutive level up to the ceiling, reuse the existing operations in this order.

| Phase | Automatic action | Condition to move on |
|---|---|---|
| Probe | Compare sorted indexed codes before warming. Probe .98 then .182. Compute each host's window digest from the actual numerical inputs, including neighbours. | Counts, code hashes, window hashes, namespace and prior coverage agree. No unreadable or malformed required input. |
| Admit | Admit on .182 first, then .98. Record matching proof and verify both paused targets. | Both committed exactly the same next level. If only .182 advanced, re-probe and finish .98. Rebuild lost in-memory previews as needed. |
| Assign | Extend .98's existing grants through this level. Verify both hosts see the same decision. | .182 has no generation grants. No overlapping owner or pending assignment. |
| Produce | Submit a bounded job of up to 4,096 missing tiles on .98. Close discovery immediately and allow workers to finish that job. Track completion locally, repeat while pending rows remain. | Every eligible code is ready with a validation receipt. Stop on exhausted attempts, conflicting bytes, capacity hold or no progress. |
| Replicate | Deliver asynchronously during generation through the durable outbox. Retry unavailable peers with backoff. Use duplicate receipts and periodic reconciliation. | For levels 4 and 5 compare both complete per-level manifests and served files, including code, byte length, SHA-256 and window identity. Flag missing, extra, invalid and stale rows separately. |
| Accept | Audit the completed level on .98 once for numerical reconstruction, inventory, receipts and seams. Overlap auditing with replica catch-up. | Owner audit passes at the current revision and the replica is complete. Record results, move to the next allowed level or pause at the ceiling. |

The independent comparison script enumerates the selected level and checks its admitted coverage and windows. At scale compare paged manifests and stream only differing or sampled files, retaining full per-file validation on receipt. Record validation incrementally and reuse it where the existing audit contract permits. Keep the current full owner audit until any replacement has demonstrated equivalent detection.

If .182 drops out after a grant, let .98 finish the current bounded job within its disk budget. Retain the outbox and pause advancement. Resume automatically on recovery after checking the grant and actual job state. Never promote a disconnected peer. The service warms indexed inputs from the configured numerical source. If a fetch or validation fails, check the source and repeat the probe. For divergent indexes, report the exact differing codes. Repair the affected numerical data through a separate explicit step before resuming. Do not silently drop codes, insert zeros or overwrite differing valid meshes.

**Acceptance tests** should use disposable paired stores. Exercise multiple batches, a completed level followed by the next, mismatched codes with equal counts, corrupted or absent neighbours, low space on either host, disconnect after a write, lost acknowledgement, coordinator restart during submission, partial admission, duplicate requests, no-progress retries and the ceiling. Verify no level above the ceiling is admitted and the replica never generates.

## A3. Render early and use the first levels as a benchmark

- **Level 4**. Previous surveys counted 64 codes on each host. Measure a local-only reference run with no browser generators. Record source warm-up and audit time separately. Begin the [flight harness and one-level terrain pass](mesh-flight-plan.md#steps) using real v2 files as soon as level 4 is accepted. Level 3 is already useful for wiring the loader.
- **Level 5**. Previous surveys counted 206 codes on each host. Test near/far level selection, parent fallback, missing roots and mixed-resolution transitions along a repeatable route. Check seams, colour, relief, height sampling, frame times, first draw and visible stalls. Test both origins. Fix rendering errors independently from corrupt source or mesh data.
- **Before level 6**. Pause at 5. Compare the next numerical index while rendering work proceeds. Historical counts were 602 versus 590. These counts alone cannot identify the missing or differing codes. Correct only the new level's inputs and repeat the probe. Raise the ceiling only after resolving discrepancies and reviewing capacity and flight results.

### A3 field results, 2026-12-22

The [Games test renderer](../servers/fracto-ui/src/pages/games/meshflight/README.md) consumes the existing v2 inventory. Production remains paused at 5. The A2 run `210782eb-0670-4712-a8c3-3a550eaa496b` supplies the reference. No accepted meshes were regenerated. Level 4 had 64 new files, with .98 as the only owner and no browser generators started. Journal step times include listener overhead.

| Level-4 step | .98 | .182 |
|---|---:|---:|
| Source warm-up | 4.293 s | 6.390 s |
| Production | 69.832 s | receive only |
| Reconstruction audit | 51.307 s | owner only |
| Manifest verification | 1.935 s | 2.787 s |

The 206 level-5 files replicated successfully. For the rendering check both origins advertised matching catalog entries for 20 roots, 64 level-4 files and 136 level-5 files in complete child quartets. The other 70 level-5 files do not complete a quartet. In adaptive mode an incomplete branch stays on its ready ancestor. The 12 absent northern roots show the reference grid.

The final paired passes ran on Fracto-4 in headless Chrome with the Intel Arc 140V GPU, 960×540, 25% haze and a −8° peak setting. Each used a new browser profile, a read-only loopback proxy and the same 12-second figure eight after loading. First draw is the first submitted terrain frame. Frame intervals measure browser animation callbacks. These measurements exclude the full dashboard and do not establish a sustained frame rate for other hardware.

| Origin | First draw | Frames/s | p95 | Worst | Frames over 100 ms |
|---|---:|---:|---:|---:|---:|
| .98 | 857 ms | 119.7 | 8.4 ms | 41.6 ms | 0 |
| .182 | 437 ms | 120.0 | 8.4 ms | 8.6 ms | 0 |

Both changed between levels 3/4 and 3/4/5 and sampled 0.390174 beneath and 0.328744 topside at (−0.65, 0). An earlier .182 run recorded a 116.7 ms frame, so keep tracking stalls. A separate check of the matching catalog decoded .98 files and compared all 257 heights and validity bits on each of 370 same-level shared edges. No mismatches were found. Tile-aligned colour changes remain visible. Adjacent texels of the same pattern sometimes carry different stored tones. Keep those observations separate from source integrity failures.

The read-only level-6 index comparison found 602 codes on .98 and 590 on .182. Only .98 reported `103301`, `103303`, `121322`, `123100`, `123102`, `123120`, `123122`, `123300`, `123302`, `123303`, `123321` and `123323`. No code was unique to .182. The v3 workflow above now handles differences in numerical index membership. No numerical inputs were modified.

## A4. Scale measured output

Use **unique validated owner meshes per minute** and **unique replicated meshes per minute**. Count neither retries nor duplicates as output. Record end-to-end time through acceptance, not just compute time. Compare the same representative warm and cold tile sets in a disposable store for tuning. Never delete accepted production data to repeat a benchmark.

1. Measure local-only, then one browser, then two distinct client identities against .98. Keep clients on the active job with discovery closed. Current .98 configuration allows two browser leases. The implementation caps total concurrent leases at eight and allows one per worker identity. Increase limits only when justified. Keep .182 available for serving and receiving.
2. The [compute worker](../servers/fracto-tiles-server/terrain/Compute.js) serializes work. [Window verification](../sdk/terrain/Cache.js) reconstructs geometry, compares decompressed bytes and performs canonical gzip on .98 for each browser output. Client count alone cannot remove that cost. Compare a bounded server worker pool and multiple local leases with browser offload before extending the client fleet. Retain one coordinated publication queue, bounded memory and identical canonical hashes.
3. Use existing one- and fifteen-minute rates, per-stage timings, cache misses, downloads, CPU, memory, event-loop lag, commit waits, replication backlog and time to disk reserve. Add queue age and per-level accepted counts if unavailable. Track throughput alongside simulator frame times. Distinguish completed batches from sustained steady-state rates on small levels.
4. If sources dominate, prefetch a bounded lookahead and reuse halo reads. If compute wait grows, test a second compute lane with measured memory headroom. If publication dominates, reduce transaction overhead while preserving receipt/outbox atomicity. If replication falls behind, measure network and receiver validation before increasing transfer concurrency. If repeatedly selecting 4,096 tiles rescans earlier output, persist a pending cursor with a final gap scan.
5. Increase one limit at a time. Keep the smallest configuration close to peak sustained output. Revert a step when it only increases latency, retries, memory pressure, replica lag or flight stalls. Once stable, raise the ceiling in small increments within both hosts' measured capacity. Leave room for future storage upgrades.
