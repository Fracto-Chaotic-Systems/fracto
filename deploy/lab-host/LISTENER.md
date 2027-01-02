# Listener updates

Starting with listener 1.18.6, each checked main push on Fracto-4 publishes a
signed application record containing all seven commits and the checked tag.
Application-only changes reuse the installed listener and skip fleet polling
during publication. Use the existing `v3 deploy` command to deploy the latest
published application. Publishing alone leaves both applications running.

The coordinator keeps signed records in `applications/<release>.json` and
selects `applications/latest.json` when planning a deployment. Each agent
verifies the signature and checks the selected revisions against Git before
building. A later push cannot redirect an existing plan. If main moves before
the build, the source check stops that build. Retry publication with
`npm run push:repos` if the application record is missing or invalid.
Bump the listener only for changes to its signed files or contract.

Listener 1.18.3 compares each idle operator store with its own pre-deployment
inventory, assignments and queue settings. A newly assigned or partially
completed level can remain in place across a restart.

Listener 1.18.2 preserves the two operator queues' pause settings independently.
An idle client scan with a finished count can remain visible after production.
Active jobs, scans, waiting workers and incomplete counts still prevent cutover.

Listener 1.18.1 supports `v3 deploy` after an operator completes the last
admitted level on .98. Keep the production tabs idle during cutover. The
listener pins each running release separately and compares both inventories
against the completed admissions. It builds while the old applications run,
then restarts the paused receiver first. The owner retains its UI queue and
pause setting. Active work, unsettled replication or a changed assignment
stops the cutover before the affected application is stopped.

## Listener terminal

The coordinator and each agent run directly in a visible, persistent
terminal in the enrolled user's desktop session. Minimize the window to
keep it running. Closing it stops the listener. Only the periodic watchdog
uses the hidden script host. No second console opens for a heartbeat.

Each listener shows the request in blue and its reply on the same UTC
line. Green indicates success, orange a warning and red an error. IN and
OUT describe the request direction. Redirected output and terminals with
`NO_COLOR` set use plain text.

The first routine poll appears in full. The second prints one white
`polling in progress` line. Further routine polls from either agent stay
quiet until another operation, a work assignment or a failure appears.
This affects only terminal output. Match the short run ID to its result.

~~~text
22:05:01.901Z IN lab98 10.0.0.98 poll idle ok 4ms
polling in progress
22:05:12.105Z IN lab98 10.0.0.98 poll -> mesh.check #9c21ee31 ok 8ms
22:05:15.815Z IN lab98 10.0.0.98 finish #9c21ee31 accepted 4ms
~~~

Accepted means the coordinator recorded the result. Use the journal for
the full verdict. Console summaries omit payloads and secrets and leave
CLI JSON output unchanged.

## Live UI updates from Fracto-4

Listener 1.18.0 adds three commands for managed lab machines. Upgrade the
coordinator and the selected agent once. The other agent can stay offline.
Use the existing operator account on Fracto-4. No server-side command,
new enrollment, maintenance window or application restart is needed.

Use this for a single compatible, already built Vite asset in `dist/assets`.
Keep its imports and public exports compatible with the currently served
build. The replacement must be a complete JS or CSS file of the same type,
up to 44 KiB, so it fits in the existing 64 KiB request after encoding.
The installed filename must end in a dash and eight Vite hash characters
before the extension. The listener checks JS syntax and the bytes served
over HTTP. It cannot check whether imports resolve or how the page looks.
For a multi-file browser change use the bundle procedure below.

