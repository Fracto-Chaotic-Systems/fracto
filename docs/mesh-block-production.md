# Scalable v3 mesh production

Implemented locally for operator-controlled production after P1–P4. Keep the v3 5×5 blend,
file format, flight reader, level assignments and existing ready meshes. Use a
**25×25 block as the unit of scheduling**, a bounded group of tiles as the unit
of transfer, and an individual tile as the unit of completion and repair.

## Target and baseline

The objective is 70 million unique ready meshes. At the December 28 three-tab
rate of 50.6/min, continuous production would take about 961 days. At 303 kB
per compressed file the final files alone would use about 21.2 TB per full
copy. Recalculate using each level's actual sizes. Add source data, indexes,
temporary writes, filesystem overhead and free space separately.

| Finish in | Fleet ready meshes/min | Ready meshes/s | Compressed output at 303 kB each |
|---|---:|---:|---:|
| 90 days | 540.1 | 9.0 | 2.7 MB/s |
| 30 days | 1,620.4 | 27.0 | 8.2 MB/s |
| 7 days | 6,944.4 | 115.7 | 35.1 MB/s |

These are planning rates at continuous utilization. Divide by the active
fraction of each day to allow for downtime. A second full copy needs the same
sustained delivery rate. Count each centre once across producers.

The prior three-client sample ran at 73.4/min on 166 kB files. The recent one
delivered 15.7 MB/min versus 12.2 MB/min before. Different regions make raw
tile rates a poor comparison. Median browser build took 133 ms, previous upload
wait 1.25 s and result submission through receipt 4.34 s. These overlap. Even
three continuously busy workers at 133 ms each would illustrate only about
1,350/min before transfer or publication costs. Measure actual mean service
time and sustained output before sizing the fleet.

## Implementation and measurement

Compatible Automate tabs use `blocks.version = 1` from production status.
Use `?singleMesh` for a per-tab comparison. Set `FRACTO_MESH_BLOCKS=0` on the
tiles service to disable new block claims, or `FRACTO_MESH_BLOCK_STRICT=1` to
check every submission. Manual jobs, repairs and older clients retain the
individual routes. No change to level policy or the production profile is needed.

### T1–T4 operator lab mode

Automate tabs offering `v3-blocks-2` use this path only when the owner returns
`bulk: true` to a lab principal. It is specific to v3 block production. Manual
work, repair, authenticated user accounts and strict comparisons stay separate.

1. **Prepare strips.** Plan the union of indexed 5×5 dependencies for up to
   24 centres and 120 distinct inputs. The previous compressed sizes guide
   the strip width. Enforce a 16 MiB payload per response with continuation
   offsets. Share up to 12 concurrent source loads across tabs, coalesce new
   source pins and reuse compressed samples. A missing source still goes
   through the ordered gap recorder for the affected client.
   A source that was read, checked and pinned before goes out as its stored
   file (`StoredSources.js`): the server compares nothing and packs nothing, it
   describes the window from the pinned digests. The browser recomputes each
   digest and refuses other numbers. The sources of centres a client leaves
   unfinished are in doubt and take the full path from then on, as do missing
   files. `stored_sources` and `repacked_sources` count both ways. Set
   `FRACTO_MESH_STORED_SOURCES=false` and restart to compare.

   A source nobody has read before goes out first, before its strip: a second
   worker in the tab unpacks it, checks its numbers and answers with the digest,
   which the owner records (`learned_sources`). The owner reads a source itself
   only if the tab could not, if it has no file, or if it is in doubt, and then
   records the gap. Tabs of an earlier build do not offer this (`digests` in the
   source request) and leave the first look to the owner.
2. **Keep the worker supplied.** Read up to two pages ahead, in cursor
   order. Send groups at 32 results, 8 MiB, four seconds or drain, whichever
   comes first. Two uploads can overlap. Each built tile still emits its
   paired preview. The timer flushes partial groups and never delays a build.
3. **Trust the browser.** Use the worker triangle count and gzip size along
   with the reserved window and file digest. Skip numerical recomputation,
   sampling and mesh decoding on the producer for these submissions.
   A receipt here means the lab trusted those bytes. A bad mesh can be
   published and copied. Inspect previews and use individual repair as needed.
   Keep lease ownership, framing, retry identity and durable storage. Share
   capacity and directory preparation, flush each affected parent once per
   publication group and account for attempts on completion or retry.
