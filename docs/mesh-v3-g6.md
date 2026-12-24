# G6 coordinated release and paired preparation

The managed listener target is **1.13.1** from 1.13.0. The signed bundle delegates `mesh.v3` to the enrolled operator for .98 and .182 only. Application deployment, selection of v3 and generating meshes are separate decisions. Keep both hosts on paused v2 through level 5 throughout G6.

## Future release

1. Review the [G5 rehearsal](mesh-v3-g5-results.json), include all SDK, server and UI changes, and commit the release set to main in all seven checkouts. Keep `FRACTO_AUTO_DEPLOY` unset or disabled. From Fracto-4 run `npm run push:repos -- mesh-blended-gradients` once. The expected milestone is `milestone/mesh-blended-gradients-vN`, with N allocated by the existing coordinated push.
2. Require a successful check, matching main and milestone targets across the seven repositories and the root `fracto-checked/<digest>` marker. The push verifies remote branches and tags. Deployment revision checks re-read the marker. Verify the signed listener bundle for that digest, predecessor and operation catalog. Check both agents and watchdogs on the same bundle. A listener-only update leaves the running application and launch selection alone.
3. After separate authorization, run `& $ctl v3 deploy` from Fracto-4 using the wrapper below. Poll `& $ctl v3 status` until `deployed-paused`. Both hosts must be idle and verify the signed target against all seven remote main tips and the checked marker. Each host fast-forwards, retains the prior image, builds locally and checks for pending database migrations before stopping its service. The replica .182 must report the updated application, the same namespace and a paused queue before .98 can begin. A hold requires inspection before resuming. No activation or production grants are part of this operation. Preserve each host's v2 launch and roster. Run the normal deployment smoke checks per host, including actual running revisions, health, v2 reads, paused discovery, no active workers and replication ceiling 5. Wait for both hosts to agree before proceeding. An older running release cannot satisfy the preparation gate.

## After compatible deployment

Use the existing coordinator wrapper on Fracto-4. No new host enrollment is required.

```powershell
$ctl = Join-Path $env:LOCALAPPDATA 'FractoLabH1\labctl.ps1'
& $ctl hosts
& $ctl v3 check
& $ctl v3 status
```

Wait for `state=succeeded` and `context.outcome=checked-v3-inputs`. The check writes only workflow bookkeeping. Each agent checks the running application, idle mesh workers, paused discovery, drained transfers and available storage. It verifies the 20, 64 and 206 numerical sources and recomputes their 5×5 windows. The pair must agree on numerical coverage, source hashes and window proofs. Existing mesh files, validation receipts and old production grants are not v3 inputs. Epochs and revisions are pinned per host during a check. Any unknown, conflicting or incomplete data holds the run. Investigate the indicated host and level before resuming. No numerical data is copied.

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

## G7 paused activation through Fracto-4

Listener 1.14.0 accepts the existing prepared application on the same two images. Run the following from the coordinator after both agents report the new listener and the previous outcome is `paused-v3-siblings`.

```powershell
$ctl = Join-Path $env:LOCALAPPDATA 'FractoLabH1\labctl.ps1'
$prepared = & $ctl v3 status | Out-String | ConvertFrom-Json
if ($prepared.context.outcome -ne 'paused-v3-siblings') { throw 'Check preparation' }
$run = $prepared.context.scope.run
& $ctl v3 activate $run
& $ctl v3 status
```

Allow a service interruption. Both agents recheck the sibling receipts and stage identical owner-first rosters. The listener preserves each original v2 selector in its local run record. It stops both applications before starting the same containers on v3, replica first. It verifies the live namespace, stamp, empty inventory, level-3 replication limit, no assignments, paused queues and idle workers. Expect `active-v3-empty-paused` after both final checks. The journal pause control is separate from the production queue pause.

If interrupted, inspect the current stage and issue. Resolve the cause and use `& $ctl v3 resume $run` for a paused operation. Keep any stopped member down until the coordinator reconciles the switch. The G6 withdrawal command applies only before activation. This operation neither grants work nor seeds level 3.

Listener 1.14.1 distinguishes an empty replica waiting for first peer discovery from a pending assignment. During selection only, the replica may report the initial mesh_policy_starting hold with no saved or effective levels, pending operations or membership. The final checks require both holds cleared. For an interrupted 1.14.0 selection at this hold, refresh the coordinator first and resume the same run. It checks the live replica before dispatching the owner, then requires both original selection receipts and both final verifications before updating the agents.