For example, use the current preview filename from the browser's Network
tab and a matching replacement file prepared on Fracto-4.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
$asset = 'MeshTilePreview-DG0jkBp3.js'
$before = & $ctl ui.verify lab98 $asset | ConvertFrom-Json
if (!$before.ok) { throw 'Check the installed asset' }
$after = & $ctl ui.apply lab98 $asset $before.current .\preview-fix.js | ConvertFrom-Json
$after
```

Apply checks the supplied SHA-256 against the file in the running managed
container, saves one undo copy outside the web root, replaces the file
atomically, and checks the public asset on port 3000. It keeps the URL.
Reload the browser at a convenient pause to pick up the change. Already
loaded tabs and mesh workers continue running.

To recheck independently, run `& $ctl ui.verify lab98 $asset $after.current`.
To restore the immediately previous version, run
`& $ctl ui.undo lab98 $asset $after.current`. Both commands verify the HTTP
response. For a missing reply or failed verification, run `ui.verify`
without the hash first. Compare `current` with the intended replacement
and check `backup` before deciding to undo. An expired dispatch reports
`uncertain`. It says nothing about the lifetime of an installed update.

The enrolled operator signs a request for one host session, filename and
payload digest. The agent uses its existing authenticated poll channel.
The update and undo copy last until container replacement. Include source
changes in the next build. Undo covers only the latest listener-managed
update to each asset. Earlier manual changes have no listener backup.

### Apply a complete Vite build

Listener 1.19.0 supports managed and Compose production containers with a
verified running image. From the checkout on Fracto-4 build once with the
same public environment as the servers. Use a fresh output directory.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
$env:VITE_FRACTO_PROD_URL = 'https://fracto.mikehallstudio.com'
$dist = Join-Path (Get-Location).Path ("tmp\ui-" + [guid]::NewGuid())
npm --prefix servers/fracto-ui run build -- --manifest --outDir $dist
if ($LASTEXITCODE) { throw 'UI build failed' }
foreach ($agent in 'lab182','lab98') {
    $before = & $ctl ui.verify $agent index.html | ConvertFrom-Json
    if (!$before.ok) { throw "Unable to verify $agent" }
    if ($before.current -eq (Get-FileHash (Join-Path $dist index.html)).Hash) { continue }
    $after = & $ctl ui.apply $agent index.html $before.current $dist | ConvertFrom-Json
    if (!$after.ok) { throw "Check ui.verify on $agent before retrying" }
    $after
}
```

Select a single agent to update just that host. The CLI checks Vite's
manifest, direct imports, dynamic imports and worker references. It signs
the compressed package digest, size, new entry hash and expected current
entry hash for one agent session. Only that agent can fetch its queued
package over the existing authenticated channel in 1 MiB chunks. The
32 MiB compressed limit, 64 MiB browser payload limit, 4,096 file limit
and 90-second dispatch lifetime bound the operation.

The agent compares unchanged public resources and build configuration,
stages immutable assets, stores a manifest keyed by the entry hash outside
the web root and switches `index.html` by rename. Conflicting bytes at an
existing asset URL stop the update. Old imports remain available until
container replacement. Verify with `& $ctl ui.verify lab98 index.html`.
Undo with `& $ctl ui.undo lab98 index.html $currentHash` using the current
entry hash returned by verify. Verification checks the live entry over
HTTP and the installed bundle files on disk. Refresh clients when convenient.
Use a full application release for changed unversioned public files, server
configuration, proxies or incompatible APIs.

## Windows task repair in 1.6.4

Stopping the Windows Script Host task can leave Node running. Before a
switch or rollback the fixed task helper verifies the task, wrapper and
Node child, including the user SID, session, executable, arguments, parent
and process creation times. It retains the process handles, stops the task,
waits for the wrapper to exit and terminates only the verified child if it
survives. A missing or ambiguous running pair stops the handoff. Restart
requires a matching new pair. Never stop every Node process on the host.

The helper is outside the routine replacement set. Publish the signed
1.6.4 tools with `FRACTO_LISTENER_AUTO_UPDATE=0` for this release. Leave
application deployment off. Verify the external package independently and
use it outside Git under each enrolled account. Keep production HOLD and
the paused M3 state. Do not enroll again. Wait for an idle watchdog and
listener, and suspend dispatch during repair.

For an idle 1.6.3 installation with no unresolved handoff, run
` .\install.ps1 RefreshTasks ` from the verified tools. For the interrupted
1.6.2 to 1.6.3 handoff, first verify the blocked run, signed restoration
to 1.6.2 on Fracto-4, staged agents and healthy original task sessions.
Use the following command only for that run, first on Fracto-4, then on
one agent at a time. Stop on any failure.

~~~powershell
.\install.ps1 RefreshTasks -RecoverRun 3f6a6bed-75c1-47fe-b6cf-07f56868adaf
~~~

