# H4 supervised production updates and cold boot

After supervised acceptance see [H5](AUTOMATION.md) for optional
routine post-push deployments, scheduled cutovers and separately authorized
Windows restarts. The instructions below cover the independent approval path.

**Use isolated spare installations only.** H3 and H3a field acceptance is
still outstanding. Leave the two frozen M3 hosts, their installed programs,
survey evidence and mesh profiles alone. Nothing in H4 authorizes unpausing,
rebooting, changing mesh settings or rolling out on push.

## One-time provision

1. Use [managed enrollment](LISTENER.md) with the same reviewed H4-capable
   bundle on the coordinator and all agents. Keep Git deployment-only on
   all seven checkouts and use the existing local Windows Docker context.
   Use Windows Node 22.x from 22.16.0 or 24.x from 24.12.0. The agent
   must match the local system installation. The image Node version must equal the signed release target.
2. Give the coordinator and agents a private JSON policy containing the
   actual public JWK objects in the example below. The publisher key is
   the [runtime release publisher](RUNTIME.md). Generate a separate offline
   deployment approval key with `runtime-sign.mjs keygen`. The optional
   nodeApprover is the H3 approval public key. Keep signing keys off agents.
3. Supply `-DeploymentPolicy C:\Private\deployment.json` alongside
   `-ListenerKeys` for DryRun and the initial Initialize or Request.
   Include `-BackupRoot` on each new agent Request. Use the tested private
   recovery location. The coordinator installer creates a releases inbox.
   Keep both acceptance flags false and freeze true until field validation.
   A missing policy disables deployment. An expired or absent listener
   window, stale watchdog, local HOLD or active mesh maintenance blocks work.
4. Use `coupled` for the flight group. This drains all applications before
   any migration. Choose `independent` only after confirming each service
   can operate separately with its own database. That mode completes one
   canary before stopping the next host. Both modes require the entire
   enabled roster, including lab98 and lab182. Do not enroll spare machines
   into the live coordinator to rehearse a cutover.

```json
{
  "h3": false,
  "h3a": false,
  "freeze": true,
  "until": 0,
  "mode": "coupled",
  "publisher": {},
  "approver": {},
  "nodeApprover": {}
}
```

The installed copy is `deployment.json` under the private tool home.
After successful field acceptance only, record both approvals locally,
enable a bounded maintenance window with a UTC epoch-millisecond deadline
and lift the hold under the lab's change procedure. The separate listener
window stays tied to the original enrollment policy and must explicitly
record H3 acceptance. The coordinator verifies the active bundle and
checks that every agent reports the same digest. If recovery evidence
changes during a run, dispatch stops. Preserve the original record
through preparation and cutover.

## Publish and prepare

Use the standard `npm run push:repos` workflow with the signed runtime
publisher, listener publisher and inbox settings in the linked guides.
Set `FRACTO_RUNTIME_INBOX` to the coordinator's absolute `releases`
directory. After remote verification the coordinator reports the signed
event on `hosts`. The event grants no installation permission. A compatible
listener update can wait. The original signed mesh catalog stays separate
from the application release selected for inspection.

On the coordinator save a reviewed `recovery.json` in the private tool home.
Include the exact old and target seven-repository digests, a verified
backup record digest, ordered host IDs and expiry. The approver must
confirm the backup can actually be restored, including schema, volumes,
configuration and managed controller state. The agent checks local backup
root access. It does not perform a database restore rehearsal.

```json
{
  "verified": false,
  "previous": "<running digest>",
  "release": "<target digest>",
  "backup": "<SHA-256 of verified recovery record>",
  "hosts": ["lab98","lab182"],
  "until": 0
}
```