4. **Forward committed bytes.** Keep up to 512 recent meshes within 64 MiB.
   Prefer recent copies while reserving oldest work in each backlog batch.
   On eviction or restart the durable outbox reads files with up to eight
   concurrent opens. Both endpoints must advertise binary support. Otherwise
   the sender uses JSON. Acknowledgments retire deliveries independently of
   browser progress. Peer downtime leaves work queued.
5. **Trust the paired server (ADR-0038).** The receiver compares the SHA-256 of
   the bytes, the receipt and the window identity in the mesh header, with its
   own coverage and recorded digests. It learns unseen digests from the header.
   It does not unpack the geometry or read a source tile. Set
   `FRACTO_MESH_TRUST_PEER=false` on the receiver and restart to compare.

Compare equal-duration runs on the same level using the change in local
ready count and the peer backlog. Browser timings overlap. Do not add them
to estimate wall time. Inspect these additional production metrics.

| Stream | Counts | Timings in ms |
|---|---|---|
| Browser inputs | `bulk_dependencies`, `bulk_centres` | `bulk_prefetch_ms`, `bulk_pack_ms`, `browser_page_idle_ms` (wait seen by the tab once per nonempty page) |
| Browser publication | `trusted_results`, `publish_groups`, `publish_files` | `destination_ms`, `group_directory_ms`, `group_commit_ms` |
| Sender replica | `replica_hot`, `replica_disk`, `replica_binary` | `replica_offer_ms`, `replica_read_ms`, `replica_transfer_ms`, `replica_batch_ms` (after claim until finish request), `replica_finish_ms` |

### Earlier block clients and comparison mode

The owner pages up to six centres at once, ending the page early after
40 distinct sources so the dictionary never exceeds 64 entries. The browser
prefetches one page. It retains up to 48 MiB of compressed inputs per block
alongside the existing worker cache of 64 decoded entries. Only the worker
can reuse decoded samples across blocks. Sparse windows and eviction can
require extra transfers. The owner allows four source pages to prepare at
once. Up to 128 accepted results share a 64 MiB payload budget, reduced to
16 MiB when the oldest queued or publishing result exceeds five seconds.
Up to 16 files can publish concurrently. Group completion waits up to 8 ms
to collect nearby writes once at the head of the owner queue.

The first result of **each block** gets a full numerical comparison. This
samples more often than one in 1,000 and covers new workers immediately.
Sibling publications wait for that comparison after acceptance. A mismatch
records the cohort in journal metadata and forces strict checking for that
client in this process. Authenticated user accounts always use strict mode.
The lab fast path can miss structurally valid numerical errors. Keep the
existing individual repair workflow for suspect results.

Read the browser stream in production metrics alongside the existing
source, worker, file flush, commit and receiver series. Timings are in ms.

| Counters | Interpretation |
|---|---|
| `block_claim_ms`, `block_source_ms` | Reservation and source page service |
| `block_body_ms`, `block_accept_ms`, `block_response_ms` | Body read, admission including digests, and prior browser round trip reported on a subsequent group |
| `block_wait_ms`, `block_validate_ms`, `block_completion_ms`, `block_ready_ms` | Publication queue, verification, grouped job transaction, and total admission through local completion |
| `block_claims`, `block_source_pages`, `block_sources`, `block_repeat_sources`, `block_source_bytes` | Leases, logical pages, first and repeated source deliveries within blocks, and compressed input payload |
| `block_groups`, `block_submitted`, `block_result_bytes`, `block_accepted` | Unique groups, items, framed upload bytes and admitted items. Divide submitted by groups for mean fill. |
| `block_failed`, `block_verified`, `block_mismatch` | Failed publications, full comparisons attempted and failed reference checks |

The status `blocks` object exposes reserved centres, queued and writing
counts, payload bytes, oldest age, free credits and the latest mismatch.
Use `created` and peer storage counters for throughput. Acceptance is volatile.

