# H3 supervised Node repair

**Spare Windows hosts only until field qualification.** Keep the current M3
freeze and installed H1/H2 tools unchanged. Use the 1.5.2 bundle on an
isolated roster. The Fracto-4 coordinator is outside the update group.
No update follows a push automatically. H3 repairs the Windows runtime of
an already deployed signed release. Coupled image and Node changes await H4.

Routine checks and mesh operations accept Windows Node 22.x from 22.16.0
or 24.x from 24.12.0. The agent must agree with the local installation.
Different hosts can use either supported line. An approved
`runtime.update` upgrades older hosts to the signed image version and skips
equal or newer hosts. Exact versions still identify the release gate,
image, approved installer pair and post-install result.

## Publishing and building

Use separate, protected directories outside the seven repositories. Create
three independent RSA keys with the bundled `runtime-sign.mjs` on the machines
holding the respective roles. For each role run
`node runtime-sign.mjs keygen <absolute-key-file>`. The tool refuses to
overwrite a file and writes a public JWK beside the private file with suffix
`.pub.json`. Verify public keys independently before installing them.

* Keep `publisher.key` on the publisher under `FRACTO_RUNTIME_PUBLISHER`.
* Keep the maintenance approver key offline. Do not put it in a coordinator
  or agent home. Keep the H2 mesh signing key separate.
* Keep `dispatch.key` in the protected coordinator home. The coordinator uses
  this key for short-lived, single-phase grants scoped to one agent session.
  It cannot issue a release or approve runtime maintenance.

Set `FRACTO_RUNTIME_PUBLISHER` to the absolute publisher directory and
`FRACTO_RUNTIME_INBOX` to an existing private `releases` directory under
the coordinator home for local notification. Provide `runtime.json` beside
the publisher key. Replace every placeholder. Use the exact approved Node
version that runs the gate, the two corresponding official Node image
digests reviewed for this release and the independently verified official
Windows x64 MSI SHA-256. Example shape only

```json
{
  "node": "22.24.0",
  "build": "node:22.24.0-bookworm@sha256:<64 hex digits>",
  "runtime": "node:22.24.0-bookworm-slim@sha256:<64 hex digits>",
  "agent": "1.2.0",
  "helper": "1.0.0",
  "msi": {
    "arch": "x64",
    "publisher": "OpenJS Foundation",
    "sha256": "<64 hex digits>"
  }
}
```

Use `npm run push:repos` as usual. On coordinated main the publisher checks
origins, Node and pins, runs the normal gate, verifies remote tips and tag,
then signs the checked set and writes `outbox/<release>.json`. The optional
inbox receives the same file. The coordinator displays the matching event
under `hosts`. If delivery fails, repeat the unchanged coordinated command.
It rechecks remotes and retries the same signed event. A different runtime
requires a new reviewed commit and checked set. Without publisher configuration
the legacy push path remains available and produces no H3 authorization.

For a future supervised **local** build, configure `FRACTO_RUNTIME_RELEASES`
on each build host to point to a protected external directory containing
`publisher.json` (public JWK only) and the matching `<release>.json`.
The production build verifies the signed pins, passes both immutable bases
and the Node version into Docker, and records the manifest digest in
`.git/fracto-build.json`. The build cache key includes that digest. Existing
unsigned images cannot qualify for automated repair. Never edit build records
to retrofit evidence.

## One-time provisioning

Use the usual dedicated Windows x64 agent account with the system Node MSI
in `C:\Program Files\nodejs`. Version managers, custom locations, downgrades
as a forward update, and MSI targets outside 22 are blocked. A 24.x host
can participate as a compatible peer. No MSI is dispatched to that host.
Use the updated helper on a 22.x host before processing a mixed patch plan.
Major changes
require separate approval, compatibility and mesh qualification, and a new
reviewed policy and catalog. Keep the deployment user signed in for its
limited interactive agent task. Validate restart under that identity first.

Prepare an administrator-reviewed `runtime-trust.json` for the coordinator,
the offline approver and each host. The common fields are

| Field | Required value |
|---|---|
| `release` | Checked seven-repository digest |
| `freeze` | Boolean. Keep true during M3 or any hold |
| `until` | UTC Unix time in milliseconds for the end of the approved window |
| `publisher`, `approver`, `dispatch` | Three distinct public JWK objects |