After reviewing recovery evidence, set verified true with the actual
deadline. Use absolute, fresh output paths. The following commands run on
the coordinator except for signature creation on the offline approval machine.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts
& $ctl run host.inspect --group lab --wait --json
& $ctl plan release.prepare --group lab --release $release --out $preparePlan
```

Use the signed available release digest for $release. Review inspection
results even if the command reports drift. A newer remote main can be
expected. The previous local and running revisions must agree. The plan
requires fresh inspection evidence from every agent within ten minutes.
It pins the sessions, certificates, old images and Node versions.
Check the printed digest and complete proposal independently before signing.

```powershell
node runtime-sign.mjs release $approvalKey $preparePlan $reviewedDigest $prepareTicket $policy
```

Return only the signed ticket. Keep the run ID printed before submission.

```powershell
& $ctl run release.prepare --group lab --approval $prepareTicket --wait --json
```

Preparation checks all seven remotes, marker, ancestry and clean branches
on every member before fast-forwarding. The old containers serve while
each host tags the existing image for retention, preflights configuration,
builds or reuses a pinned local image and reads its migration inventory.
No application tests run on deployment hosts. A prepared group remains
locked until cutover. A different main tip or a changed configuration,
image, migration or approval requires reconciliation.

## Review and cut over

```powershell
& $ctl plan release.update --group lab --release $release --out $cutoverPlan --prepared $prepareRunId
```

Check the prepared image on each host and the pending SQL filenames.
Inspect that SQL at the signed commits. A single migration owner runs
per MySQL server UUID and database name. The initializer rechecks the
approved history and SQL digest while holding its existing database lock.
This path requires a populated database with migration history and
`@@server_uuid`. Unknown baselines, changed SQL, pending backup-refresh
directives and unsupported identity queries require manual review.
Do not approve a database change without a tested data recovery path.

By default compatible Windows runtimes stay installed. To include a
forward Node change, append `--upgrade-node` to the cutover plan. Require
the updated H3 helper with `allowDeployment` explicitly true, H3 trust
for the target release and tested MSI pairs. Keep its dispatch and approval
keys separate. Supply the additional H3 private key as the final argument
on the offline approver only. H3 stages recovery against the old application
and verifies the new application before replacing Windows Node.
The independent H3 operation still requires the running release.

```powershell
node runtime-sign.mjs release $approvalKey $cutoverPlan $reviewedDigest $cutoverTicket $policy
& $ctl run release.update --group lab --approval $cutoverTicket --wait --json
& $ctl status $cutoverRunId --json
& $ctl hosts
& $ctl run host.inspect --group lab --wait --json
```

The equivalent finite Windows entry points below submit the same two
tickets from the coordinator. Use either interface. No interactive pull,
index refresh, log tail or Windows reboot runs in supervised mode.
The existing local `cold_boot.bat prod` and `dev` interfaces stay available
outside managed maintenance.

```powershell
scripts\cold_boot.bat prod --noninteractive release.prepare $prepareTicket
scripts\cold_boot.bat prod --noninteractive release.update $cutoverTicket
```

## Failure and recovery

A failure stops advancement. Read status by run ID and inspect the affected
host's private `deployments` directory. Retain the previous build record,
checkout progress, phase receipts, the Docker tag
`fracto:retained-<preparation UUID>` and any managed journals. A missing
completion receipt after a start record means the effect is uncertain.
Never rerun the phase blindly. A matching duplicate lease returns stored
evidence. Keep mesh work held across a partial rollout.

If a prepared group cannot proceed, the operator can run
`& $ctl cancel $prepareRunId` before cutover starts. This enters the
same blocked recovery state as an expired preparation. It preserves the
record and permits read-only inspection. It never interrupts a running
step or changes a checkout, image or container.

Restore only under explicit operator policy. Confirm database compatibility
before selecting a retained image or invoking managed rollback. An image
rollback cannot reverse SQL changes. H4 never resets branches, automatically
reverses migrations or reboots a host. If a failed run leaves mixed state,
use the tested supervised recovery procedure for all affected components.
After restoring the original image, checkout, runtime and health on the
full group, run a new host inspection. A new signed preparation names the
blocked run it reconciles. Uncertain or unmatched installations stay locked.
Do not delete journals or alter frozen evidence to clear a lock.

Qualify real MySQL locking, shared and independent databases, Windows
task identity, H3 handoff, managed and plain Compose cutover, routing,
disconnects and retained recovery on isolated spares before enabling H4.
