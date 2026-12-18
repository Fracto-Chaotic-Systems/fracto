# M3 lab runbook · first flight roots

**Hold at the read-only check until the maintenance window is approved.**
The current release defaults to v1. These instructions use Windows PowerShell,
Node 22 and the local Docker Desktop Linux engine on each host. Run commands
from the Fracto checkout root. Stop at any nonzero exit. Do not start a second
tiles process, change the SDK profile, delete an inventory or copy a database
from another member.

The proposed new group consists of **10.0.0.98** as the only level-3 owner and
**10.0.0.182** as an idle voting member. Keep development (.194) and the public
peer outside this group. The existing v1 membership stays in its original
database. Freeze and isolate its writers and sharing on all participants,
including development, before the outage. Preserve old outbox entries offline.
The second lab server will have no meshes until controlled replication is
introduced. Point simulator tests at .98.

## Read-only readiness check

First publish these changes through `npm run push:repos` and update both
installations using their usual coordinated cold boot on **v1**. Skip index
refresh. The running images must contain the new launcher, source probe and
tiles audit route. Pulling scripts alone is insufficient. No dependency install
or image build is performed by the M3 commands.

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
$survey = "tmp\m3-$env:COMPUTERNAME"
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
access. It creates a separate empty `meshes-v2` beside `meshes`, with levels
3–8 indexed and only level 3 targeted and paused. It cannot reopen an existing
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
level peers to the other lab member and disables replication. Only tiles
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
node scripts/mesh_m3.mjs audit
```

Keep the local `tmp/m3-audit-*.json` report. A pass means the indexed
level-3 subset on the owner passed numerical reconstruction, inventory,
receipt and seam checks. Record uncovered roots separately. Verify a real
unwelded flight and first-draw stalls before expanding. This workflow never
assigns level 4, enables replication or retires recovery.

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