Run the optional isolated fixture from the root in PowerShell.

```powershell
$env:FRACTO_BLOCK_BENCH = '1'
try {
  node --test --test-name-pattern='block dense' servers/fracto-tiles-server/test/mesh_fresh_v3.test.js
} finally {
  Remove-Item Env:FRACTO_BLOCK_BENCH
}
```

The synthetic square with clipped source coverage committed 625 files from
133 logical pages and 40 fixed-fill uploads. With the compressed cache the
same 625 inputs required zero repeat transfers, down from 298. This exercises
the SDK and owner in process. The browser time limit can flush smaller groups.
Gateway timing, real memory peaks and sustained fleet rates need field measurements.

## Previous transport

`MeshTargets.js` already orders eligible centres in 25×25 squares.
The individual routes claim, fetch and upload per tile. A tab can
overlap one build with one upload. The worker already caches source samples.
On arrival, the tiles server calls `Compute.js` and SDK `Cache.js` to reconstruct
the geometry, pack it, compare the submitted raw bytes and gzip the result.
Publication can already group four writers. Preserve the useful optimizations.

A dense block has 625 outputs and at most 29×29 = 841 distinct source positions
including its two-tile halo. Its 15,625 window references can share that source
table. The present caches already absorb some reuse. Measure avoided reads,
decodes and transfers separately. For sparse blocks take the union of the
actual windows. Keep missing placements, aliases and edge transformations
exactly as the v3 reader specifies.

One dense run could consume about 631 MiB of decoded sources at 0.75 MiB each,
plus 189 MB of compressed output. Start producing as soon as the first strip
arrives. Send results throughout the run. A slow connection, closed tab or bad
source must never require replaying the whole square.

## B1 — Lease blocks lazily

- Extend tiles-server discovery, browser claims and work routes. Keep the
  existing level and region filters, local worker and fair admission. Read the
  next indexed square on demand. Avoid a level-wide planning pass or creating
  per-centre leases, timers and decoded windows for all 625 positions.
- Give a tab a block ID, generation, lease expiry, level, grid origin, exact
  ordered centre codes and eligible bitmap. Pin the namespace, profile and
  source generation. Use integer grid arithmetic through level 34. Clip at
  boundaries and skip ready, in-flight and known unresolved centres. Recheck
  ownership and freshness at publication. Source changes invalidate affected
  windows only.
- Prefer one block per active worker. Give arriving tabs other squares, then
  split unstarted strips if only one square remains. The original lease must
  exclude transferred strips. Share the same reservation ledger with local and
  legacy workers. Replace the current eight-tile and two-per-tab checks for
  block work with limits on live buffers, publication queue bytes and disk
  reserve. Keep compact block bookkeeping separate from those budgets.
- Test dense, sparse, clipped, high-level and overlapping regions, late joins,
  local competition, expiry, lease renewal, split races and already-ready gaps.
  Verify first work starts before enumeration of the level finishes.

## B2 — Fetch the source neighbourhood once

- Use the SDK's existing v3 window identities. Return a dictionary of distinct
  source identities and compact ordered slot references per centre. Resolve
  numerical bytes lazily in traversal order. A manifest may be paged. Do not
  make a 625-centre claim wait for source hashing or decoding of the full block.
- Hold compact window descriptors and dependency digests on the owner.
  Release decoded source buffers after transmission or cache eviction.
  Reconstruct full windows only for strict checks, sampling or repair. Reuse
  per-source histograms and shared corner calculations within the worker
  where the SDK permits. Key derived caches by all contributing identities.
- Stream binary source frames into the browser worker. Begin with the existing
  six-column serpentine traversal. Keep a rolling halo and evict after last use.
  Compare with full-width row bands. Prefetch the next band while computing
  the current one. Reuse verified cache entries across bands and adjacent
  blocks keyed by namespace, generation, code and digest. A cache miss after
  eviction requests only the missing entries.
- Aim to send each distinct input once within a dense block when the memory
  budget allows. Track actual repeat fetches. Pass transferable buffers to
  workers and share decoded inputs across windows. Preserve the sequential
  tile preview, coalescing paints only when the renderer falls behind.
