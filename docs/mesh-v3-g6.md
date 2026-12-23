# G6 coordinated release and paired preparation

The managed listener target is **1.12.0** from 1.11.0. The signed bundle delegates `mesh.v3` to the enrolled operator for .98 and .182 only. Application deployment, selection of v3 and generating meshes are separate decisions. Keep both hosts on paused v2 through level 5 throughout G6.

## Future release

1. Review the [G5 rehearsal](mesh-v3-g5-results.json), include all SDK, server and UI changes, and commit the release set to main in all seven checkouts. Keep `FRACTO_AUTO_DEPLOY` unset or disabled. From Fracto-4 run `npm run push:repos -- mesh-blended-gradients` once. The expected milestone is `milestone/mesh-blended-gradients-vN`, with N allocated by the existing coordinated push.
2. Require a successful check, matching main and milestone targets across the seven repositories and the root `fracto-checked/<digest>` marker. The push verifies remote branches and tags. Deployment revision checks re-read the marker. Verify the signed listener bundle for that digest, predecessor and operation catalog. Check both agents and watchdogs on the same bundle. A listener-only update leaves the running application and launch selection alone.
3. Only after separate authorization, build locally and deploy the checked application on .182 first, then .98. Preserve each host's v2 launch and roster. Run the normal deployment smoke checks per host, including actual running revisions, health, v2 reads, paused discovery, no active workers and replication ceiling 5. Wait for both hosts to agree before proceeding. An older running release cannot satisfy the preparation gate.

## After compatible deployment

Use the existing coordinator wrapper on Fracto-4. No new host enrollment is required.

```powershell
$ctl = Join-Path $env:LOCALAPPDATA 'FractoLabH1\labctl.ps1'
& $ctl hosts
& $ctl v3 check
& $ctl v3 status
```

Wait for `state=succeeded` and `context.outcome=checked-v2`. The check writes only workflow bookkeeping. On each host the agent verifies launch settings, both policy members, exclusive owner grants, idle jobs and workers, no discovery or pending transfers, inventory and all served v2 files against validation receipts. It compares the 20, 64 and 206 codes and their source hashes with the numerical index and recomputes 5×5 window proofs through level 5. Matching manifests are required. Epochs and revisions are pinned **per host**. Any unknown, conflicting or incomplete data holds the run. Investigate the indicated host and level before resuming. No numerical data is copied.

Only when ready to prepare the inactive stores, run `& $ctl v3 prepare`. It repeats the paired check, initializes each sibling against its pinned inputs, then reopens both for confirmation. Poll `& $ctl v3 status` until `context.outcome=paused-v3-siblings`. Inspect the distinct server IDs and shared namespace in `context.prepared`. Use **context.scope.run** for controls, not the journal entry ID.

| Command | Effect |
| --- | --- |
| `& $ctl v3 pause $run` | Hold dispatch on both hosts. In-flight work can finish. |
| `& $ctl v3 resume $run` | Resume the current stage with the same scope and pinned inputs. |
| `& $ctl v3 stop-after-level $run` | Record the initial level-3 stop. G6 can only prepare the empty level-3 target and always stops before production. |
| `& $ctl v3 rollback $run` | After successful preparation, verify v2 again and withdraw both preparation records. Keep both directories. A retry reuses the bound run. |

The tile volume already contains the retained v2 data. In addition, require 290 × 1,250,000 bytes for outputs (G4 measured about 251 kB per output), 256 MiB for SQLite, 2 GiB for temporary files and the configured free-space floor (default 1 GiB). A conflicting sibling, changed source, changed roster or missing confirmation store requires investigation. Never delete or replace a directory to make a check pass.

## Handoff to G7

Preparation does not write a launch selector. The startup code requires an explicit `fresh-v3` selector bound to the release, run, binding and proof, with a separate `mesh-m3/v3/roster.json` containing the two matching receipts in owner-first order. Initial activation permits only an empty paused store with no grants. A directory on disk cannot enable it. Keep the v2 selector and roster intact pending the separately authorized G7 cutover. Production, advancement, acceptance and restoration after activation belong to G7. Never use `auto start 5` for v3.
