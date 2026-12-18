# Isolated mesh correction pilot, 2026-12-17

**Both local copies passed the [step 7 audit](mesh-correction-plan.md#operation-plan).**
Production remains on v1. Neither copy was retired. This result covers the
32 selected meshes. Collection acceptance, a live restore rehearsal, lab peer
qualification and the production switch remain open.

## Input and isolation

The development tiles service was offline. The extraction container had no
network and mounted the Docker data and index volumes read-only. The v1
inventory had epoch `918e8343-baf9-434f-aa5c-86894cb36da3`, revision 234467,
205,197 meshes and zero pending intents. The revision was unchanged on recheck.
The frozen index was `2026-09-24T15-00-33-778Z`. Each selected gzip matched
its inventory SHA-256. Each cached numerical tile matched the source digest
in its v1 header. No remote sources were fetched.

The pilot used the shortcode layout and `remote-default` generation. It
rebuilt a subset SQLite inventory from copied files and the original marker,
closed it, and restored a separate v1 copy. The marker, inventory summary
and all 32 restored digests matched. The starting inventory had 27 ready
and five stale files. No live jobs, assignments or peer settings were copied.
The owner used local execution with automatic repair timers disabled.
The second store started empty. All HTTP reads used loopback.

- Level 3 included the complete indexed level. Of 32 possible northern roots,
  12 were absent from the index — `000–003`, `110–113` and `130–133`.
- Level 4 used `0130` and `0133` as a diagonal-only pair. A third input,
  `0131`, was reserved for a temporary coverage change.
- Level 12 used the first five cached indexed meshes in shortcode order from
  each v1 namespace. Level 12 was the deepest available pairing of meshes
  and cached numerical sources. None of the 22,892 meshes at levels 13–15
  had matching local source files. No claim is made for deeper terrain.

Levels 4 and 12 used deliberately restricted coverage. Their window hashes
and tones apply to that selection only. Do not publish these files.

## Acceptance evidence

Both stores returned the following counts independently. Pairs include
southern placements and contacts across the real axis. All comparisons
used decoded validity and Float32 height bits without welding.

| Level | Indexed | Files | Records | Receipts | Checkpoints | Edges compared / expected | Corners compared / expected | Missing | Mismatched |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 20 | 20 | 20 | 20 | 20 | 66 / 66 | 56 / 56 | 0 | 0 |
| 4 | 2 | 2 | 2 | 2 | 2 | 0 / 0 | 2 / 2 | 0 | 0 |
| 12 | 10 | 10 | 10 | 10 | 10 | 14 / 14 | 8 / 8 | 0 | 0 |
| Total | 32 | 32 | 32 | 32 | 32 | 80 / 80 | 66 / 66 | 0 | 0 |

C6 corrected 32 originals with zero regenerations, holds or failures. After
a process restart, a second pass with a fresh ID verified all 32 with
unchanged checksums and modification times. A fresh extraction copy produced
the same 32 output hashes. All original backups and five peer repair backups
matched their digest suffixes. No pending intents, outstanding repairs, open
failures, unresolved conflicts, stale records or invalid records remained.

Before correction, the v2 HTTP handler rejected all 32 old files. Afterward
all 64 reads across the two stores returned the expected digest and ETag.
The receiving store accepted 32 validated transfers in groups of four,
recognized a duplicate and reported a conflict for a different gzip offered
at an occupied code. The conflict probe left the file intact.

Adding and removing `0131` blocked stale reads and changed the ETag and
texture key for `0130`. Its two tone values remained unchanged. An initial
test expected a tone change for every neighbour addition. The confirmation
run checked that case separately from removing `0130`, which changed both
tones and rendered pixels on `0133`. A removed centre stayed deferred while
absent. Restoring coverage made its matching original available immediately
and kept the changed neighbour blocked until repair. Both experiments
returned the peer to byte equality with the owner. No stale bytes were
served in these probes.

## Measurements

Windows, Node 22.19.0, one compute worker, cached local sources. The
confirmation run used a new copy and new processes. Filesystem caches
were not flushed. Times include the work of the named operation only.

| Operation | Seconds | Meshes/s |
| --- | ---: | ---: |
| First correction | 12.708 | 2.52 |
| Verification after restart | 3.273 | 9.78 |
| Owner acceptance | 0.263 | 121.66 |
| In-process receipt transfer and durable peer writes | 7.120 | 4.49 |
| Peer verification | 3.560 | 8.99 |
| Peer acceptance | 0.124 | 257.43 |

Raw bytes fell from 117,801,760 to 36,034,872. Compressed bytes fell from
24,895,679 to 1,734,245 (93.0% smaller). This small selection includes
unusually compressible tiles. Peak Node RSS was 229,670,912 bytes. Sampled
peak disk use was 108,170,029 logical bytes in the confirmation directory,
including frozen inputs, restore copy, inventories, both stores and backups.
Sampling at 80 ms counted hard-linked files once and may miss short peaks.
These measurements exclude Chrome and Docker. They do not estimate cold
remote fetches, network replication or full-volume migration time.

## Preview and flight

Headless Chrome 158 used WebGL through ANGLE on an Intel Arc 140V.
The staged preview painted both files. The staged flight renderer drew
`030` and `031` directly with stride 1, two draw calls and 262,144 triangles
at 800 × 450. The camera moved east from real coordinate −0.6 to −0.4,
crossing −0.5. Relief was topside with peak 0.55. No welding, streaming
or gameplay profile switch was involved.

| Imaginary coordinate | Altitude | Frames/pass | Pass | p95 interval (ms) | Max (ms) | Seam (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.75 | 0.09 | 121 | 1 | 8.7 | 9.1 | 8.4 |
| 0.75 | 0.09 | 121 | 2 | 8.5 | 8.8 | 8.4 |
| 0.599609375 | 0.055 | 601 | 1 | 8.5 | 11.9 | 8.3 |
| 0.599609375 | 0.055 | 601 | 2 | 8.6 | 170.6 | 8.2 |
| 0.599609375 | 0.055 | 601 | 3 | 8.6 | 8.9 | 8.3 |
| 0.599609375 | 0.055 | 601 | 4 | 8.6 | 9.5 | 8.3 |

One of 2,646 animation-frame intervals exceeded 16.67 ms. It occurred
at zero-based frame 1, far from the seam at frame 300. It did not recur
on two fresh-browser passes. Its cause is unknown. All surface samples
returned contact, repeated seam heights agreed and WebGL reported no errors.
Intervals measure browser scheduling, not GPU execution time.

Per tile, loopback fetch took 9.7–25.9 ms, flight digest and decode
8.7–10.2 ms, and preview decode and paint 11.0–15.1 ms. For both tiles,
scene assembly took 5.9–8.3 ms and texture initialization with a finish
barrier took 1.8–2.4 ms. The first draw including buffer uploads, shader
setup and synchronous pixel readback took 19.4–24.5 ms. Tiles were loaded
before flight. Measure on-demand tile loading and first-draw stalls on
the lab hosts before scheduling rollout.
