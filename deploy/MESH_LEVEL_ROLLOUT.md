# Three-server lab mesh rollout

If assignments are correct but production remains disabled or worker access is
denied, use the [production repair procedure](MESH_PRODUCTION_CONTROL.md). It
verifies the running container and public routing and applies the intended lab
flags without another application build or tile-index refresh. That document also
specifies a central runtime API to remove this host step in a subsequent upgrade.

For routine enrollment after this version is installed, use **This server → Meshes → Lab mesh membership** to invite, request and approve a new machine. The commands below are the earlier three-server bootstrap/upgrade procedure; they are not required each time a machine joins. UI-managed membership is persisted and validated automatically at startup.

These commands establish the generation group consisting of the development
server `.194`, lab `.98`, and lab `.182`. Other database/transfer connections,
including the public deployment, stay in the general address book and are not
members of this lab generation group. Apply on all three installations before
expecting level 11 to activate. Keep generation idle during the upgrade.

Use PowerShell from each installation's existing Fracto checkout, with a clean
working tree on `main` tracking `origin/main`. Do not force-reset local changes.
The initial rollout must occur before a new policy membership has been pinned;
a pre-existing different membership remains held for coordinated maintenance.

The configuration helper backs up `.env`, preserves existing secrets and
unrelated settings, and writes an explicit `FRACTO_MESH_LEVEL_PEERS` selection.
The `--credential-peer` option explicitly reuses the already configured active
shared lab secret only for missing connections in this three-server lab. It
never reads the old environment backup, prints secrets, or changes level policy.
It uses built-in Node modules, so it works without host npm dependencies.

## On `.98`

```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw 'Update failed; stop here.' }
$members = 'http://10.0.0.194:3101,http://10.0.0.98:3000,http://10.0.0.182:3000'
node scripts/configure_mesh_group.js --local http://10.0.0.98:3000 --members $members --credential-peer http://10.0.0.194:3101
if ($LASTEXITCODE -ne 0) { throw 'Mesh configuration failed; stop here.' }
cmd /c scripts\cold_boot.bat prod
```

## On `.182`

```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw 'Update failed; stop here.' }
$members = 'http://10.0.0.194:3101,http://10.0.0.98:3000,http://10.0.0.182:3000'
node scripts/configure_mesh_group.js --local http://10.0.0.182:3000 --members $members --credential-peer http://10.0.0.194:3101
if ($LASTEXITCODE -ne 0) { throw 'Mesh configuration failed; stop here.' }
cmd /c scripts\cold_boot.bat prod
```

If a `git pull` fails, stop before configuring or restarting. Cold boot updates
all service repositories, rebuilds the image, and uses the registered managed
production upgrade when applicable. It also applies the explicit mesh selection
and selected peer connections to the managed replacement container. It retains
existing data mounts, unrelated connections and runtime settings. A conflicting
retained peer secret stops the upgrade rather than silently rotating it.

Answer **N** to the optional tile-index refresh. No index regeneration is needed.
After startup is healthy, Ctrl+C stops log viewing without stopping the server.
Do not use the old `mesh_lab.js pair` or paired level-assignment workflow.

## On the local `.194` development server, last

```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw 'Update failed; stop here.' }
$members = 'http://10.0.0.194:3101,http://10.0.0.98:3000,http://10.0.0.182:3000'
node scripts/configure_mesh_group.js --local http://10.0.0.194:3101 --members $members --credential-peer http://10.0.0.98:3000
if ($LASTEXITCODE -ne 0) { throw 'Mesh configuration failed; stop here.' }
cmd /c scripts\cold_boot.bat dev
```

A container restart alone does not load changed Compose environment values.
The installed cold-boot workflow recreates/upgrades the appropriate container.

## Verify initial ownership before production

Allow the ten-second reconciliation loop to complete after all three servers
are healthy. From `.194`:

```powershell
$s = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3105/mesh-levels/status -Headers @{ Origin = 'http://localhost:3106' } -ContentType application/json -Body '{}'
$s.local | Select-Object levels,effective_levels,hold,pending,membership_revision
$s.members | Select-Object url,protocol,levels,effective_levels,hold,pending,reachable,membership_revision

if ($s.local.hold -or $s.local.pending -or @($s.local.levels).Count -ne 1 -or $s.local.levels[0] -ne 11 -or @($s.local.effective_levels).Count -ne 1 -or $s.local.effective_levels[0] -ne 11) {
    throw 'Level 11 is not exclusively active; keep production held.'
}
if (@($s.members).Count -ne 2) { throw 'Expected exactly two other mesh members.' }
foreach ($peer in $s.members) {
    if (-not $peer.reachable -or $peer.protocol -ne 1 -or $peer.hold -or $peer.pending -or $null -eq $peer.levels -or $peer.levels -contains 11 -or $peer.effective_levels -contains 11 -or $peer.membership_revision -ne $s.local.membership_revision) {
        throw "Unverified or overlapping mesh ownership: $($peer.url)"
    }
}
'Level 11 ownership verified across all three mesh servers.'
```

Expected migration: `.194` retains `[11]`; `.98` retains `[12]`; `.182` changes
legacy unrestricted `null` to `[]` (paused). Its original division is retained
for audit. No server automatically takes level 11 from another owner.
If these conditions do not hold, resolve the reported issue; do not clear policy
databases, remove unavailable members, force activation or restore old paired code.

Once ownership is verified, open `.194`'s Mesh Transforms client mode to resume
its normal work. Check the live producer from a second PowerShell window:

```powershell
$p = Invoke-RestMethod http://127.0.0.1:3104/mesh-production
$p | Select-Object enabled,assigned_levels,assignment_pending
$p.job | Select-Object id,level,created,processed,total
```

`assigned_levels` must be `[11]`, `assignment_pending` false, and a running job
must report level 11. Read it again after commits and confirm `created` or
`processed` increases. An enabled but idle producer is not evidence of completed
work. Recheck the ownership snapshot while production runs.

After ownership has been committed, routine peer downtime does not require this
all-online bootstrap procedure again. Running servers keep their levels, and
restarted servers recover unchanged committed ownership even with peers offline.
New levels still require every member, and detected conflicts or incomplete
membership/assignment transactions remain paused. Peer distribution catches up
through the durable retry queue and later mesh synchronization.
