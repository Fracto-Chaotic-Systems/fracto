# ADR-0038: Lab servers trust one another's fingerprints; browsers verify

- **Status:** Accepted
- **Date:** 2026-12-29
- **Decided by:** user
- **Contributors:** user (principle); Claude Opus 5.6 (`claude-opus-5-6`: measurements, design, making)
- **Affects:** tiles server `terrain/` (`Sync.js`, `BlockProduction.js`, `StoredSources.js`), sdk `terrain/Validation.js`, `BrowserMesh.js`, ui `pages/tiles/MeshBlocks.js`
- **Supersedes:** nothing; ends the rule in `Validation.js` that a replica never learns a numerical digest from a mesh
- **Sources:** user, 2026-12-29: "Within the confines of this lab, `.182` and `.98` can and should trust their interactions. Push as much of the verification back to the browser clients"; LOG of the same day, "Mesh throughput"

## Context

Browsers build a mesh in 50 to 90 ms, yet each waited 16 to 26 s for a page of tiles, and the replica spent 4.1 of 4.25 s per batch on validation: it unpacked every mesh and read, often downloaded, source tiles to learn their digests for itself.

## Decision

In grouped lab production of v3 meshes:

- Browsers verify the tile data: they unpack it, check the numbers and compute the digest, also of tiles nobody has read before. The server records those digests.
- Data counts as good when its transfer is complete and its fingerprint matches. The paired servers do not repeat one another's checks.
- The servers' work after that is storing meshes and replicating them.

Kept, because they are the fingerprints: SHA-256 of each mesh, the peer's receipt, the window identity against the coverage and the digests already recorded. A difference is refused.

## Options considered

- **Verify samples in the background on the replica:** proposed; not taken, the user wants the servers free for storage and replication.
- **Leave the first look at a tile to the server:** it would keep one full read, parse and hash per tile there.

## Consequences

- A wrong digest or mesh from a lab browser is recorded, stored and replicated. Later browsers would refuse the tile, and the server then reads it and records a gap.
- Only the lab path is affected. Signed-in accounts, strict mode, repairs, manual jobs and the audit check as before.
- Switches to compare: `FRACTO_MESH_TRUST_PEER`, `FRACTO_MESH_STORED_SOURCES`.