Each agent's copy also needs `host` (enrolled ID), `cert` (SHA-256 of its
DER certificate, as recorded at enrollment), and `pairs`. Each pair contains
`before`, `target`, `sha256` for the previous official MSI, `targetHash` for
the new MSI, `recovery` equal to `verified-target-removal` and boolean
`tested`. Set that flag true only after a successful isolated rehearsal of
this exact upgrade, rollback and limited-task restart. Never assume an older
MSI can directly replace a newer one. Protect the approval window and pair
list from the agent account. Refresh the local pin after certificate rotation.

After enrollment and review, install the helper from the verified bundle
in elevated **Windows PowerShell 5.1** on a spare agent. Supply the SID of
the account running the existing agent task. Check it with `whoami /user`
in that account first.

```powershell
.\install-runtime.ps1 -TrustFile $policyPath -AgentSid $agentSid -WhatIf
.\install-runtime.ps1 -TrustFile $policyPath -AgentSid $agentSid
```

The installer creates `C:\ProgramData\FractoRuntime` and the independent
`FractoRuntime` task. The task runs under SYSTEM for machine MSI operations.
Only administrators and SYSTEM can change its code, trust, cache and
journal. The agent can write one preallocated request file. The helper
accepts only signed stage, apply and acknowledgement requests. It uses
fixed official download paths, local service checks and one pinned limited
agent task. It never launches a supplied executable or shell command.
Do not install on a shared machine. Inspect ACLs and task registration as
part of spare-host qualification. To retire it, drain maintenance, disable
and unregister only `FractoRuntime` as administrator and archive its protected
state. Do not disable the helper while a recovery deadline is active.

## Supervised run after the freeze ends

Only an explicitly approved window may set `freeze` false. A local `HOLD`,
H2 maintenance, paused v1 discovery, active mesh work, stale inspection,
unverified image or missing helper blocks the operation. Place the coordinator
trust file next to `labctl.ps1`. Use absolute, fresh output filenames.

```powershell
& $ctl run host.inspect --group lab --wait
& $ctl plan runtime.update --group lab --inspection $inspectionId --event $event --out $plan
```

For a standalone forward patch within one major and minor, the optional
[local confirmation](AUTOMATION.md#operator-confirmation) path accepts the
plan above as `$runtimePlan`. Provision `patchApprover` separately on the
coordinator and in each protected helper policy. For example, 22.24.0 to
22.24.1 qualifies. Moving from 22.19 to 22.24 requires independent approval.
Major versions outside the supported range remain blocked even with a
signature. Coupled Node changes continue to require independent H3 approval.

Use the inspection run ID within ten minutes. Review every host, session,
release, digest, exact version pair, rollback authority and expiry. Only
supported Windows version differences are allowed. Review the event independently on the
offline approver, then run

```powershell
node runtime-sign.mjs approve $key $plan $reviewedDigest $approval $trust
```

Return only the signed approval. On the coordinator run

```powershell
& $ctl run runtime.update --group lab --approval $approval --wait
& $ctl status $runId
```

Matching hosts do no MSI work. Each changing host stages and checks both
MSIs before the first handoff. Each helper cycle runs once per minute.
The coordinator admits one machine at a time and checks a new authenticated
session, the same running image, all seven revisions, Node parity, Docker
and health before issuing the acknowledgement. Only a confirmed result
allows the next host. No Docker service, application, mesh profile or Windows
reboot action is included.

## Recovery and acceptance

Cancel prevents subsequent dispatch. An already issued permit can still run
until expiry. Use a local `HOLD` to stop a pending handoff. The helper records
intent and a ten-minute rollback deadline before stopping the agent. If
reconnection or acknowledgement fails, it can restore the old agent once.
Removal of the new MSI requires known install success, the observed exact
target version, both verified packages and the tested pair. An uncertain
installer, pending restart or failed rollback leaves the lock in place.
Reboot is always a separate decision. The fleet stops even after successful
rollback. If the agent cannot reconnect, the coordinator can report a timeout
only. Review protected `journal.json`, `status.json`, installed file version,
Windows Installer activity and agent task state locally. Preserve the
coordinator database and helper evidence. Do not delete locks or replay a
request to force progress. Blocked runs require supervised local recovery
and requalification before further maintenance.

Field acceptance needs an isolated matching release, one no-op, a real
two-host serial upgrade, an interrupted helper, a disconnected coordinator,
failed health, successful and failed rollback, tampered media and a pending
restart. Confirm no unapproved removal, reboot, duplicate installation or
change on the second host after failure. The automated fixtures substitute
installer and task operations and do not certify those Windows effects.
