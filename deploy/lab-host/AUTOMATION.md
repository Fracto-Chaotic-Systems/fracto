# H5 scheduled cutover and Windows restart

**Spare machines only until field acceptance. Leave the frozen M3 hosts alone.**
Use a separate coordinator and test identities. Keep the manual deployment
and console recovery path available. Scheduled cutovers and reboots never run on a push.
The scheduler releases one reviewed H4 cutover when the agents poll during
the signed window. Windows restart needs a separate approval and helper.

## Graduated approvals

Bundle 1.4.0 adds three optional local keys. Existing policies keep their
supervised behavior. Enable these options only on qualified installations.
An operator prompt prevents accidental submission. Anyone controlling the
coordinator account can also use its local keys. Keep the independent
listener, deployment, mesh and full runtime approval keys off the coordinator.

1. On a fresh managed coordinator, initialize with the [H4 policy](DEPLOYMENT.md)
   frozen and automation omitted. From the extracted verified 1.4.0 package
   run `.\install.ps1 ApprovalKeys` once as the coordinator user. Keep the
   private files in the protected coordinator home. The command prints the
   public file paths and fingerprints, refuses replacement and sets no policy.
   If interrupted, preserve any generated keys and use the verified
   `runtime-sign.mjs keygen` command only for missing pairs.
2. Independently verify and copy **only public JWK objects** into the policies
   for the options you use. Never reuse a publisher, dispatcher or approval
   key for another role. Keep the automatic key pinned while a running
   application receipt references it, even when automatic deployment is off.

| Public file | Policy field | Scope |
|---|---|---|
| `routine.key.pub.json` | `deployment.json` → `automation.routine` | Routine preparation and cutover |
| `patch.key.pub.json` | `runtime-trust.json` → `patchApprover` | Standalone Windows Node patch |
| `reboot.key.pub.json` | `deployment.json` → `automation.approver` and `reboot-trust.json` → `approver` | Serial restart |

3. Use the same pins on the coordinator and affected hosts, including the
   administrator-protected helper policies. The reboot pin replaces the
   offline reboot pin only if you choose local confirmation. Retain the
   independent runtime approver for all other runtime changes. New helpers
   use the 1.4.0 installation package. A listener update alone does not replace
   fixed helpers, bootstrap files or the watchdog. Qualify these separately
   on spares before enabling the new modes. Never overwrite a live task.

### Routine deployment after a coordinated push

