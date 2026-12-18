# Mesh migration preparation • v1 remains active

**Decision: hold cutover.** Prepare a fresh v2 store from numerical tiles. The
generated v1 meshes are replaceable. Preserve source data, the index, configuration,
assignments and a rollback path. Leave the existing store in place while preparing.
No command here switches profiles, deletes a mesh, changes an assignment, pauses
a server or sends data to a peer.

## Run now on both lab servers

Use the [survey script](../scripts/prepare_mesh.mjs) from the coordinated
release with the existing running image. No npm install, image build or restart
is needed. Keep the original qualification result in the checkout's `tmp`
folder. Run in PowerShell on **each** host, adjusting the checkout path as needed.
For an older checkout, copy the released script to `%TEMP%\prepare_mesh.mjs`
and set `$tool` to that path instead.

```powershell
Set-Location E:\mediaplex\fracto
$tool = '.\scripts\prepare_mesh.mjs'
$survey = "tmp\mesh-survey-$env:COMPUTERNAME-$(Get-Date -Format yyyyMMdd-HHmmss)"
node $tool survey $survey
```

Use Node 22, a local Docker Desktop Linux engine and the default lab remote-cache
layout. The tool detects the host IP, checks managed or Compose container identity,
reads loopback readiness, inventory and production settings twice, and runs an
offline-network helper with the live volumes mounted read-only. Allow time for
a full scan of the compiled index. Use a quiet period to reduce I/O contention.
A successful survey can still list holds. If it fails, keep diagnostics and use
a new output name. Never give the helper write access to live volumes.

**Return only the survey folder's `survey.json` and `audit.json` from each host.**
These include internal hostnames, image IDs and mesh data. Transfer privately.
The helper embeds the latest matching qualification evidence when available.
If it warns about missing results, run `node scripts/qualify-mesh.mjs` on that
host and repeat the survey. The check requires both fixture runs, pinned raw
and gzip hashes, byte counts, gzip header, runtime versions and matching image.
Never send configuration, Docker inspect output, credentials or rollback archives.

## Compare in the development checkout

Put the returned pairs in `tmp\mesh-survey-98` and `tmp\mesh-survey-182`.
Use the initial development report below only for planning. Repeat all three
surveys in the same maintenance window before relying on them for migration.

```powershell
node scripts/prepare_mesh.mjs compare tmp/mesh-review tmp/mesh-survey-98 tmp/mesh-survey-182 tmp/mesh-rebuild-194
```

The output directory must be new. Exit 1 indicates an error. Exit 2 indicates
holds in `comparison.json`. The comparison checks report hashes, release metadata,
membership identities, generation names, ordered numerical code fingerprints,
overlapping assignments, old inventory exceptions and outbox state.
`exceptions.ndjson` records unique copies, missing owners and differing digests
by code. Treat legacy differences as evidence for disposition. Do not select
a winner for v2 from old gzip files. An inventory digest is a recorded value.
The live survey enumerates files and samples content, it does not rehash every
file. The index fingerprint compares coverage, not numerical tile bytes.

## Initial observations • 2026-12-18 UTC

The lab API reads were at 02:37 UTC. The development survey was at 02:47 UTC.
These are independent live observations, not a coordinated freeze.

| Host | Assigned | Ready | Stale | Invalid | Compressed GB | Inventory revision |
|---|---:|---:|---:|---:|---:|---:|
| .98 | 12 | 77,689 | 0 | 0 | 65.68 | 77,787 |
| .182 | 13 | 157,683 | 0 | 0 | 131.95 | 157,731 |
| .194 development | 11 | 88,744 | 116,453 | 0 | 180.79 | 234,467 |

* Both production hosts matched all seven checked commits at root `c0086a9`.
  Both operators reported PASS. The two result files still need comparison.
  Development reported an older dirty build snapshot (`6aa6c73`). Its source is
  bind-mounted. Verify the actual deployed release on every member before cutover.
* All three inventories used v1 namespace `6dc74a0dea24f3b04e50e984402c821f`.
  Discovery was unpaused, targets covered levels 2–34 and no job was active.
  The lab disk surveys are outstanding.
* Development SQLite quick check passed, with zero missing files, orphan files or
  pending intents. All 81 samples passed. Of the old mesh codes, 24,796 had no
  local centre source file. This does not measure neighbour coverage or remote
  availability. Prove numerical source access on each proposed owner first.
* Development reported 188,706 pending outbox rows including 32 leased, plus
  five delivered. Sharing settings were enabled for both labs and a public
  destination. Confirm which peers are active. The public service is outside
  this migration. Isolate old sessions and outbox state. Never replay v1 rows
  into v2 or send lab data to the public peer.
* Development generation `2026-09-24T15-00-33-778Z` held 61,918,123 indexed
  tiles. Its ordered code SHA-256 was
  `feed6e65e757ece436162747103c2671c221e6031bd04f5a9ad5560932e00b60`.
  Verify both labs before assuming identical coverage.

## Recommended rebuild scope and storage

Start with the 20 indexed northern flight roots. Missing level-3 codes are
`000–003`, `110–113` and `130–133`. Record these as coverage gaps unless the
index changes. Next, bound the initial generation to levels 3–8. Assign an
owner for lower levels through the existing level controls before generation.
Do not start the default levels 2–34 queue. Expand only after measuring actual
disk use, source fetches, seams and frame stalls. The three reported assignments
cover only levels 11–13.