- Test source decode counts, eviction, cache identity changes, reflected and
  absent slots, truncated streams and resumption. Compare packed uncompressed
  v3 output against the existing builder on identical inputs, including seams.

## B3 — Batch results and release the browser early

- Start with **16 results, 8 MiB compressed or 2 seconds since the first result**,
  whichever comes first. Flush on block end or pause. Allow a single larger
  legal file in its own bounded request. Benchmark 8, 16, 32 and 64 results
  and shorter flush intervals. At 133 ms per build a 500 ms timer would
  often flush after four results. With full groups of 16, a dense square
  needs 40 result requests instead of 625. Report actual batch fill. Use independent binary frames
  with code, window identity, length, digest and existing v3 gzip bytes.
- Start with two result groups in flight per tab. Let the worker keep building
  while upload, acceptance and publication overlap. Adapt to available byte
  credits. Reduce credits on sustained queue growth, storage pressure or slow
  commits. Never use tab count as the capacity control. Give small or sparse
  blocks fair service.
- Return a compact acceptance bitmap after bounded admission. Show accepted,
  ready, failed and replicated counts separately. Return completion deltas
  with later responses or heartbeats. Finish a block with one summary.
  No per-tile network acknowledgment or wait for peer delivery.
- Accepted means queued in server memory. A crash may lose queued work.
  Release browser buffers on acceptance. On restart or lease expiry, skip
  active publications, recover journal intents, then reissue missing centres
  from inventory. Avoid a second durable copy of every payload. Count success
  only after the validated inventory entry and replication obligation commit.
- Test disconnects before and after acceptance, partial responses, duplicate
  and out-of-order groups, slow disk, lost final reply, client stop and process
  restart. Prove a new group can start before the prior group commits.

## B4 — Remove duplicate computation and group storage work

- Establish one server publication path for single and grouped results.
  Keep the strict path as the reference. Benchmark the reduced-check path
  with existing submissions as soon as it is available so its benefit can
  be separated from transport batching.
- For new operator v3 results from compatible lab workers, check framing,
  bounded expansion, v3 structure, identity, payload integrity, finite values
  and current source dependencies. Avoid rebuilding every geometry. Retain
  the verified original compressed buffer when the reader, recovery and
  replica paths accept it. If deterministic gzip is required, normalize once
  from the decoded bytes or use the same encoder in the worker. Never change
  an existing file's identity on retry. Test this across browser and Node
  encoders before enabling direct storage.
- Compare full reference output for the first result from a new worker build
  and a small asynchronous sample thereafter, initially one per 1,000. Use
  existing repair and strict verification for suspect work. A mismatch marks
  the affected cohort for review and switches that worker to strict validation.
  Log the build, block and centre so bad outputs can be located. Sampling can
  miss valid-looking numerical errors. Keep individual repair available.
- Keep P1–P2 staging and verified file stamps. Prepare files concurrently,
  group intent writes, perform guarded installs and batch inventory, dependency,
  completion and replication records using existing transaction boundaries.
  Start at 16 files per group with a short time cap. Preserve per-file recovery
  and isolate bad entries. Keep the serial repair path. Avoid a full inventory
  rescan or one blocking flush per network response.
- Test changed sources, corrupt frames, decompression limits, disk full,
  concurrent repair, cancellation, partial install and crashes at each durable
  boundary. Verify existing flight reads and replica acceptance. Benchmark
  B3 with strict checks first, then B4 on the same tiles to isolate the gain.

## B5 — Keep operator control and distribution independent

- Keep the current admin levels, Start, Pause, Resume, Stop and live preview.
  Pause stops claims and drains completed groups. Stop returns unstarted work.
  Accepted groups finish on the owner. Closing a tab expires its unfinished
  portions. A returning worker requests only remaining centres.
- On a malformed or missing required source, record the source, affected
  centres, block and diagnostic before stopping the affected client. Flush
  good results and release unaffected unstarted work. Resume skips known
  gaps. Corrections requeue dependent centres, including across block edges.
  Report unresolved gaps separately from completed levels.
