# Fracto Lab H0 through H5 · Windows pilot

Listener 1.19.1 allows managed listener-only updates while browsers produce
meshes. Upgrading from 1.19.0 requires a [one-time watchdog refresh](LISTENER.md#live-production-during-listener-updates)
on each host. Keep production running and reuse the existing enrollment.

Use `& $ctl events $runId --after 0 --json` to read up to 100 audit
events in order. Resume with the returned `after` number, including after
a coordinator restart. Operators and observers can read this history.
The 90-day view records timestamps, actors and state transitions without
approval packets, leases or command output. Earlier installations have
only the events recorded by their installed version.

[H5 scheduling and Windows restart](AUTOMATION.md) are disabled by default.
Keep the isolated reboot helper off frozen hosts.

For [H4 supervised deployment](DEPLOYMENT.md), review the additional
installation policy and backup requirements before enrollment. Leave H4
disabled until H3 and H3a field acceptance. No changes on frozen hosts.

For a fresh managed installation on spares, follow the
[H3a bootstrap and recovery guide](LISTENER.md) **before** Initialize or
Request. Supply the signed bundle and independent public pins at enrollment.
Bundle 1.7.1 retains catalog 1.2.0. Omit the pins for the unmanaged pilot.
For the interrupted 1.6.2 handoff or a 1.6.3 installation, see
[supervised task repair](LISTENER.md#windows-task-repair-in-164).
For existing managed 1.6.1 installations, use the
[supervised hidden task refresh](LISTENER.md#existing-listener-only-installations-on-161).
For new read-only hosts use [one-command enrollment](#read-only-device-pairing-e1e4).
See [graduated approvals](AUTOMATION.md#graduated-approvals) for optional
post-push deployments and interactive patch and reboot confirmation.

The installation defaults to read-only. Extract the same verified bundle
outside all Git checkouts on Fracto-4 and the lab hosts. Do **not** pull,
cold boot, restart Docker, generate an image, rerun a freeze, change nginx or
switch profiles for this pilot. Keep the original survey directories and the
existing maintenance hold. H3 uses signed catalog and protocol
version 1.2.0. Never mix it with older tools or overwrite an
existing installation. Qualify a separate installation with fresh enrollment
on spare machines first. This guide does not authorize changes to the lab.

## What runs where

| Machine | Role | Checkout used by the worker |
|---|---|---|
| Fracto-4 (10.0.0.194) | Coordinator and local CLI on private HTTPS port 9443 | None |
| lab98 (10.0.0.98) | Outbound agent | E:\mediaplex\fracto |
| lab182 (10.0.0.182) | Outbound agent | D:\mediaplex\fracto |

Use a non-administrator account with working read-only Git access and the
existing local Docker Desktop context. Use Node 22.x from 22.16.0 or
24.x from 24.12.0, Git for Windows and PowerShell 5.1 or 7. The coordinator uses the
OpenSSL 3 executable included in Git for Windows at its standard location.
The worker looks for the default system or per-user Docker Desktop install.
Check for clock drift. No npm install is required.

For a new bundle on a trusted development host, run `npm run lab:package`.
It checks the seven remote main tips and root tag against local HEADs and
writes an allowlisted directory under tmp. Review the local management
sources separately before distributing them. The catalog pins the existing
checked application commits and M3 dependencies. It does not certify the
new management code. Distribute the ZIP and its SHA-256 through separately
trusted channels. Compare `(Get-FileHash .\FractoLabH1.zip).Hash` before
extraction. Use your approved script-signing process if required by policy.

### Windows Node on dedicated agents

The [H3 operator guide](RUNTIME.md) covers signed releases, independent
Windows maintenance and rollback. H3 is opt-in and requires spare-host
validation. Never use the manual bootstrap concurrently with an H3 job.

The coordinator and agents can independently use Windows Node 22.x from
22.16.0 or 24.x from 24.12.0. Keep the installed 24.12.0 and 24.18.0
runtimes on the lab servers. The agent must use its local system Node.
The Docker image and signed MSI target remain pinned to the Node 22 stack.
Qualify other major versions separately before changing this policy.

Run from the extracted tools folder in normal 64-bit Windows PowerShell
before enrollment and after changing the deployed image.

```powershell
.\sync-node.ps1
.\sync-node.ps1 -Install
```

The first command checks compatibility only. Use the second to install
missing Node or explicitly upgrade an older 22.x to the image target.
It skips supported Node 24 and newer 22.x installations, even with
`-Install`. Other majors require separate review. No MSI runs for them. On new hosts
pass `-Checkout` with the absolute Fracto checkout. The helper checks the
build record, running container and image tag, reads NODE_VERSION from the
image and verifies the official x64 MSI checksum and publisher before
invoking Windows Installer with restart disabled. Approve the Windows prompt
if required. If installation fails, check the selected executable with
`Get-Command node.exe -All` and review the MSI log before retrying.
Reopen PowerShell and check again. Stop an existing agent before replacing
Node and start it afterward. Keep the node.exe path stable for the scheduled
task. No automatic uninstall, Docker restart or runtime installation occurs
during host inspection. Run the
check locally to see both versions.

## 1. Coordinator, once

Open PowerShell in the extracted bundle. Use dedicated storage for the CA.
The example assumes a private removable drive E: with an existing parent.
Use a new issuer directory, outside all Git checkouts and the install root.
The CA key is protected by the account ACL. Keep its drive encrypted,
backed up and disconnected except during issuance.

```powershell
.\install.ps1 DryRun
.\install.ps1 Initialize -Address 10.0.0.194 -Issuer E:\FractoLabIssuer
```

Save the printed **authority** fingerprint through a trusted channel. The
default installation is `%LOCALAPPDATA%\FractoLabH1`. Initialization does
not open a port. Before starting, review the scoped firewall rule in an
elevated PowerShell session on the coordinator only. Check for broader
existing Node rules and confirm the selected interface has a Private or
Domain profile. Do not enable public access or forwarding.

```powershell
.\firewall.ps1 -Address 10.0.0.194 -WhatIf
.\firewall.ps1 -Address 10.0.0.194
```

Return to the original non-elevated user session.

```powershell
.\install.ps1 Start
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts
```

Both flight hosts should appear offline until enrolled. If Task Scheduler
registration is unavailable, use `.\install.ps1 Start -Foreground` in a
dedicated terminal and leave it running. No unattended service is required
for initial validation.

## Read-only device pairing (E1–E4)

For already enrolled read-only machines use the [one-time conversion](LISTENER.md#convert-the-existing-read-only-fleet-once).
After conversion, PairPackage includes the signed listener and public
update pins. Enroll automatically registers the limited watchdog. Routine
updates need one approval on Fracto-4. HOLD stays in place.

Use this path for **new read-only agents** on a held coordinator. Existing
1.5.0 coordinators can retain catalog 1.2.0. Upgrade the coordinator tools
to 1.6.0 before enrolling Node 24 agents so inspections recognize them.
Regenerate the pairing ZIP with the same version and verify its new hash.
Preserve the enrollment CA, checked application, deployment policies and
mesh freeze. On a brand-new
read-only coordinator only, add `-ReadOnly` to Initialize to create HOLD.
Use the file exchange in sections 2–4 for recovery, managed installations
or explicit certificate replacement. Automatic rotation is outside E1–E4.

### Prepare once on the coordinator

From the verified 1.7.1 distribution in a normal PowerShell terminal, create
one public enrollment package for the roster. Use an unused ZIP name.

```powershell
$zip = "$env:USERPROFILE\Downloads\Fracto-Pair-1.7.1.zip"
.\install.ps1 PairPackage -OutputFile $zip
```

The default roster contains lab98 and lab182. To add future agents supply
the intended roster, for example `-Members @{lab203='10.0.0.203'}` for a
new machine. The names lab98 and lab182 and their addresses are reserved.
The ZIP carries public coordinator and server certificate information,
the release identifier, the roster and the installation tools. It contains
no issuer, server or agent private key. Protect the ZIP as lab configuration.
Verify its printed SHA-256 independently on every receiving host before
extraction. A checksum distributed only alongside the ZIP cannot authenticate
the trust information. Regenerate after changes to server certificate,
authority, address, roster, catalog or bundle. The signed tools archive and
the site-specific pairing information have different trust sources.

On the coordinator only, review the inbound rules from an elevated
PowerShell session. The existing management rule covers TCP 9443. Enable
TCP 9444 only on the private management address for the permitted peers.

```powershell
.\firewall.ps1 -Address 10.0.0.194 -Pairing -WhatIf
.\firewall.ps1 -Address 10.0.0.194 -Pairing
```

The rule persists without a listening process. Use `-Pairing -Remove` to
retire it. For a different roster, scope both rules to the approved addresses
using `-Peers` on creation. Review and update existing rules locally before
adding an address. Keep 9443 available to already enrolled hosts. Do not
open an agent port or expose either service through nginx.

### Pair

Extract the verified ZIP outside Git on both the coordinator and the new
machines. In the extracted directory on the coordinator run this under
the original coordinator account. Supply the existing private issuer path.

```powershell
.\install.ps1 Pair -Issuer "$env:LOCALAPPDATA\FractoLabIssuer-RO140"
```

On each new machine run **one command** in the extracted directory as
the user who operates the local Docker context.

```powershell
.\install.ps1 Enroll
```

Discovery requires a unique roster match and one fixed drive with a
`\mediaplex\fracto\.git` directory. Specify `-Address` or `-Checkout`
for ambiguous or nonstandard installations. Optionally pass the verified
`-Survey` directory name for later read-only freeze evidence. Without it, standalone `mesh.check` can discover a unique
current freeze locally. The choice is never saved. The installer checks Node and the existing local
image without installing a runtime, pulling, rebuilding or restarting it.

Compare the **eight digits**, hostname, assigned ID and address with the
intended machine. Confirm with **Y** on the coordinator only when they
match. Press Enter or N for any unexpected request. Hostname and runtime
are self-reported. The code is bound to the TLS session and the signed
invitation. Never use a code sent by an unknown requester. No code entry
or request and grant file transfers are needed.

The first authenticated heartbeat confirms enrollment. It does not certify
application readiness. The window closes when all eligible members check in
or after five minutes. Allow up to 30 additional seconds for a final
heartbeat. Inspect the local audit log and use the following commands
to check status and deployment drift.

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts --observer --json
& $ctl run host.inspect --group lab --wait --json
```

### Failure and recovery

* The temporary TLS process has a separate restricted Node permission set
  and accepts at most five connections per approved address per window.
  The operator process alone checks and signs the grant. Both run under
  the coordinator account. Protect that account and keep the issuer private.
  No server is authorized to manage another server.
* The coordinator records decisions and heartbeat outcomes in
  `%LOCALAPPDATA%\FractoLabH1\pairing-audit.jsonl` without codes or keys.
  After refusal or timeout before issuance, retry Enroll with the same
  package in a new window. An existing identity, even revoked, blocks
  automatic replacement. Never delete the registry to force a retry.
* If approval succeeded but startup failed, inspect the agent credentials,
  task and coordinator registry. With valid credentials and no registered
  task use `.\install.ps1 Start`. If a grant was lost, revoke it locally
  before following the supervised recovery procedure. An interrupted
  exchange never justifies automatic certificate replacement.
* The agent retains HOLD. Enrollment never grants deployment, runtime,
  reboot or mesh maintenance authority. A read-only catalog may differ from
  the application running during a freeze. Record drift without repairing it.

## 2. Request enrollment on each lab machine (manual fallback)

Run from the extracted folder, using the account that owns the working
Docker context. The installer detects the two lab IPs, IDs and drives.
Supply the existing survey **directory name** under the checkout's tmp.
The names below are the successful December freezes. If you made a more
recent freeze, substitute its exact name. Omitting the survey enables local discovery for
standalone inspection only. Workflows still need an explicit selection. Optional
`-BackupRoot` records an existing private directory and checks access
without writing. Use a new output filename for each request.

**Only on .98**

```powershell
.\install.ps1 DryRun
.\install.ps1 Request -Survey m3-FRACTO-SERVER-1-20261218-182140 -OutputFile "$env:TEMP\lab98.request.json"
```

**Only on .182**

```powershell
.\install.ps1 DryRun
.\install.ps1 Request -Survey m3-FRACTO-DEV-48-20261218-181619 -OutputFile "$env:TEMP\lab182.request.json"
```

Each machine generates a private key locally and a signed one-use enrollment
request valid for 30 minutes. Privately transfer **only** the request JSON
files to the coordinator's temp folder. Verify the printed request fingerprints
independently of the transfer. Never send key files, the issuer directory,
Docker inspection, surveys or backups. Avoid putting credentials in chat.

## 3. Approve on Fracto-4

Replace the two fingerprint placeholders with the exact 64-character
fingerprints displayed by the respective hosts. Confirm machine identity
before approval. Use the original issuer location.

```powershell
.\install.ps1 Approve -Issuer E:\FractoLabIssuer -InputFile "$env:TEMP\lab98.request.json" -Fingerprint '<lab98 fingerprint>' -OutputFile "$env:TEMP\lab98.grant.json"
.\install.ps1 Approve -Issuer E:\FractoLabIssuer -InputFile "$env:TEMP\lab182.request.json" -Fingerprint '<lab182 fingerprint>' -OutputFile "$env:TEMP\lab182.grant.json"
```

Return only the corresponding grant JSON to each agent's temp folder.
Disconnect the issuer drive. No private key needs to cross the network.

## 4. Accept and validate on each lab machine

Set the correct ID and paste the authority fingerprint from step 1.
The request must still be valid. A fresh request uses a new key.

```powershell
$id = 'lab98'  # use lab182 on .182
.\install.ps1 Accept -InputFile "$env:TEMP\$id.grant.json" -Fingerprint '<authority fingerprint>'
.\install.ps1 Doctor
.\install.ps1 Start
```

Stop on an error. Doctor authenticates to the controller, then checks the
deployment account, seven independent deployment-only Git repositories,
expected GitHub HTTPS origins, checked marker, installed image, Docker
context, Linux engine, local HTTP readiness, running revisions and optional
backup root access. It writes only a structured doctor report to the agent
home. It cannot demonstrate that a restore works. Git credential prompts
are disabled. A deployment policy mismatch requires local review. Do not
run a repair script as part of this install.

## 5. Daily use from Fracto-4

```powershell
$ctl = "$env:LOCALAPPDATA\FractoLabH1\labctl.ps1"
& $ctl hosts
& $ctl plan mesh.check --group flight
& $ctl run host.inspect --group lab --wait --json
& $ctl run mesh.check --group flight --wait --json
& $ctl run mesh.report --group flight --wait --json
```

The CLI is usable by an authorized local coding assistant. There is no
public webhook or background chat delivery. The CLI prints a run ID on
stderr and JSON on stdout. Without `--wait`, save the ID for later.
For retries use a client-generated GUID with `--id` and the same operation
and group. Reusing the ID returns the recorded run during retention.

```powershell
& $ctl status '<run-id>'
& $ctl results '<run-id>' --host lab182
& $ctl cancel '<run-id>'
& $ctl hosts --observer
```

Exit 0 means a successful check or accepted asynchronous submission.
Exit 2 indicates a nonpassing report, including incomplete status. Exit 1
means the request or local setup failed. Cancellation removes queued work.
An already running read finishes under its deadline. After a lost connection
retrieve status before repeating. An expired running lease is uncertain
and is never automatically reassigned.

* `host.inspect` can diagnose stale hosts. A drift row shows the repository,
  actual and expected commits and whether the difference is local, remote
  or running. The lab group always includes both flight hosts plus all other
  enrolled agents, including revoked machines shown as blocked.
* From 1.5.3, add `--checkout D:\mediaplex\fracto` **last** on Fracto-4 to
  compare management-only releases using trusted local Git history. Use
  `& $ctl run host.inspect --group lab --wait --json --checkout D:\mediaplex\fracto`
  or `& $ctl run mesh.check --group flight --wait --json --checkout D:\mediaplex\fracto`.
  For either inspection use `& $ctl results $runId --observer --json --checkout D:\mediaplex\fracto`.
  This local option requires a complete report and never sends a checkout
  path to an agent. `classification` is `exact`, `management-only` or
  `unverified`. Only verified root drift moves to `warnings`. The original
  `strictState` and `strictOk`, journal, mesh and maintenance gates stay
  unchanged. A successful comparison does not authorize operations.
* Upgrade the coordinator before agents for the optional `imageFailure`
  stage code. A managed registry may be up to 4 MiB. A failure reading it
  blocks verification without falling back to Compose. Check the reported
  stage before considering any rebuild. No raw registry or Docker output
  is returned.
* With 1.7.1 on all three machines, use the local CLI on Fracto-4 for P1.
  `& $ctl run mesh.readiness --group flight --wait --json --checkout D:\mediaplex\fracto`
  starts a fresh paired inspection. It accepts no replay ID. The CLI
  evaluates current cached windows, writer isolation and level-3 space
  separately from historical surveys. See the M3 runbook in the checkout.
  Missing agent evidence blocks readiness. No workflow consumes this verdict.
* `mesh.check` is restricted to both original flight hosts. It checks the
  approved M3 import graph. Exact revisions use the local M3 check.
  With root drift, both 1.6.0 agents can collect diagnostics after verifying
  checked tags, installed images, service revisions and script pins. The
  only alternate script hash covers the reviewed publisher cleanup.
  This path checks the installation, container routing, v1 status and
  level-3 availability directly. The journal remains blocked on drift.
  Only the local CLI can verify the history and qualify the report.
  From 1.6.1, standalone inspection uses the configured survey if supplied.
  Otherwise it looks for a single matching freeze under the local checkout's
  `tmp/m3-*` directories. Both paths read local sharing status. Neither
  requests numerical tiles, writes a selection nor calls freeze.
  A matching index is distinct from matching frozen data. Require
  `ok: true` **and** `evidence.matchingFrozenWindows: true` to confirm both
  stored window digests with their current installation and paused startup.
  The prior baseline was 20 indexed roots and 12 gaps. A changed startup,
  image, inventory, checksum or active work blocks acceptance. Local evidence
  is trusted as operator-owned data, not a new computation of numerical
  windows or proof of an independently signed survey.
* Inspect `hosts[].result.mesh.survey` for the local outcome. `configured`
  and `discovered` indicate verified evidence. `absent` permits a readiness
  report without proof. `stale`, `ambiguous`, `invalid`, `changed` and `limit`
  block acceptance. A configured path never falls back to discovery.
  Interrupted directories without `sources.json` are skipped in discovery.
  Two matching snapshots require explicit selection even if hashes agree.
  Scan limits are 8,192 entries, 64 candidate directories, 16 MiB of
  survey metadata per scan, 4 MiB per metadata file and 256 MiB per audit.
  Only direct directories with 1–128 letters, digits, underscores or hyphens
  after `m3-` are eligible. No filenames or raw evidence leave the host.
  Automatic selection never supplies a workflow prerequisite.
* For the original H1 checks a five-minute run deadline, 150-second child limit and bounded output
  protect the host. The agent sends typed summaries only. Shell input,
  arbitrary task names, free-form arguments, environment overrides, uploads
  and operator-selected files are unsupported. Jobs and results expire from
  the live journal after seven days and audit events after 90 days, pruned
  on new submissions. SQLite files may retain free pages.
* In `hosts`, `release` pins the enrolled mesh catalog and
  `applicationRelease` identifies the verified application. Compare
  `lastCheck.runningRelease` on each host with the latter. A null value
  means complete clean running revisions were unavailable. Check the
  inspection timestamp before using the result. An offline agent,
  `inspection-required` or `waiting-for-engine` requires a new healthy
  inspection before proceeding. On an interactive installation first
  confirm the dedicated account is signed in and Docker is running.

## H2 reports and supervised maintenance

Use `mesh.report` with the original survey name configured on each agent.
The report reads the installed image and local evidence, recomputes the
audit checksum and checks the live pause, qualification, inventory and
release. It returns counts, covered and missing roots, digests and per-step
status. Different v1 inventory totals are expected. No source tiles are
warmed. A successful report can anchor a later rehearsal without a new
freeze. The five-minute report requires both enrolled members online.

For fresh level-3 stores follow the [P2 runbook](../../docs/mesh-m3-lab.md#p2-fresh-start).
Only a catalog explicitly listing `mesh.prepare` and `mesh.activate` can use
these signed operations. They share the maintenance authority below. The
legacy migration sequence and backup prerequisites apply to migration only.

**Keep maintenance disabled throughout the current freeze.** No maintenance
key or window is provisioned by installation. The steps below describe a
future approved window on a separately qualified H2 installation. Follow
the [M3 runbook](../../docs/mesh-m3-lab.md) for external writer isolation,
storage, operator checks and rollback. Enroll with an existing private
encrypted `-BackupRoot` outside the checkout before rehearsing. Review the
local managed controller at enrollment. A changed controller blocks service
control. Keep both agents running through the outage and exclude manual
operations and other automation for the full window.

1. On an independent offline approver machine, run
   `node approve-mesh.mjs keygen <absolute-private-key-file>` once in
   the bundle. Protect the key outside all agent and coordinator homes.
   Independently verify the printed public key on each machine.
2. Only during approved maintenance, provision a protected
   `maintenance.json` in the coordinator and both agent homes. Supply
   exactly the printed `publicKey` PEM string, `release` with the original
   checked digest and `until` as a UTC Unix timestamp in milliseconds.
   Keep the same key on all three machines. A missing or expired file or a
   local `HOLD` file blocks maintenance. There is no remote unlock operation.
3. On the coordinator use
   `& $ctl plan mesh.<operation> --group flight --out $plan`.
   Review the exact two members, step order, level, predecessor evidence,
   release and deadline. Verify the displayed digest independently.
   Each phase requires its own approval. The outage begins at
   `mesh.rehearse`. Initialization creates only a paused level-3 store.
   Arming changes the next startup. Starting requires both arm results.
4. Transfer the plan to the approver. Use absolute paths with
   `node approve-mesh.mjs sign <key> <plan> <reviewed-digest> <approval>`.
   Return only the signed approval. Use
   `& $ctl run mesh.<operation> --group flight --approval $approval --wait`.
   Resubmitting the identical approval returns its existing run. Save the
   run ID for status and results. H2 stores step receipts in the agent home
   and the workflow history in the coordinator database separately from H1
   retention. Preserve these records for recovery and monitor disk space.
5. Review each result before planning another operation. The sequence is
   `report` (or an explicitly approved fresh `freeze`), `rehearse`,
   `initialize`, `arm`, `start`, `assign`, `begin`, `audit`.
   Only .98 submits one batch per approval. Track its recorded job ID to
   completion and repeat `begin` only for an incomplete level. After audit,
   review flight and disk results before `probe`, then `admit`, then
   `assign` for the next level. Probes run owner first and admissions
   witness first. No automatic level advancement.

Maintenance plans default to one hour, capped by the coordinator window.
Allow for signing and both workers. For a longer operation the approver
may review a revised expiry within all three windows, at most 24 hours
from submission, and independently verify the new compact JSON SHA-256.
Expiry, cancellation and a lost agent never authorize a retry. A hold
prevents new dispatch and does not undo an already started operation.
Inspect local state before recovery. After a failed arm keep both stopped
and use the manual disarm path. For uncertain submission inspect the
owner's jobs and discovery pause. After partial admission use a fresh
`mesh.resume` approval only when the witness committed the matching proof
and all outstanding admission steps have returned. The resume operation
checks both positions and skips committed work. A missing receipt
requires manual reconciliation. An assignment already at full coverage
can proceed directly to audit without submitting an empty batch. Use the manual runbook
for other interrupted phases. Never delete the journal to retry an effect.

## H0 validation and lifecycle

Use a spare Windows machine for sign-out and restart tests. Do not disturb
the frozen installations. Verify outbound connectivity and Docker under
the actual scheduled account. Compare Doctor and both CLI reports with a
manual read-only check. Stop the spare agent and verify it becomes offline
after 45 seconds. Start again and verify a new heartbeat. Test revocation,
re-enrollment, loss of the controller and delivery after reconnect. Test
Windows restart and Docker Desktop startup only on the spare. The pilot
uses a limited task at interactive logon. Before login the host is offline.
Do not enable automatic login. A third host can use Request with explicit
`-Id`, `-Address`, `-Checkout` and `-Context`. Extend the firewall allowlist
after review. It participates in host inspection only.

The network client launches a separate fixed local worker with a restricted
environment, no shell and private process pipes under the same account.
This is not a Windows privilege boundary. Keep the host user and controller
trusted. Controller and operator keys share the pilot account. The observer
credential is read-only on the wire. A separate observer account should
receive only the verified CLI files, policy and its own observer credential.
Keep the pilot read-only. Deployment actions remain outside this catalog.

For agent certificate rotation, Stop the agent, repeat Request with a new
output filename, approve and accept. Approval immediately replaces the old
fingerprint. Revoke locally on the controller with
`.\install.ps1 Revoke -Id lab98`. Certificate lifetimes are 90 days for leaf
identities and two years for the CA. Schedule a controller reissue before
expiry using a new installation and enrollment. Keep the old journal offline.
For emergencies, stop dispatch on Fracto-4 and stop the local tasks.
`.\install.ps1 Stop` unregisters the current user's task. For foreground
mode close that foreground process. `.\install.ps1 Uninstall` also removes
the executables and retains protected state. After revoking identity and
archiving required evidence, `.\install.ps1 Purge` from the extracted
bundle asks for confirmation before deleting the local H1 directory only.
Manage the offline issuer separately. Remove the coordinator rule from
elevated PowerShell with `.\firewall.ps1 -Address 10.0.0.194 -Remove`.

Reference documentation for the pilot includes
[Docker Desktop permissions](https://docs.docker.com/desktop/setup/install/windows-permission-requirements/),
[Node TLS client authentication](https://nodejs.org/docs/latest-v22.x/api/tls.html)
and [OpenSSL certificate issuance](https://docs.openssl.org/3.2/man1/openssl-x509/).

## Paused v1 application alignment

See [the supervised alignment procedure](DEPLOYMENT.md#supervised-alignment-while-m3-is-frozen) for the optional local installer and the two signed release approvals. Ordinary enrollment cannot enable it.