The installer verifies the historical ticket, certificate, active and
staged bundles and the signed replacement. It archives the old receipt and
files in the private rollback directory. The old ticket never authorizes
a new switch. The coordinator remains blocked during repair. Agents still
on 1.6.2 may temporarily report incompatible until refreshed.

After all hosts pass, check `& $ctl hosts --json` on Fracto-4. Require
fresh watchdogs and new sessions on the same signed 1.6.4 digest. Use the
[reviewed plan commands](#approve-a-routine-update-from-fracto-4) below
to approve **only a no-op** for the full recovered roster. This special
reconciliation records a new successful run without switching tasks and
retains the blocked journal entry. Verify the read-only hold and observe
two watchdog intervals. Restore the default listener update setting for
future compatible releases.

## Earlier hidden Windows tasks in 1.6.2

Version 1.6.2 installations and conversions used the Windows GUI script host for
the listener and its one-minute watchdog. The launcher starts Node hidden,
waits for it and returns its exit code. The limited interactive account,
logon trigger and recovery settings stay the same. Keep the account signed
in. The installer checks Windows Script Host and JScript before registering
the actions. If policy disables them, stop and retain the existing tasks.
Do not change the machine policy. Explicit foreground diagnostics stay visible.

### Existing listener-only installations on 1.6.1

Task definitions and the fixed watchdog task validator are outside routine
remote updates. This release requires one supervised local refresh per host.
Do not use Convert again or issue new identities. Use the independently
verified signed 1.6.2 tools outside Git, under the enrolled user. Keep HOLD
in place. Wait for an idle fleet, current watchdogs and no pending handoff.
Do not dispatch work during the refresh. Start with Fracto-4, then refresh
one agent at a time. Run from the extracted tools directory on each host.

~~~powershell
.\install.ps1 RefreshTasks
~~~

The installer checks the signed bundle against the installed publisher and
keeps the catalog, trust pins, certificates and journal. It backs up the
replaced files, changes the two existing task actions, restarts the listener
and checks connectivity. On handled startup failure it restores the original
actions and files. After an interruption preserve the printed rollback
directory and inspect both actions and active.json before retrying.

After each host, verify its version and session with labctl hosts on
Fracto-4. Observe two watchdog intervals. Check that the heartbeat advances,
the watchdog returns zero, the listener session stays stable and no window
appears. Future signed releases with identical fixed tools can again use
the routine managed update.

## Live production during listener updates

For the 1.19.0 to 1.19.1 transition, publish with
`$env:FRACTO_LISTENER_AUTO_UPDATE = '0'` and remove that override after
publication. The original watchdog runs outside the versioned listener.
Use the verified signed 1.19.1 tools outside Git and run
`.\install.ps1 RefreshTasks` as the enrolled user on Fracto-4, then on
each agent in turn. Leave browser production running. Wait for other
management operations to finish and the watchdog task to return to Ready.
Check the new session and watchdog heartbeat on each host. The installer
backs up the fixed watchdog along with the launcher and restores both on
handled failure. Subsequent compatible updates use the managed path.

## Listener-only installations from 1.6.0

The production HOLD stays in place. This mode permits inspection and
signed listener maintenance. It provides no authority to change Node,
deploy an application or reboot a host. From 1.10.0 the signed bundle
separately authorizes [five level-3 mesh steps](../../docs/mesh-m3-lab.md#mesh-only-clean-start-on-the-installed-images)
under HOLD, each with explicit Fracto-4 approval. A listener update
leaves Docker, nginx, the catalog and the M3 survey unchanged. From 1.19.1,
the agent and watchdog check application readiness without reading the mesh
queue. Active workers, unfinished scans and pending assignments can continue.
Failed readiness and conflicting maintenance still stop the switch. Application
deployments, runtime changes and reboots retain their own idle checks. Create
`LISTENER-HOLD` in the installation home to block even listener updates.
Do not remove the production HOLD.

The Windows tests use simulated tasks. U5 is the separate live handoff
and recovery qualification. The following commands require an authorized
installation window and a verified signed distribution outside Git.

### Convert the existing read-only fleet once

Use the enrolled Windows account with its running limited task. Close
pairing windows and finish inspections before conversion. On Fracto-4
verify the publisher public key independently and use the signed
`npm run lab:package` output from the coordinated release. Check its
reported `signed` value before copying it to private storage. Run the
commands from that copy. A fresh coordinator can first use the existing
read-only Initialize and Start procedure.

```powershell
$publisher = [Environment]::GetEnvironmentVariable('FRACTO_LISTENER_PUBLISHER','User')
.\install.ps1 Convert -PublisherKey (Join-Path $publisher 'listener.key.pub.json')
```

After PASS, direct **future listener publications only** to the converted
coordinator and produce the public conversion ZIP.

```powershell
$lab = Join-Path $env:LOCALAPPDATA 'FractoLabH1'
$env:FRACTO_LISTENER_INBOX = $lab
[Environment]::SetEnvironmentVariable('FRACTO_LISTENER_INBOX',$lab,'User')
.\install.ps1 PairPackage -OutputFile "$env:USERPROFILE\Downloads\Fracto-Pair-1.7.1.zip"
```

Transfer that ZIP once to each existing agent. Verify the printed SHA-256
over a separate trusted channel before extracting into a new private folder.
Run `.\install.ps1 Convert` from that folder. Keep the Windows account
signed in. Existing agents do not pair again. The registrar, enrollment
certificates, machine settings, checked catalog, journal and survey paths
stay in place. The agent verifies its roster, enrolled authority, endpoint,
release, signed artifact and the coordinator's pin digest over mutual TLS.
Do not distribute the coordinator home or its private keys.

Conversion keeps rollback files under `conversion-*/rollback` in the private
installation. A handled startup or reconnect failure restores the original
files and task. After an interrupted conversion inspect the task, backup,
active pointer and watchdog locally before retrying. Preserve all state.
A partially converted roster cannot accept a fleet update.

### Enroll additional machines

Generate a fresh PairPackage from the matching tools with the intended
`-Members` roster. Follow [device pairing](README.md#read-only-device-pairing-e1e4).
The coordinator packages its verified active bundle, public pins and
original catalog. Enroll installs the limited watchdog automatically.
One code comparison binds the agent identity to the bundle and authority.
An unmanaged coordinator still produces an unmanaged ZIP.

### Approve a routine update from Fracto-4

For routine compatible updates the coordinated publisher can perform this
review automatically. For manual review or recovery, publish with
`FRACTO_LISTENER_AUTO_UPDATE=0`.
Check that the available digest matches the independently verified release.
Wait for fresh watchdog heartbeats and every enabled agent to be online.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
$status = & $ctl hosts --json | ConvertFrom-Json
$status.listener | ConvertTo-Json -Depth 8
$plan = Join-Path $env:TEMP ("listener-" + [guid]::NewGuid() + ".json")
& $ctl plan listener.update --group lab --bundle $status.listener.available.digest --out $plan --json
```

Review the roster, current and target digests, scope, sessions, policy,
expiry and rollback. Skip a no-op except for supervised recovery above.
Once the operator authorizes that exact
plan, use its printed plan digest for the following command.

```powershell
& $ctl run listener.update --group lab --confirm $plan --digest $reviewedPlanDigest --wait --json
```

The local CLI signs with a dedicated listener operator key. The publisher
signature is independently required. The authorization expires within an
hour. The watchdog changes only the active signed tool directory and
restarts the limited task. The coordinator goes first, followed by one
agent at a time. Check `hosts` for the target digest everywhere. If the
connection drops use `status` with the printed run ID. See recovery below.
Any executable bootstrap, watchdog, task, trust or contract change needs
separate review and supervised installation. These tools run as the
installation account. Treat both that account and the publisher as trusted.

## Original H3a deployment-capable installations

This separate mode still requires the independent approval and unfrozen
maintenance window below. Do not use it to convert held machines.

## What is versioned

Bundle 1.19.5 includes the coordinator, outbound agent and CLI. Protocol 1
uses the existing signed catalog 1.2.0. Its operations, workflows, checked
application commits, script hashes, runtime helper and stored schema stay
pinned. The signed bundle names one adjacent predecessor. The same schema
and file roster must work in both directions. For a new compatible release
increase `bundleVersion`, set `predecessors` in `listener.mjs` and update
the adjacent-version tests. A contract, bootstrap or watchdog change needs
separate local qualification. Existing unmanaged installations cannot
receive a remote bootstrap.

Since 1.5.1 the signed manifest records Windows support in `windowsNode`.
The shared `contract.node` remains the Node 22 baseline for rollback to
1.5.0. Complete any adjacent managed upgrade and rollback checks on
Node 22 before adopting Node 24. A 1.5.0 installation cannot qualify a
Node 24 host. Use the 1.7.1 installer for fresh Node 24 installations.

Version 1.7.1 follows 1.7.0 and adds terminal colors and routine poll
summaries. A managed installation on 1.6.4 must update to 1.7.0 first.

Version 1.7.0 follows 1.6.4 and adds the signed P2 preparation and
activation workflows. In 1.7.0 listener-only enrollments retain their
read-only application policy. See the [P2 runbook](../../docs/mesh-m3-lab.md#p2-fresh-start)
for maintenance prerequisites.

Version 1.6.3 follows 1.6.2 and adds optional current level-3 evidence
to standalone inspection. Upgrade the coordinator first so it can validate
both result formats. Wait for both agents before running `mesh.readiness`.

Version 1.6.2 follows 1.6.1 and requires the supervised task refresh above.

## Prepare a release

1. Create two dedicated RSA keys with `node runtime-sign.mjs keygen KEY`
   from the independently verified tools. Use absolute fresh paths on
   separate protected machines. Keep the offline approval key away from
   the coordinator and publisher. Retain verified copies of both public
   JWKs. Use a protected publisher directory outside all checkouts, and
   name the publication key `listener.key`. Keep its immutable version
   files backed up with the key. Do not reset that history between pushes.
2. On the trusted release machine set `FRACTO_LISTENER_PUBLISHER` to
   that directory and `FRACTO_LISTENER_INBOX` to the absolute, existing
   coordinator home. For the first bootstrap use an empty private inbox
   outside the checkout and publisher directory. Switch to the installed
   coordinator home after enrollment. Both settings are optional together.
3. Use `npm run push:repos` for the coordinated release. The publisher
   compares the packaged sources to Git blobs and verifies the seven
   main tips and checked tag before publication. The signed artifact is a
   bounded JSON archive with an exact file list and per-file hashes.
   Application-only pushes reuse the prior artifact. Retry a delivery
   failure with the same command. An unchanged verified set skips the
   test gate. The inbox contains only signed tools and a latest pointer.
4. For initial installation only, run `npm run lab:package` with the same
   environment and require `signed: true`. Distribute the resulting folder
   as a ZIP using the [independent hash check](README.md). Verify before
   running PowerShell. The ZIP includes the checked application catalog,
   which the enrollment authority must review before signing. Never include
   signing keys or a live installation directory in this ZIP.

## Enroll once

Use fresh spare profiles and a separate issuer. Follow the [installation
guide](README.md) with the following additions. Use the existing limited
Windows account and scheduled tasks in its interactive session.

* Make a local JSON file containing `publisher` and `approver`, each the
  corresponding public JWK object. Independently verify both pins. Pass
  `-ListenerKeys C:\Private\listener-keys.json` to **Initialize** on the
  coordinator and the first **Request** on each agent. The installer checks
  the signed archive, retains fixed bootstrap files and selects a verified
  directory under `versions`. Omission keeps the unmanaged pilot mode.
* Complete certificate exchange and **Start** as usual. The second limited
  task runs the watchdog once per minute. Wait for a fresh `watchdog.json`.
  Neither task needs SYSTEM. The installation directory ACL trusts the
  installation account and SYSTEM. Protect that account and the host.
  The watchdog is independent of the network process but uses the same
  Windows Node runtime. Keep H3 Node maintenance separate.
* The default is held. For an explicitly authorized spare-host window,
  provision `listener-window.json` in each installation home. Use the same
  checked application digest as the signed catalog and a numeric UTC
  epoch-millisecond deadline. Never set this on a frozen installation.
  A local `HOLD`, mesh maintenance, active work, paused discovery,
  stale watchdog or unknown readiness prevents a switch.

```json
{"h3":false,"freeze":true,"release":"<checked catalog digest>","until":0}
```

Set h3 true only after supervised H3 acceptance on spares. Keep freeze
true until the approved window. Use the enrollment catalog digest even
after H4 updates the running application. An approval must fit within
every member's window, including any subsequently shortened deadline.

## Supervised rollout

Run the installed wrapper on the coordinator. The host report shows the
available bundle and each installed version and digest. The full enabled
lab roster includes the two required flight members. The coordinator
participates first. An unavailable member blocks rollout.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts
& $ctl plan listener.update --group lab --bundle $digest --out $plan
```

Review every identity, predecessor, session, policy, expiry and target
against the independent release record. A no-op plan requires no submission.
On the offline approver use absolute paths. The approval trust file combines
the two public pins and the approved window fields shown above. Review the
printed plan digest independently before signing.

```powershell
node runtime-sign.mjs listener $key $plan $reviewedDigest $approval $trust
```

Return only the signed approval to the coordinator. The existing HTTPS
connection delivers the verified bundle to agents. No server ZIP transfers
or remote shell are involved in subsequent compatible updates.

```powershell
& $ctl run listener.update --group lab --approval $approval --wait --json
& $ctl status $runId --json
```

## Stop and recovery

Keep the run ID. After a disconnect query status. A duplicate approval
retrieves its existing run. Preflight precedes staging across the roster.
Each switch has a four-minute local acknowledgement deadline. The new
coordinator must receive fresh authenticated agent polls. Each updated
agent must reconnect and pass local readiness before acknowledgement.
A missed acknowledgement permits one local restore to the signed previous
digest. A failed switch stops the group even if rollback succeeds.

Review the run, `listener-local.json`, `active.json`, task state, previous
bundle hashes and live identity before any further maintenance. A known
rollback permits a fresh plan and approval for the remaining hosts. A
blocked or interrupted restore requires supervised local repair with
verified backup media. Preserve keys, registry, policy, SQLite journal,
both versions and all M3 evidence. Keep dispatch held until reconciled.
Never erase journals to clear a lock. The watchdog, enrollment keys and
application policy are outside the automatic replacement set.

Before H4 rehearse a real Windows task handoff, loss of the coordinator,
failed canary, rollback and an unavailable user session on spares. The
automated fixtures simulate scheduled task control.

## Mesh v3 launcher update (1.19.5)

Upgrade from 1.19.3 before deploying the Mesh v3-only application. Skip
1.19.4, which rejected the enrolled catalog before handoff. Version 1.19.5
recognizes the exact retired digest in that signed catalog without
including the retired tool in the set of executable scripts. This
bundle uses the reviewed Mesh v3 launcher digest and file list after the
checkout advances. The bootstrap, watchdog and stored schema are unchanged.

## Operator deployment with replication in progress (1.19.2)

For paired v3 operator stores, pause browser clients and park the active
default job with its job pause command. Between batches an idle discovery
cursor can be rebuilt from the inventory. Leave assignments and queue settings
alone. Wait for local leases and writers to drain. The coordinator pins
job identity and progress, policy and the ready count on each server.
Incoming copies can increase that count between reads. A decrease below
the initial count, a conflict, an active worker or a changed job blocks
cutover. The count cannot detect one missing file offset by an incoming copy.
The durable outbox continues through the replica-first restart. Verify
the running revisions and resume the same parked job after deployment.

### Receiver indexes during deployment (1.19.3)

The coordinator signs each host's initial indexed levels. Both agents still
verify the original local counts, assignment, queue, parked job and minimum
ready total. A first incoming copy can open an additional index if the other
host had that level at planning time. Its local source count can differ from
the sender's. The receiver validates the live inventory against its own
counts, including a first delivery between the two status reads. Losing an
original index or adding an unrelated level still blocks the handoff.

For a legacy 1.19.2 final .98 inventory hold after both applications changed,
run `node scripts/reconcile_v3_deployment.mjs check WORKFLOW-ID` on Fracto-4.
Review both build identities, the release and added levels. Use `reconcile`
in place of `check` to recheck and record local completion. This narrow path
requires a previously jobless baseline and at most one new peer-assigned level
per host. Current jobs may run. The tool verifies signed revisions and both
agent build reports, preserves the failed attempt and signed plan, and writes
an audit event in the same transaction. It sends no deployment commands.
It cannot withdraw a partial deployment or reconcile a changed assignment.