| Scope on development index | Indexed codes | Candidate storage at 1.25 MB/code |
|---|---:|---:|
| Levels 3–8 combined | 8,943 | 11.18 GB |
| Levels 3–10 combined | 104,675 | 130.84 GB |
| Level 11 alone | 271,644 | 339.56 GB |
| Level 12 alone | 978,189 | 1,222.74 GB |
| Level 13 alone | 2,965,561 | 3,706.95 GB |
| Levels 3–13 on each complete replica | 4,320,069 | 5,400.09 GB |

These are planning allowances, not forecasts or hard limits. They use the
1,124,432-byte raw payload plus headroom rather than extrapolating the highly
compressible pilot. The pilot measured C6 correction, not fresh generation.
Do not estimate the full schedule from it.

`survey.json` shows an assigned-level scenario with zero source growth.
For a bounded scenario supply the intended **local** file count including
incoming replicas, source-cache growth in GiB and other overhead in GiB.
For example, with illustrative 16 GiB source and 4 GiB metadata allowances:

```powershell
node $tool budget $survey 8943 16 4
```

The helper adds 2 GiB temporary workspace and at least the configured free-space
reserve. Estimate real inputs from a cold-source sample before scheduling.
Development reported 397.49 GB free and the example needs 35.87 GB. A metadata
backup including both index generations budgets 16.04 GB versus 218.45 GB
for the full copy. Each needs independent destination space and scratch space.
The free-space readings already exclude the space used by v1. Do not count
future deletions. Check Docker Desktop's physical backing drive, virtual disk
limit, destination drive and free inodes separately. If backup, restore and v2
share physical storage, sum their simultaneous peak requirements.

## Maintenance window only • do not run during the live survey

1. Keep the pre-freeze surveys. Record the original manager targets, pauses,
   participants, direction and per-peer sharing settings. Keep a private copy
   of host configuration (`.env`, configuration bind mounts, Compose overrides,
   managed registration and controller files) and the exact previous image.
   The helper backs up Docker configuration data, not these host files.
2. Coordinate all three hosts. Disable scheduled refresh, index selection and new
   submissions. Stop automation tabs, pause discovery in Mesh Transforms, stop
   new manual jobs and drain leases and active work. A paused job is still a job.
   Resolve pending intents. Disable mesh sharing in both directions for every
   configured destination, stop sync sessions and wait for leases to settle.
   Investigate stranded leases with the inventory owner. Do not edit live SQLite.
   Preserve old pending rows offline for disposition and keep them isolated.
3. Repeat `survey` into a **new** frozen folder on each host. Compare all three.
   Check inventory drift, health, coverage, target persistence, outbox and holds.
   Resolve conflicts before a switch. A stopped backup rehearsal may document
   pending but unleased outbox rows. It cannot authorize migration.
4. During an approved outage stop the matching application using the existing
   managed controller or Compose workflow. Stop every container using those
   three volumes. Keep the stopped container registered. Do not remove it.
   Mount an independent private encrypted backup disk with sufficient space.
   Use a new directory under an existing parent outside the checkout.

```powershell
node $tool rehearse $frozenSurvey 'F:\FractoBackups\v1-rehearsal-001'
```

Set `$frozenSurvey` to the new folder from step 3. The helper refuses a running
installation, wrong image or mounted volume in use. It creates a private tar of
the store marker, SQLite inventory and sidecars, index and configuration volumes.
It compares the tar to the stopped source, restores only to a fresh Docker volume,
compares the restored tree, runs SQLite integrity checks and compares every
inventory row and the coverage fingerprint with the frozen survey. The archive
contains secrets. Keep it private. No automatic cleanup or restart occurs.

**Metadata mode intentionally omits mesh files.** Its restored inventory is
evidence only. Never serve that inventory against empty storage. The preferred
rollback uses the untouched original v1 mesh subtree with matching state and
software. If exact file recovery independent of that subtree is needed, use
`rehearse-full` instead, with space for two full copies. It includes every mesh
and verifies every recorded file digest after extraction. Neither mode copies
the numerical cache outside `meshes`. Protect that cache and upstream sources
separately. Never delete the parent tile volume.

Require `backup.json` and `rehearsal.json`, an independently checked archive
hash and a verified scratch volume before relying on the backup. Retain them
through rollback review. An interrupted run is incomplete. Use new directories
for retries. Reopen v1 using its previous configuration only after coordinated
review. Recheck the pre-window inventories and permissions before resuming.

## Later cutover gates

The [staged M1 and M2 implementation](mesh-fresh-production.md) supports an
isolated empty v2 store and explicit membership and target initialization. Keep writers,
sharing and readers closed until assignment, namespace and source checks pass.
Preserve the original v1 mount unchanged for rollback. Do not copy the v1
inventory, level identity, job queue or outbox into a new store. Validate the
new store arrangement in isolation first. The current script does not provision
or activate it.

Gate expansion on per-code replica hashes, fresh source evidence, the
[step 7 acceptance audit](mesh-correction-plan.md#operation-plan), no stale
responses, and an unwelded flight across a real seam. Partial coverage must be
reported explicitly. Do not retire compatibility code or remove v1 data as
part of preparation.
