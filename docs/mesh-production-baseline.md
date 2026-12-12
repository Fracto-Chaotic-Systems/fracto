# Mesh production baseline, December 12, 2026

Development Docker volume, shortcode layout, SQLite epoch 918e8343-baf9-434f-aa5c-86894cb36da3, revision 160358. The live /mesh_inventory endpoint confirmed namespace 6dc74a0dea24f3b04e50e984402c821f (remote-default). File and source observations follow the read transaction and may race concurrent publications.

| Inventory status | Cached source present | Source absent locally | Total |
|---|---:|---:|---:|
| Ready | 13,549 | 1,086 | 14,635 |
| Stale | 93,323 | 23,130 | 116,453 |

The 131,088 indexed meshes total 113,622,491,368 compressed bytes. No invalid, pending, missing or unindexed canonical files were found. The scan counted 14,635 pre-portable backups separately. There were 2,570 matching current validation receipts. All indexed checksums and codes matched between snapshots. Only sampled files were rehashed. These counts describe existing meshes, not total coverage of the numerical tile index.

The final sample selected first, middle and last codes per namespace, level and local source availability. All 78 passed checksum and structural checks. All 42 with cached sources matched the numerical rebuild, including 12 legacy meshes eligible for recovery in memory. The other 36 had no local source for numerical checks. A cached source may itself need independent provenance verification.

Keep current files. Reserve stale codes from ordinary generation until classified. Verify authoritative sources, then use full legacy validation before any retagging. Fetch absent sources separately. Never infer numerical equivalence from namespace alone. Obtain a restorable backup before publishing repairs. No repairs or source downloads were performed.

## Reproduction

Run from the project root with Node 22.19 or newer in the tiles environment. Redirect stdout outside the mesh store. The optional arguments are the mesh directory and source generation. For shortcode stores the script expects the source cache in the parent directory.

    node scripts/audit_mesh_inventory.mjs > mesh-inventory.json
    node --test test/mesh_browser.test.js test/sdk_package.test.js
    npm run test:terrain-cache

The JSON includes the full per-code inventory and stored digests. Keep it local. The script opens SQLite read-only and never initializes the store.

## Browser boundary

Load sdk/terrain/BrowserMesh.worker.js as a module worker from a secure context. Send one job at a time with id, tile and metadata. The result contains id, compressed (transferred ArrayBuffer), raw_bytes and source_sha256, or id and error. The caller must provide canonical job metadata. No jobs are claimed or published by this worker.

A headless Chrome worker rebuilt development tile 010 from cached numerical JSON. The complete decompressed v1 payload matched the stored file byte for byte. Automated Node tests exercise Web APIs, a pre-extraction sparse fixture digest, simulator decoding and sync validation. Qualify other browsers before rollout.