Complete the H4 rehearsal, H5 roster and windows below. Set
`automation.automatic` to true alongside `automation.routine` in the
coordinator and all host policies. This needs no scheduled or reboot grant.
Keep the [verified recovery record](DEPLOYMENT.md#publish-and-prepare) for
the exact previous and target releases available before pushing. An absent
record stops deployment. Never fabricate recovery evidence. On the
coordinator enable the following for the intended publishing session only.

~~~powershell
$homeDir = Join-Path $env:LOCALAPPDATA 'FractoLabH1'
$env:FRACTO_LISTENER_INBOX = $homeDir
$env:FRACTO_RUNTIME_INBOX = Join-Path $homeDir 'releases'
$env:FRACTO_AUTO_DEPLOY = '1'
try { npm run push:repos } finally { Remove-Item Env:FRACTO_AUTO_DEPLOY }
~~~

Only a freshly checked coordinated main push with successful publication
invokes the installed CLI. No feature branch, individual push, unchanged
retry or incoming network request invokes the local signer. The CLI waits
for inspection, preparation and verification. It prints the run IDs.
The previous application must match across the lab and every remote tip
must match the signed target. A newer event, stale evidence, hold, missing
member or closed window stops advancement. A failed deployment does not
undo publication. Inspect `hosts` and `status` before taking further action.
If inspection or planning stopped before preparation and the release is
still current, use `& $ctl routine $release` after correcting the blocker.
If a preparation completed, use its ID for the supervised H4 path.

Pending SQL leaves the group prepared and locked. Review it independently
before cutover or follow H4 recovery. No automatic reconciliation, Windows
Node change, listener replacement, reboot or mesh operation is authorized.

### Operator confirmation

Use the existing runtime or reboot planning command first. In an interactive
coordinator terminal choose the corresponding command below. Check the full
plan, target, ordered hosts and digest against the planning output. Enter
the reviewed digest when prompted. The CLI signs locally and submits once.

~~~powershell
& $ctl run runtime.update --group lab --confirm $runtimePlan --wait --json
& $ctl run host.reboot --group lab --confirm $rebootPlan --wait --json
~~~

Use absolute plan paths. Redirection and observer mode cannot confirm.
The existing signed ticket interface remains available for the configured
authority. A Windows Node patch may only advance the patch number within
the same major and minor. Compatible newer installations stay unchanged.

## Opt in

Complete [H4](DEPLOYMENT.md), including a supervised rehearsal and a
verified recovery path. Use the same reviewed H5 bundle on every member.
Leave automation absent for manual operation. For H5 add these fields to
the private deployment.json on the coordinator and agents and to the
offline review copy. The example disables both actions.

~~~json
{
  "h4": false,
  "automation": {
    "automatic": false,
    "group": "lab",
    "hosts": ["lab98", "lab182"],
    "start": 0,
    "end": 0,
    "schedule": false,
    "reboot": false
  }
}
~~~

Set h4 true only after acceptance. Use the full ordered roster including
additional enabled IDs in sorted order after the two flight hosts.
Use UTC epoch milliseconds for start and end, for example
`[DateTimeOffset]::Parse("2030-01-15T02:00:00Z").ToUnixTimeMilliseconds()`.
Synchronize clocks. End must fit inside both deployment and listener
deadlines. Select only the required action. The existing freeze, watchdog,
HOLD and local mesh checks still apply. Use the H4 installer option
`-DeploymentPolicy` for new installations. Update protected policies
locally between runs. Start agents with reboot enabled before planning
a restart so they can read the Windows boot timestamp.

## Schedule one prepared cutover

Follow H4 through preparation and review the database changes, backup
and local images. Set schedule true. With the H4 variables, run the plan
on the coordinator, sign offline, then submit on the coordinator.

~~~powershell
& $ctl plan release.update --group lab --release $release --out $cutoverPlan --prepared $prepareRunId --scheduled
node runtime-sign.mjs release $approvalKey $cutoverPlan $reviewedDigest $cutoverTicket $policy
& $ctl run release.update --group lab --approval $cutoverTicket --json
& $ctl status $cutoverRunId --json
~~~

Check the actual signed expiry and leave enough time for all stages.
For a reviewed Node update put --upgrade-node before --scheduled and use
the additional H3 signature as in H4. Record the run ID. The coordinator
persists the queue and keeps the lab locked. It checks the roster,
sessions, approvals and holds at dispatch, then performs H4 validation.
Expired or interrupted work can require H4 manual recovery. An expiry
stops further dispatch and cannot undo a migration already in progress.

## Provision the optional Windows helper

1. Generate two distinct keys using `node runtime-sign.mjs keygen $key`
   with fresh absolute paths for offline mode. Keep that approval key
   offline. For local mode use the reboot key above instead. Generate
   reboot-dispatch.key in the private coordinator home only. Insert the
   two public .pub.json objects as automation.approver and
   automation.dispatch respectively. Keep these separate from release
   and runtime keys. Set reboot true for this window.
2. On each spare, verify the enrolled ID and SHA-256 certificate pin
   against the coordinator registry. In a private administrator directory
   create reboot-trust.json containing the fields of automation at the
   top level plus host, cert, h4, freeze and until from that host's
   identity and policy. Supply only public keys. Review the signed
   package in an administrator-controlled directory. Obtain the limited
   agent account SID with `whoami /user` as that account.
3. In elevated 64-bit Windows PowerShell from the reviewed package run
   the following after the managed agent task is installed.

~~~powershell
.\install-reboot.ps1 -TrustFile $trustFile -AgentSid $agentSid -WhatIf
.\install-reboot.ps1 -TrustFile $trustFile -AgentSid $agentSid
~~~

The fixed FractoReboot SYSTEM task checks one request file each minute.
The limited agent can write that file only. Keep the task, scripts,
trust, challenge and used receipts administrator-controlled under
%ProgramData%\FractoReboot. Renew the protected trust file locally for
each reviewed window. The installer refuses an existing task or directory.
No reboot privilege is added to the agent. Disable the task before
retiring it and preserve receipts for audit.

## Authorize a serial restart

Drain upstream traffic and stop external producers. The coordinator
excludes other lab work and verifies idle mesh workers. It does not
control upstream traffic. Require a successfully applied H4 release,
healthy Docker and all services, and a fresh inspection within ten minutes.
Allow time for interactive Windows sign-in and Docker Desktop startup
after each reboot. The limited agent starts at logon. Arrange console
access in advance. No automatic sign-in is configured.

~~~powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl run host.inspect --group lab --wait --json
& $ctl plan host.reboot --group lab --out $plan
~~~

Review the roster, certificates, sessions, boot IDs, images, revisions,
window and printed digest. Use fresh absolute paths. Sign offline, then
return only the ticket to the coordinator.

~~~powershell
node runtime-sign.mjs reboot $rebootApprovalKey $plan $reviewedDigest $ticket $policy
& $ctl run host.reboot --group lab --approval $ticket --wait --json
& $ctl results $runId --json
~~~

The plan lasts at most an hour. Each host receives at most one short
permit after a durable coordinator intent and helper challenge. The helper
records consumption before requesting restart. A changed boot, new session,
fresh heartbeat, changed service startup, correct image and healthy services
must be observed before continuing. The wait is at most 15 minutes per
host and ends earlier at approval expiry. All hosts are checked again.

## Stop and recover

Use `& $ctl cancel $runId` to block further dispatch. For local emergency
stop place HOLD in the private listener home and in the protected
FractoReboot directory and disable the FractoReboot task. Revoke a
compromised agent in the coordinator registry. A permit already issued
may be in flight and a Windows restart already requested cannot be recalled.

On a spare, rehearse lost connectivity, revoked enrollment and failed
boot. Confirm the next host stays untouched. Inspect status and the
protected .used receipt. Never resubmit a restart after a lost response.
Recover manually at the console, verify Windows, Docker and application
health, and restore trusted enrollment. After the original approval
expires, obtain fresh healthy inspections of the same images on all
members. Run `& $ctl reconcile $runId` to close a blocked reboot as
closed, never succeeded. This does not restart anything. Keep recovery
evidence and investigate unresolved drift before any new approval.
