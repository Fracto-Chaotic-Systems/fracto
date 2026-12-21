# M3 lab runbook · level-by-level flight production

**Lab direction:** Follow the [v2 fresh-start plan](mesh-correction-plan.md#lab-priority--start-v2-from-numerical-tiles).
P1 is read-only. P2 requires two signed approvals. The freeze, backup and initialization
commands below describe the existing migration path. Do not run them to
prepare the fresh start. The level-by-level workflow remains the intended
production sequence after verified v2 activation.

## Mesh-only clean start on the installed images

Use this section alone for the reviewed application at root `2c26f224`.
Listener 1.10.2 must be active on Fracto-4 and both agents, with the same
signed bundle, healthy watchdogs, listener-only enrollment and H1 HOLD
intact. The remote checked release must match the signed tools and all
six services must match the installed application. Leave both owners
running paused on v1 until preparation. Keep sharing and automation off.
Do not update any checkout or listener during the operation.

### Read-only check on Fracto-4

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
function Get-MeshProof {
    $result = & $ctl run mesh.clean-check --group flight --wait --json
    if ($LASTEXITCODE) { throw 'Readiness failed' }
    $proof = $result | ConvertFrom-Json
    if (!$proof.ok -or $proof.classification -ne 'mesh-only') { throw 'Check the paired report' }
    $proof
}
$proof = Get-MeshProof
$proof.hosts
```

The underlying mesh.check can show strict root drift or stale historical
surveys. Only mesh.clean-check recognizes this specific pair. Review the
images, indexed centers, gaps, windows, generator and space. If the check
fails, use `& $ctl results <run-id>` for the underlying evidence and stop.

### Review and plan on Fracto-4

Listener 1.10.2 uses the enrolled pair and the operator key already pinned
for managed listener updates. The signed bundle delegates only the five
level-3 steps for the reviewed application. Keep HOLD in place. There is
no second enrollment, consent file transfer or maintenance window.
The general hold remains read-only. Check `meshAuthority.state` for
`approval-required` and both entries in `meshAuthority.hosts` for
`verified`. Investigate any blocked reason before continuing.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts --json
$plan = Join-Path $env:TEMP "mesh-prepare-$([guid]::NewGuid()).json"
& $ctl plan mesh.prepare --group flight --inspect --out $plan --json
if ($LASTEXITCODE) { throw 'Preparation planning failed' }
```

Planning collects two consecutive matching read-only checks within five
minutes. It leaves the stores, owners and profiles untouched. If you
already have two fresh matching checks, use `--inspection <latest-id>`
in place of `--inspect`. Repeat planning if evidence expires or a session
changes. Check the host identities, images, tools, source and window
evidence, generator, capacity and level before confirming.

Every operation requires a separate decision on Fracto-4. Enter the
reviewed plan digest at the prompt. An authorized operator can also supply
`--digest <reviewed-sha256>` with `--confirm`. Never automate acceptance.
Plans expire after one hour and preparation still requires fresh evidence.
After a restart between completed steps, plan again using current sessions
and the original receipts. An in-flight operation cannot switch sessions.

Only if both hosts are online and the plan is correct, approve the stop
and initialization of separate, empty v2 stores. This leaves both owners
stopped. No launch directive is installed by preparation.

```powershell
& $ctl run mesh.prepare --group flight --confirm $plan --wait --json
```

Review both completed receipts before deciding to activate. To request
one subsequent operation, set `$op` to that operation alone and review
the new plan and its predecessor. Never continue after a blocked result.

```powershell
$op = 'mesh.activate'
$plan = Join-Path $env:TEMP "$op-$([guid]::NewGuid()).json"
& $ctl plan $op --group flight --out $plan
```

Only after review, explicitly confirm that one plan.

```powershell
& $ctl run $op --group flight --confirm $plan --wait --json
```

Activation installs the paired directives and starts the same two
containers paused. Verify empty v2 stores and no assignments. Repeat the
plan and confirmation separately for `mesh.assign` (.98 only),
`mesh.begin` (one bounded job) and `mesh.audit`. Compare the audit hash
with the level-3 report under the owner's checkout `tmp` directory.
Verify simulator reads separately. No higher level is authorized.

To block subsequent steps locally, create `CLEAN-STOP` in the installed
FractoLabH1 directory. This does not terminate an in-flight command or
reverse a completed step. Keep the stop file in place to revoke access.
A stop on Fracto-4 blocks the pair. A stop on an agent blocks that host.
Investigate any legacy mesh-only.json or mesh-only.key before proceeding.
Neither is accepted. Keep the journal and any partial stores intact.

On a submitted operation timeout, interruption or mismatch, inspect
`& $ctl results <run-id>`, retain all receipts and keep stopped containers
stopped. The workflow deliberately refuses automatic
recovery and overwrites. Review partial state before any new authorization.
Do not delete stores or remove HOLD.

### Verify a completed startup after a 1.10.0 verification failure

For an interrupted 1.10.0 activation, publish 1.10.2 with automatic
handoff disabled. Use the signed package's local RefreshTasks on Fracto-4
only. Its managed update targets the installed 1.10.0 agents directly.
The coordinator checks both live applications at planning and submission,
the retained signature, the two start receipts, agent identities and pinned
images. Only this listener handoff is eligible during the interruption.
It cannot grant levels, mark activation successful or unlock deployment.

If both hosts successfully started and only the final checks are uncertain,
keep the v2 stores and both applications running, paused and unassigned.
On Fracto-4 with listener 1.10.2 on all three machines, review the original
activation results. Substitute that activation run ID below.

```powershell
$id = Read-Host 'Original activation run ID'
& $ctl results $id --json
$plan = Join-Path $env:TEMP "verify-v2-$([guid]::NewGuid()).json"
& $ctl plan mesh.activate --group flight --reverify $id --out $plan --json
if ($LASTEXITCODE) { throw 'Activation cannot be verified from this run' }
```

Check the new plan's `context.reverify`, matching preparation receipts and
single paired `verify` stage. Use the normal `mesh.activate` confirmation
for that exact plan. This mode never creates, arms or restarts a store.
It preserves the uncertain run and appends the verification result.
Only a successful paired verification permits assignment.

The pinned fresh v2 application omits the legacy replication router.
Verify the live flight identities, peer state, matching namespaces, empty
v2 journals, absence of queued replication work and the paused level-3
target. An HTTP error alone cannot establish any of these properties.
The v1 preparation checks still require explicit sharing status.

## P1 current level-3 readiness

After the coordinator and both agents have upgraded, run from Fracto-4
using the installed [listener CLI](../deploy/lab-host/README.md).

```powershell
& $ctl run mesh.readiness --group flight --wait --json --checkout D:\mediaplex\fracto
```

The CLI requests a new authenticated `mesh.check` for .98 and .182 and
verifies checked revisions against local Git history. Read `ok` and both
the group and host `issues`. Exit 2 means blocked. The underlying journal
retains its strict migration verdict (`strictOk`). Old survey status and
different v1 inventories do not decide P1. Disabled sharing with inactive
backlog is acceptable. Both hosts must be paused, idle and free of active
transfers and leases.

Compare `codes` and `missingRoots` across all 32 possible centers. Matching
nonempty subsets are valid. The probe reads cached numerical files, hashes
every indexed neighbor window and encodes one v2 sample in memory per host.
It writes no meshes and requests no tile downloads. A `cold` code needs
separately authorized warming. Investigate `invalid` inputs before retrying.
Space is in bytes. Only .98 budgets 1,250,000 bytes per indexed mesh.
Both hosts allow 16 MiB per cold input, 2 GiB of temporary space and the
configured free-space floor or 1 GiB, whichever is larger.

Run again immediately before use. Each report expires five minutes after
submission. Require a different run ID, two successful results and the same
`binding` for level, agents, builds, live state and sources. If it changes,
review the new evidence and repeat. Never use a saved journal result as
current evidence. A pass grants no permission to start or switch profiles.

## P2 fresh start

These are future maintenance operations. Do not run them on the frozen lab.
The current listener-only enrollment cannot authorize them. Qualify the
updated tools on both agents and the coordinator under the
[mesh maintenance policy](../deploy/lab-host/README.md#h2-reports-and-supervised-maintenance)
with a signed catalog containing both new operations and the checked scripts.
Require exact agreement between the catalog, checkouts, running builds and
remote main. P1's management-only exception is diagnostic. Never edit an
enrolled policy, repurpose a listener key or remove a hold to bypass a gate.
Keep external writers, clients, service restarts and deployment automation
excluded for the whole outage. The agents must stay online.

1. Repeat P1 as above. Confirm matching bindings and review the gaps.
   Use the newest successful run ID for `$inspection`. Use new absolute
   output paths. The coordinator revalidates the evidence when submitting
   the signed plan. Both agents must recheck the same live inputs before
   shutdown within the five-minute evidence lifetime.

   ```powershell
   & $ctl plan mesh.prepare --group flight --inspection $inspection --out $plan --json
   ```

2. Independently review the plan, hosts, binding, deadlines and digest.
   Use the existing offline mesh signing procedure for that exact plan.
   **The next command stops both application services.** It checks the
   stopped index, cached windows, generator, capacity and vacant destinations
   on both sides before either initializer runs. The existing checked image
   initializes only level 3 beside v1. No legacy copy or restore is involved.

   ```powershell
   & $ctl run mesh.prepare --group flight --approval $approval --wait --json
   ```

3. Require success, distinct new server IDs and two matching paused receipts.
   At this checkpoint both services remain stopped and no launcher directive
   has been written. Plan activation separately. Review both receipts, the
   preparation ID and both identities, then sign this second plan separately.

   ```powershell
   & $ctl plan mesh.activate --group flight --out $activationPlan --json
   ```

4. **Only after explicit approval to switch to v2**, run the following.

   ```powershell
   & $ctl run mesh.activate --group flight --approval $activationApproval --wait --json
   ```

   Each host compares its local store digest and inputs with preparation.
   Both must arm and verify the same roster before either starts. Require
   matching membership, zero grants, a paused level-3 target and empty
   inventories backed by the local v2 journal. Stop here. Assignment and
   generation require separate P3 approval.

For a failed or disconnected operation, use
`& $ctl status $runId --json`. Review each host's `steps` including any
running or uncertain step. Do not infer that an unacknowledged action had
no effect. Keep stopped hosts stopped on partial initialization or arming.
After partial startup keep both unassigned and investigate. Never delete,
overwrite or retry creation of a store. Preserve receipts and investigate
the original run before any recovery.

## Existing migration path

**Hold at the read-only check until the maintenance window is approved.**
The current release defaults to v1. These instructions use Windows PowerShell,
Node 22 and the local Docker Desktop Linux engine on each host. Run commands
from the Fracto checkout root. Stop at any nonzero exit. Do not start a second
tiles process, change the SDK profile, delete an inventory or copy a database
from another member.

The proposed new group consists of **10.0.0.98** as the sole production owner and
**10.0.0.182** as an idle voting member. Keep development (.194) and the public
peer outside this group. The existing v1 membership stays in its original
database. Freeze and isolate its writers and sharing on all participants,
including development, before the outage. Preserve old outbox entries offline.
Point simulator tests at .98 until the [replica check](#verify-level-3-replication)
passes on the updated pair.

## Read-only readiness check

First publish these changes through `npm run push:repos` and update both
installations using their usual coordinated cold boot on **v1**. Skip index
refresh. The running images must contain the new launcher, source probe and
tiles audit route. Pulling scripts alone is insufficient. No dependency install
or image build is performed by the M3 commands.

After updating from the old 3–8 workflow, repeat the check and freeze on
both servers with new survey directories. Earlier reports identify the old
containers and release. Keep the existing v1 discovery pause. No reconciliation
of old generated meshes between hosts is needed. Preserve inactive outbox
entries offline for rollback. Active leases still block the freeze.

On **both** hosts run

```powershell
node scripts/mesh_m3.mjs check
```

The check compares all seven local and running revisions to the checked
remote release, verifies container and localhost routing, the read-only config
bind, lab operator access and the existing trusted peer configuration, then
reads availability for all 32 northern level-3 codes. It does not request
numerical tiles, pause discovery, create a store or change configuration.
Review both lists. The previous development baseline had 20 indexed roots.
Report gaps explicitly. Never manufacture missing centers or override a peer
identity. The tool assumes the existing trusted HTTP lab origins on port 3000
and the default remote-cache storage layout. Do not relax authentication.

## Later only · freeze and prove rollback

After approval, keep the same release throughout. Save private copies of the
host settings and installation registration. Keep the previous image. Close
automation tabs, disable scheduled refreshes, drain jobs, detach flight clients,
and disable mesh sharing in both directions. Confirm no outstanding sync,
transfers, intents or leases. Resolve holds on either host first. Use a new
survey directory and an existing private encrypted backup drive with room for
the archive. Keep the variables in this session. Adjust the drive as needed.

```powershell
$survey = Join-Path (Get-Location).Path "tmp\m3-$env:COMPUTERNAME-$(Get-Date -Format yyyyMMdd-HHmmss)"
$backup = "F:\FractoBackups\m3-$env:COMPUTERNAME"
node scripts/mesh_m3.mjs freeze $survey --pause-v1
```

Run on **both before stopping either**. This reruns qualification, pauses v1
discovery and reads all indexed level-3 numerical tiles through the local
service. This can populate its numerical cache. It calculates neighbor-window
digests and runs the inventory survey. Compare the printed window hashes and
the lists of gaps. If either fails, keep both on v1. A failure after pause
leaves discovery paused. Review the reports, resolve the issue and use a new
directory for a retry. Preserve the pre-freeze settings for rollback.

Stop both installations without removing their registered containers.

```powershell
if (Test-Path .fracto-production.json) {
    node scripts/managed_production.js stop
} else {
    docker compose stop fracto
}
```

On each stopped host run the following **one command at a time**.

```powershell
node scripts/prepare_mesh.mjs rehearse $survey $backup
node scripts/mesh_m3.mjs initialize $survey $backup --create-empty
```

The [metadata rehearsal](mesh-migration-preparation.md) keeps the old mesh
files in place. Its archive contains secrets. Preserve the scratch restore
volume. Initialization verifies the survey, archive digest, restore evidence
and offline source comparison, then runs the installed image without network
access. It creates a separate empty `meshes-v2` beside `meshes`, with only
level 3 indexed, targeted and paused. It cannot reopen an existing
directory. If interrupted, inspect the installation before retrying.

## Activation boundary · separate authorization required

Exchange **only** `$survey\receipt.json` privately. Keep the local receipt in
place and save the other server's file as `$survey\peer.json` on each server.
Do not send the backup, Docker inspection, configuration or tokens.

```powershell
node scripts/mesh_m3.mjs arm $survey "$survey\peer.json" --next-start-v2
```

**This changes the next startup.** Run only while both hosts are stopped.
The tool compares the two identities, source proofs, bounded coverage,
namespace and release, then installs an explicit `config/mesh-m3` directive
and roster under the existing read-only config bind. The launcher limits
level and replication peers to the other lab member. Only tiles
receives v2 arguments. If either side fails, keep both stopped and disarm
any prepared launch directive. Never cold boot an armed host in isolation.

After both are armed, start the same installations on both hosts.

```powershell
if (Test-Path .fracto-production.json) {
    node scripts/managed_production.js start
} else {
    docker compose start fracto
}
```

Wait for both services and their membership exchange, then on **each** run

```powershell
node scripts/mesh_m3.mjs verify
```

Expect two fresh identities, no old grants, matching membership and a paused
whole-level target. If membership is still starting, wait for the next
exchange and verify again. Do not bypass holds.

## Generate only level 3

On **.98 only** assign the level through the membership controller.

```powershell
node scripts/mesh_m3.mjs assign --level-3
```

On **both** hosts wait for the membership exchange and confirm `assigned`
is true and both queues remain paused.

```powershell
node scripts/mesh_m3.mjs verify
```

On **.98 only** submit the job.

```powershell
node scripts/mesh_m3.mjs begin --level-3
```

The owner rechecks sources
and free space, briefly resumes the target queue, submits one whole-level
manual job for the indexed roots still missing and pauses discovery again.
Keep all browser automation closed. The server's local worker finishes that
job independently of discovery. On a timeout or interruption, inspect Mesh
Transforms and explicitly pause discovery if needed. Check existing work
before submitting again. Do not clear failure holds automatically.

Watch **Mesh Transforms → performance** on .98. After the job drains run

```powershell
node scripts/mesh_m3.mjs audit --level-3
```

Keep the local `tmp/m3-audit-*.json` report. A pass means the indexed
level-3 subset on the owner passed numerical reconstruction, inventory,
receipt and seam checks. Record uncovered roots separately. Verify a real
unwelded flight and first-draw stalls before expanding. Admission, assignment and production
each require explicit commands.

## Verify level-3 replication

Use the updated application on **both** hosts with their existing v2 volumes,
launch directives and original roster. The older pinned application lacks the
flight replication routes. A listener update alone cannot enable transfers.
Keep the seed release, namespace and identities unchanged. Do not initialize,
arm, reassign, resume discovery or repeat the production job for backfill.

On startup .98 checks the 32 possible northern roots against its admitted
index and durable validation receipts. It queues the 20 existing ready meshes
in this flight, preserving prior acknowledgements, outstanding leases, retries
and conflicts. Each new local validation adds its delivery in the same SQLite
transaction. The admin worker transfers batches asynchronously using the
existing authenticated peer transport. Only .98 sends and only .182 receives.
The witness checks the owner's committed grant, flight identity, window,
validation receipt, checksum and available space. It keeps zero production
grants. Incoming meshes do not trigger a return transfer. Both discovery
queues can stay paused.

From Fracto-4 run the following read-only check after both services restart.

```powershell
node scripts/verify_mesh_replicas.mjs
```

Expect 20 matching files and 1,631,357 compressed bytes for the original
audited run. The check reads both production summaries and compares every
indexed level-3 gzip byte for byte, decodes v2 metadata and prints a combined
SHA-256. It exits unsuccessfully if incomplete. It does not generate meshes.
The owner's `/api/tiles/mesh-production` response includes
`replication.stats` with pending and active counts, retrying deliveries,
conflicts, stored files, duplicates, bytes, rolling bytes per second (rate),
last sync and failure times, and reconciliation results. Offline or full
destinations retry automatically. Periodic checks repair missing deliveries.
Investigate conflicts before replacing any differing bytes.

The optional `replicaMaxLevel` in each `config/mesh-m3/launch.json` defaults
to 3. Leave it unchanged for this run. For future levels set the same ceiling
on both hosts before production. The ceiling grants no production rights,
admits no new levels and deletes no files. Startup backfill covers level 3 only.

## Advance one level at a time

Use these steps only after the current owner audit passes and the operator
has reviewed the flight and storage results. Keep browsers idle and discovery
paused. No restart, new inventory, new group or new rollback archive is needed
to add a level. The examples advance from 3 to 4. Substitute the next number
for 4 in every command when repeating. Skipping levels is rejected.

1. Run the probe on **.98 first, then .182**. Both services must be running.

   ```powershell
   node scripts/mesh_m3.mjs probe --level-4
   ```

   The owner must have completed the preceding level and passed its audit
   at the current inventory revision. The probe compares sorted shortcodes
   with the peer before warming the numerical cache. It then reads the
   candidate's windows on the local host. Allow time and disk for these
   reads. Compare the count, coverage digest and window digest in both
   results. No probe assigns work or changes the admitted range.

2. Admit **on .182 first**. Wait for success, then run the same command
   **on .98**. Do not run these commands concurrently.

   ```powershell
   node scripts/mesh_m3.mjs admit --level-4
   ```

   The witness checks the owner's matching probe. The owner checks the
   witness's committed admission. Each host writes a matching approval
   under `config/mesh-m3`. The tiles service commits its expanded index
   definition and paused target in one SQLite transaction. Earlier meshes
   and grants remain in place. Startup checks all admitted code sets using
   the original level-3 roster. Keep the original launch arguments.

3. Run `node scripts/mesh_m3.mjs verify` on **both**. Expect level 4,
   unassigned. On **.98 only** run

   ```powershell
   node scripts/mesh_m3.mjs assign --level-4
   ```

   Verify on both again. Expect level 4 assigned to .98 and both queues
   paused. On **.98 only** start one batch.

   ```powershell
   node scripts/mesh_m3.mjs begin --level-4
   ```

   After the batch drains, use `verify` on .98 to compare ready and total
   for this level. Each batch covers up to 4,096 pending tiles. Inspect any
   failures or holds before repeating `begin` for the same level. Monitor
   free space, throughput, source waits and publication time. When complete,
   audit on **.98** and save the report.

   ```powershell
   node scripts/mesh_m3.mjs audit --level-4
   ```

**If checks disagree**, stop at the last accepted level. The December surveys
found 602 versus 590 level-6 tiles. Equal counts at levels 4 and 5 still
require exact checks. Investigate only the next numerical index and sources.
Do not copy old meshes, discard either database, silently intersect indexes
or override a digest. Coordinate any index correction separately and keep
already admitted levels unchanged.

**Interrupted admission** leaves work paused. Probes are in memory. Repeat
them after a restart on hosts still at the previous level. If .182 already
admitted the new level, repeat the probe and admission on .98 only. An
existing approval must match exactly. If both already advanced, continue
with verification. Never advance again to work around a failed check.

## Rollback

Close clients, pause and drain any v2 work and stop both services as above.
On each **armed** host run

```powershell
node scripts/mesh_m3.mjs disarm --next-start-v1
```

This moves the directive aside and preserves the roster for investigation.
It does not change the image, delete v2 data or alter the old v1 database.
Restore prior settings and start both previous installations together.
Compare the v1 namespaces, identity, counts, assignments and file evidence
with the frozen surveys before restoring any prior discovery or sharing.