- Reuse the existing durable outbox, P3 pacing and R1–R4 receiver. Let .98
  continue if .182 is offline. Do not couple network batches to replication
  batches. Test a disconnected peer, mixed application versions, duplicate
  receipts, partial retry and eventual convergence. Retain transfers already
  queued on upgrade or fallback. Stop new local admission on unsafe disk
  reserve or inventory failure and expose the reason to the operator.

## HTTP contract

Expose under `/mesh-work/blocks/v1` through the existing lab operator policy
and tiles gateway. This versions the transport independently of profile v3.
Keep the legacy routes. Advertise support in production status and negotiate
before claiming. Never fall back by submitting an active block on both paths.

| Method and path | Request and result |
|---|---|
| POST /claim | Worker capabilities and request ID. Return a lease with up to 625 centres, or 204 with retry delay. Repeat the same request ID to resolve a lost reply. |
| POST /sources | Lease, generation, cursor and cache hints. Return framed dictionary entries, window mappings and a continuation cursor. |
| PUT /results | Lease, generation, group sequence and framed results. Return 202 with per-centre accepted, duplicate, retry and rejected states plus free byte credits. |
| POST /progress | Renew or release the lease. Return committed and failed deltas since a cursor, pending count, removed centres, recorded gap and credits. |

Start with 64 KiB control requests, 256 KiB manifest pages, 16 MiB source
pages, 64 results maximum and an 8 MiB result body budget with the single-file
exception above. Enforce independent decoded limits and existing per-file
limits. Coordinate proxy limits and streaming with the server. Use bounded
length-prefixed headers and binary bodies. Do not buffer a whole square in
nginx or encode payloads as base64. Renew leases on activity and heartbeat
while computing. Use the existing lease duration and renew by one third of it.

Key retries by block, generation, sequence and payload digest. Return the
prior receipt for an identical replay. Reject conflicting reuse or stale
leases with 409. Reject malformed envelopes with 400 and oversized bodies
with 413 before admission. Use 429 with retry guidance for temporary pressure.
Report individual invalid entries without losing valid siblings. Reconcile
ambiguous responses by cursor and inventory. Retire transient receipts after
the retry window. Keep durable tile identity authoritative across restarts.

## Delivery and measurement

1. Implement B1–B3 as one usable path behind capability negotiation. Split
   shared codecs and reference tests into the SDK, queue and publication tests
   into tiles-server, and worker, preview and transport tests into UI. Test
   through the actual gateway. Keep the old browser path selectable for an
   immediate comparison. Include the B5 pause, gap and recovery behaviour
   from the first trial.
2. Add B4, then test B5 replication end to end. Ship compatible changes in
   one coordinated application release when practical. Use the ordinary
   operator workflow. No new listener, mesh profile, per-block approvals or
   rebuild of existing meshes is planned. Disable block claims to fall back,
   drain accepted work and let older clients fill the remaining inventory gaps.
3. Compare legacy, block with strict validation, and block with sampled
   validation on identical dense and sparse regions in a disposable store.
   Use cold and warm caches and one, three and six browser workers. Separately
   test one owner plus replica, and producers on disjoint assigned levels.
   In live production compare adjacent similar blocks without deleting work.
4. Report unique committed and replicated meshes/min, compressed MB/min,
   bytes per mesh, requests per mesh, distinct and repeated source reads,
   actual group sizes, peak memory, queue bytes and oldest pending age.
   Split upload body receipt, acceptance, validation, flush and commit.
   Keep counters asynchronous. Exercise an offline backlog separately.
5. First experiment target **100 committed meshes/min per owner** with stable
   memory and no growing online backlog. Then measure 250 and 500/min. These
   are tuning targets, not operator gates. Size the fleet from the sustained
   rate including local workers and measured uptime. At 250/min per owner,
   a 30-day run requires seven independent owners at full uptime, or nine at
   80%. Confirm replica bandwidth and storage before duplicating every level.

If throughput plateaus, use the measured limiting stage. Compare another
worker with a server-local block worker using the same SDK and no HTTP
round-trip. If file flushes and directory operations dominate, prototype
indexed multi-mesh files in isolation before changing storage. If level
ownership limits parallelism, partition a level by disjoint block ranges
with explicit owners and gap reconciliation. Defer those changes until the
first block runs identify the constraint.
