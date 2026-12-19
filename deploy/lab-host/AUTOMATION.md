# H5 scheduled cutover and Windows restart

**Spare machines only until field acceptance. Leave the frozen M3 hosts alone.**
Use a separate coordinator and test identities. Keep the manual deployment
and console recovery path available. Neither action runs on a push.
The scheduler releases one reviewed H4 cutover when the agents poll during
the signed window. Windows restart needs a separate approval and helper.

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
   with fresh absolute paths. Keep the approval key offline. Generate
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
