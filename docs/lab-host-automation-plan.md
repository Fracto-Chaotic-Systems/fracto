# Lab host automation plan

**H0–H5 pilot implemented, pending field validation.** See the
[installer and CLI guide](../deploy/lab-host/README.md). H1 installations
remain read-only. H2 adds a read-only freeze report and independently
approved workflows, disabled by default. Keep the freeze in force. H3 adds
[signed runtime releases and supervised repairs](../deploy/lab-host/RUNTIME.md)
for independently provisioned spare hosts. H3a adds opt-in
[managed listener and agent updates](../deploy/lab-host/LISTENER.md).
Qualify both phases before enabling [H4 supervised deployment and cold boot](../deploy/lab-host/DEPLOYMENT.md).
After supervised rehearsals, [H5 scheduled cutover and serial reboot](../deploy/lab-host/AUTOMATION.md)
can be enabled independently on spare hosts. Installation
stays separate from the frozen checkout.
Keep the [manual M3 runbook](mesh-m3-lab.md) available throughout the rollout.

### Graduated approvals in bundle 1.4.0

Use the [installation and policy guide](../deploy/lab-host/AUTOMATION.md#graduated-approvals).
Existing installations stay supervised. Never enable these options on a
frozen host. Qualify them on isolated spares after the H3 through H4 gates.

| Authority | Permitted operations |
|---|---|
| Authenticated read access | Diagnostics, inspection and reports under existing role checks |
| Opt-in routine key | Newly checked coordinated application release, verified recovery, full roster, open window and no pending migrations at cutover |
| Interactive operator on Fracto-4 | Confirm a reviewed standalone Windows Node patch or serial reboot with separate keys |
| Independent approver | Listener changes, migrations, recovery reconciliation, coupled runtime changes, minor or major runtime changes and destructive mesh work |

Keep incompatible major versions blocked pending qualification. No push can
enable automation, release a hold or authorize a reboot. A local confirmation
protects against mistakes but shares the coordinator account's trust boundary.
Rehearse refusal of key reuse, stale inspections, pending SQL, wrong digests,
expired windows and loss of the coordinator before field activation.

### Audit and rollout status

The automated checks cover disposable installations, loopback mutual TLS,
temporary Git repositories, SQLite journals and simulated Windows task control.
They do not qualify unattended execution on a physical Windows host.

| Phase | What still needs a spare host |
|---|---|
| H0–H1 | Verify the service account, firewall, certificate revocation, Docker access before and after login, and agreement with manual checks. |
| H2 | Compare read-only evidence with a known survey. Rehearse the outage, recovery and admission sequence only with disposable stores. |
| H3 | Exercise real signed MSI staging, reconnect and recovery. Record acceptance in the listener window only after passing. |
| H3a | Rehearse the independent watchdog, interrupted handoff and rollback. Verify the new listener against the applied release while preserving the enrolled mesh catalog. |
| H4 | Rehearse a coordinated release, database restore and failure recovery. Coordinator and agents must run the same verified bundle. |
| H5 | Rehearse the full approved window, console recovery from a failed boot, cancellation and revocation. Leave both opt-ins off until H4 passes. |

The pilot uses short HTTPS polls with backoff. An agent reports its current
session on each poll. Docker, Windows Node, image and helper observations
come from bounded inspections. Check the inspection time and session
before relying on them. The network client and unprivileged child workers
share a Windows identity. Protected task inboxes separate privileged
maintenance from the agent. The interactive task can be offline until
logon. No automatic sign-in or pre-login Docker access is assumed.

## Decision

Use a small host agent on each Windows server and one coordinator outside the
Fracto deployment. An operator or an authorized coding assistant can submit
one named operation to a group, follow progress and retrieve structured
results. The agent runs existing local scripts. Only the coordinator listens
on the LAN. Agents make outbound requests and continue to report results
while the local Fracto container is stopped.

For the pilot, run the coordinator on Fracto-4 if its availability and lab
network access are suitable. Keep its data, executable and keys outside the
seven checkouts. Move it to an always-on management machine before unattended
rollouts if Fracto-4 can sleep. A coordinator outage suspends new work.

| Option | Operational consequence | Decision |
|---|---|---|
| Host agent behind nginx on every server | Requires an inbound management endpoint and firewall rules per server. Still needs a host process, authentication, a job journal and recovery. | Fallback if outbound connections are unavailable. |
| One coordinator with outbound agents | One restricted listener. Adding a machine requires enrollment and a local capability check. Jobs survive application outages and clients disconnecting. | Pilot this. |
| Existing WinRM, SSH or CI fleet runner | Useful if a managed service already supplies equivalent access controls, logging and local Docker access. Earlier lab checks found no usable remote shell from Fracto-4. | Do not introduce a second remote shell just for this. |

The general-purpose unit is a **registered operation** or a reviewed sequence
of operations. Arbitrary command text, npm names, script bodies and shell
arguments would turn a compromised lab client into a host administrator.
[npm runs scripts through a shell](https://docs.npmjs.com/cli/v11/commands/npm-run/).
Even a seemingly short npm command can run other code. Follow the
[OWASP command-injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html)
for argument separation and positive validation. Keep nginx ignorant of
operation names, scripts, sequencing and release policy.

## Proposed operator experience

Use the installed `labctl.ps1` wrapper. The CLI is a thin
client, so a coding assistant with authorized CLI access gets the same output
as a technician without receiving any certificates in chat.

```powershell
labctl hosts
labctl plan mesh.check --group flight
labctl run mesh.check --group flight --wait --json
labctl status <run-id> --json
labctl events <run-id> --after 0 --json
labctl results <run-id> --host <host-id>
labctl plan runtime.update --group lab --inspection <run-id> --event <event-file> --out <plan-file>
labctl plan listener.update --group lab --bundle <signed-manifest-digest> --out <plan-file>
labctl run listener.update --group lab --approval <approval-file> --wait --json
labctl plan release.prepare --group lab --release <checked-digest> --out <plan-file>
labctl run release.prepare --group lab --approval <approval-file> --wait --json
labctl plan release.update --group lab --release <checked-digest> --out <plan-file> --prepared <preparation-run-id>
labctl run release.update --group lab --approval <approval-file> --wait --json
labctl plan host.reboot --group lab --out <plan-file>
labctl run host.reboot --group lab --approval <approval-file> --wait --json
```

The plan displays exact targets, release, current drift, operations, expected
effects, blockers and required approvals. Return one row per target, an
aggregate decision and a nonzero exit for missing, stale or failed results.
For example, one older tiles build on .98 names that host and shows both
revisions even when the request came from .182. Missing hosts stay visible.
Never silently take a smaller group.

The assistant runs the CLI only within the user's authorized task. It can
report progress during a session or retrieve a saved run later. A separate
authenticated notification integration would be needed for unsolicited
messages after a session ends. Do not expose the coordinator to the internet
to make chat delivery work.

## Interactive enrollment in bundle 1.5.0

The [read-only pairing guide](../deploy/lab-host/README.md#read-only-device-pairing-e1e4)
describes the preferred new-agent path. Retain offline file exchange for
recovery. Windows field validation is pending. Do not change the M3 freeze.

| Phase | Implementation | Acceptance |
|---|---|---|
| E1 | Time-limited TLS 1.3 listener on private TCP 9444 in a restricted child process. Pin the CA and server leaf. Limit each listed IP to five connections per five-minute window. | Reject other sources, wrong pins, malformed frames, replay and expired requests. Close on parent disconnect. Keep the issuer out of the listener. |
| E2 | One verified site ZIP. Enroll discovers address, ID, checkout, Node and Docker context. Generate the private key locally. | Fail closed on ambiguity, conflicting tasks or existing identities. Never update the deployment. |
| E3 | Display the same TLS-bound comparison code at both ends. A local interactive operator confirms one request at a time. Revalidate roster, release, expiry and registration before signing. | No certificate on rejection, wrong key, loss of hold, changed identity or timeout. Never allow network-driven replacement. |
| E4 | Verify and install the signed grant, probe mutual TLS, register a limited task, start it and observe an authenticated heartbeat. | Report missing heartbeat separately from refused authorization. Keep the hold and check release drift separately. |

The operator must authenticate the pairing ZIP through a trusted channel.
The comparison code is never a password. The short-lived listener accepts
only a bounded enrollment handshake. Keep the job channel on mutual TLS
and retain independent approval requirements. E5 renewal and replacement
remain separate.

## Trust and installation

1. **One-time enrollment.** Provide a versioned installer, a dry run and an
   uninstall procedure. Generate a unique host key locally. Approve the
   fingerprint with a short-lived, single-use invitation. Record a stable
   machine ID, permitted lab addresses, labels, checkout root, local backup
   root, Docker context, managed or Compose mode and supported operations.
   Support bulk provisioning of non-secret defaults. Keep credentials and
   machine overrides in Windows-protected storage outside Git. Re-enrollment
   invalidates the previous identity. Test rotation, expiry and revocation.
2. **Network.** Bind a dedicated HTTPS listener to a private management
   interface. Restrict Windows Firewall to enrolled lab addresses, including
   the authorized controller. No public, EC2, browser or application proxy
   route. Use mutual TLS with a dedicated lab trust root, verify server name
   and client identity, and bind each credential to a role and host scope.
   The existing [lab nginx listener](../deploy/nginx/fracto-lab.conf.example)
   uses HTTP and the [lab application bypass](../deploy/WINDOWS_LAB.md).
   Neither it nor IP, Origin, forwarded headers or mesh tokens authenticates
   a management request. Prefer direct TLS at the coordinator. If using
   [nginx client certificate verification](https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_verify_client),
   use an isolated listener, reject unverified clients, overwrite identity
   headers and protect the upstream against local impersonation.
3. **Separate permissions.** Agents can claim only their own jobs and submit
   their own results. Other lab machines cannot dispatch work by membership
   alone. Separate observer, operator, release publisher and maintenance
   approver credentials. An approval binds the operation, parameters, host
   set, release, predecessor evidence and expiry. Pin the approval verifier
   locally. Never give the coordinator a general signing or host login key.
4. **Windows execution.** Pilot under a dedicated low-privilege account with
   read-only Git credentials. Verify the actual identity can use Node, Git,
   Docker Desktop, the right checkout and local storage without prompts.
   [Docker Desktop pipe access depends on the Windows user](https://docs.docker.com/desktop/setup/install/windows-permission-requirements/).
   Test before login, after logout and after a real reboot on a spare host.
   If Docker needs a user session, use a task in that session for Docker work
   and report `waiting-for-engine` until it exists. Do not enable automatic
   login or expose the Docker daemon. Treat Docker access as privileged.
   Separate the network client from the local executor with an ACL-protected
   interface. Grant reboot rights only to a narrow, separately installed
   helper. Keep the agent available while Fracto and nginx restart.
5. **Local policy.** Install a signed, versioned operation catalog outside the
   application checkout. Each entry fixes the executable, working directory,
   supported release or script digest, argument schema, required access,
   timeout, output schema, concurrency and recovery rules. New entries need
   review and tests, never nginx edits. Prefer a fixed Node entry point and
   argument array with no shell. For npm-only operations pin the reviewed
   script and lifecycle behavior. Accept no extra flags, paths, environment
   overrides, executable uploads or interactive stdin. Use a minimal child
   environment, fixed tool paths and resolved local directories. Reject path
   escapes and reparse-point substitutions. Do not let a Git pull change
   the executor, enrollment, catalog or permissions.

## Job protocol and evidence

Use a small transactional journal on the coordinator and one on each host.
Start with SQLite and a single coordinator. No separate queue service is
needed for the pilot.

| Interface | Contract |
|---|---|
| Operator plan and submit | Resolve a group to stable host IDs. Bind a unique request ID, operation ID and version, typed inputs, checked release manifest, policy version, expiry and approvals. Return a run ID immediately. |
| Agent heartbeat and claim | Report agent and maintenance helper versions, active bundle digest, protocol and catalog versions, active agent Node version, Windows Node selection, image Node version, boot ID, Docker readiness and last observed release. Long-poll for a short lease scoped to the authenticated host. Recheck authorization, target, expiry and local preconditions immediately before launch. |
| Agent events and completion | Sequence events by run, host, step and attempt. Persist before sending. Acknowledge and deduplicate retries. Include start/end times, exit code, result schema, release before/after, sanitized diagnostics and approved evidence hashes. |
| Operator status, results and cancel | Resume from an event cursor, fetch a group summary or one host's result, request cancellation and inspect the journal. Cancellation during an irreversible step waits for a safe boundary. |

* Persist `queued → leased → running → succeeded / failed / blocked / uncertain`.
  A repeated request ID with identical contents returns the same run. Reject
  changed payloads, expired or replayed approvals and results from other hosts.
  Serialize mutations per installation and Docker engine. Include manual
  maintenance in the same lock or require an explicit maintenance hold.
* Use per-operation deadlines, bounded process trees, output quotas and a
  local disk limit. Retry safe reads with backoff. A lost response after
  migration, initialization, submission or reboot requires inspection of the
  durable effect before another attempt. A lease timeout alone never permits
  concurrent execution. Stop downstream steps if state is uncertain.
* Prefer a versioned JSON result or progress file over scraping mixed stdout,
  SQLite warnings and child-process logs. Retain bounded, redacted stdout
  and stderr tails. Treat returned text as untrusted data. Do not collect
  raw Docker inspection, environment files, backups, credentials or arbitrary
  paths. Permit only named artifacts with schemas, size limits and digests.
  Keep approval and action history separate from diagnostic logs. Pilot
  defaults are 7 days for diagnostics and 90 days for audit events.
* Show elapsed and queued time, last heartbeat, step, release drift, failures
  and recovery action. Correlate runs with existing application telemetry by
  run ID where available. Host logs must remain usable when Fracto is down.

## Release rules

Preserve [the coordinated release workflow](../deploy/RELEASE.md).
`npm run push:repos` remains the only normal publication command. Run the
full gate once on the development host. No Docker build on the controller,
image distribution or duplicate server test suite.

* From 1.5.2 the operator can add `--checkout` to a completed local host
  inspection or its results. Compare the deployed and expected roots with
  remote main using Git ancestry, a narrow path list and remote checked
  tags for all three seven-repository sets. Require aligned clean hosts,
  identical service revisions and matching local and running revisions.
  Only the reviewed publisher environment edit in `push_check.js` qualifies
  among the M3 script pins. Keep all operational checks exact. A local
  comparison never updates the journal, catalog, build record or freeze.
* From 1.5.3 the same local comparison supports `mesh.check --group flight`
  with both original agents. A checked root mismatch permits diagnostic
  reads of the installed container and level-3 index with pinned tools.
  Require both hosts to agree on deployed and remote revisions, coverage
  and any configured frozen windows. Missing surveys cannot prove a freeze.
  Only the operator's local report may downgrade verified root drift.
  The journal and all workflow steps including `mesh.report` remain strict.
* From listener 1.6.1 standalone `mesh.check` can locate one current
  M3 freeze within the checkout's local tmp directory. Explicit settings
  take precedence. Verify the stored audit bytes, recompute the findings,
  check qualification, deployed commits, disk and live root coverage,
  then recheck the paused startup and installation. Require both verified
  window digests to agree. Report bounded statuses without local paths.
  Do not write configuration, warm sources or select inputs for workflows.
* **Observe** can always report drift. **Operate** requires a clean,
  deployment-only checkout and the exact expected seven revisions on every
  required server. Compare remote tips, checked tag, local commits, installed
  image record and running build metadata. Verify local Docker routing and
  readiness. For offline work require the saved container and volume identities
  and positive evidence that writers are stopped instead of live HTTP checks.
* **Update** is allowed to repair an older clean deployment. Require a known
  starting state and fast-forward path on each repo. Stop on local changes,
  unexpected ahead/diverged commits, wrong origin, moved tag or changed target.
  Never reset, merge or silently select a newer release. Recheck immediately
  before stopping the first service. Record partially updated checkouts for
  explicit recovery.
* The lightweight `fracto-checked/<sha256>` tag identifies a set, but does
  not contain the seven commits or authenticate a deployment request. Extend
  [the publisher](../scripts/push_repositories.js) to emit a signed manifest
  with repository identities, full commit IDs, root tag, digest and issuance
  time after remote verification. Reuse [the existing digest algorithm](../scripts/push_check.js).
  Include the reviewed exact Node version, compatible agent and helper
  versions, pinned build and runtime image references, and Windows installer
  architecture, SHA-256 and publisher identity. Verify the gate used that
  Node version. Keep the seven-repository digest stable and bind approvals
  to the full signed manifest digest as well. A moving Docker tag alone
  cannot select a reproducible patch. Resolve and pin it once per release
  and verify both local build stages against the declared version.
  Host agents independently verify the manifest and trusted remotes before
  executing updated code. Protect the signing credential outside the checkout.
  If notification fails, retry publication of the same event without
  repeating pushes. Reject stale events if main has advanced.
* Keep catalog and agent upgrades independent from application releases.
  Never run an arbitrary script merely because it appeared on main. Record
  the installation's original M3 release and roster separately from the
  currently deployed software release.

## First workflows

| Operation | Execution and success condition |
|---|---|
| `host.inspect` | Read-only host capability, Git, installed and running release report. Useful even on a mismatched host. |
| `mesh.check` | Run the [M3 check](../scripts/mesh_m3.mjs) or its read-only diagnostics on both hosts. Require v1, idle workers, no holds and matching indexed roots. Report gaps and sharing separately. A passing check does not prove window equality. |
| `mesh.report` | Validate each configured frozen survey, source summary, audit checksum, release, installation, qualification, idle pause and sharing state. Compare root codes and windows. Keep the inventories separate. No new freeze or cache warming. |
| `mesh.freeze` | After maintenance approval, run on both while both stay up. Use fresh absolute host-local survey paths. Compare actual window digests, codes, release, qualification, inventory and holds. No automatic stop. If one fails, leave discovery paused and report each result. |
| `mesh.rehearse` | Separate outage approval. Verify matching freeze evidence, storage, private backup roots and installation identities. Stop both, confirm both offline, run [metadata rehearsal](../scripts/prepare_mesh.mjs) locally and verify restore evidence. Never transfer the archives. |
| `mesh.initialize` and `mesh.arm` | Distinct approvals. Create level 3 only. Transfer only validated receipt records between enrolled members. Require matching scope, digest and unique identities. Arm only when both are stopped and explicitly authorized. If one side fails, keep both stopped and offer the documented disarm path. |
| `mesh.start`, `mesh.assign`, `mesh.begin`, `mesh.audit` | Start together only after both arm receipts. Verify both, assign on .98, verify both again, submit one bounded batch and track its job ID to completion. Audit on .98 and retain the report. No automatic level progression. |
| `mesh.probe` and `mesh.admit` | Preserve [the M3 sequence](mesh-m3-lab.md#advance-one-level-at-a-time). Probe .98 then .182, admit .182 then .98. Compare exact candidate coverage and windows, then verify both. Resume a partial admission from the recorded state. |
| `mesh.resume` | After an interrupted admission and local inspection, require fresh approval. Confirm .182 already committed the exact proof. Reprobe and admit .98 only if behind. Verify both without repeating committed admissions. |

The fleet registry supports more hosts without changing nginx. M3 currently
hardcodes the two-host roster and owner in [its launcher](../scripts/mesh_m3_launch.js).
Keep that constraint in the pilot. Adding a deployment host must never change
mesh membership or grant levels. A larger mesh group needs a separately
reviewed membership and receipt protocol.

**Current freeze.** Record a maintenance hold for both hosts before enabling
any update automation. The hold blocks managed Node changes, legacy H3a
updates, catalog replacement, deployment, cold boot and reboot,
including manually submitted automation jobs. Leave
both hosts in report-only mode. The first useful task is collecting the existing
survey and source summaries read-only. Resolve them under each approved
local survey root, verify checksums and match the original release,
installation and live paused state. Older evidence is never upgraded by
editing its release ID. If installation requires replacing the running
image or checkout, defer the pilot or repeat qualification and freeze with
new directories. Do not restart these servers to demonstrate automation.

## H3 managed Windows Node updates

Deliver this capability on spare hosts before automating deployment or
cold boot. Keep [sync-node.ps1](../deploy/lab-host/sync-node.ps1) as the
local bootstrap and recovery path for dedicated agents. The coordinator
has its own maintenance lifecycle and stays available during agent updates.

1. **Plan from evidence.** Extend `host.inspect` to show each version
   separately, including the Node process actually running the agent.
   Compare the checked release, local build record, running image ID and
   image Node version on every target. For standalone `runtime.update`,
   require the signed target to match the running Fracto image exactly.
   Listener 1.5.1 accepts Windows Node 22.x from 22.16.0 and 24.x from
   24.12.0 on each host independently. Qualify both lab versions against
   a Node 22 coordinator and check enrollment, TLS, SQLite and mesh probes.
   Keep the release gate, image and managed MSI targets pinned to Node 22.
   Skip Node 24 peers in repair and coupled upgrade dispatch. Require
   separate qualification and independent approval for major changes.
   Require the agent to agree with its local installation. A supported
   version difference from Docker does not block ordinary operations.
   Explicit maintenance upgrades older hosts only. Equal or newer hosts
   need no install or restart. Never select the latest
   upstream Node independently of Fracto.
2. **Authorize narrowly.** Provision a Windows maintenance task once with
   local administrator approval. It must run independently of Node and the
   agent session. Protect its executable, task definition, journal and
   staging directory from agent writes. Grant only the installation and
   agent task controls it needs. Keep the network agent unprivileged.
   The helper independently verifies the signed manifest and host-bound
   maintenance approval. Accept only a fixed operation and manifest
   reference. No caller-supplied commands, paths, installer URLs or flags.
   Require separate explicit major-version approval after stack, native
   dependency, SQLite and mesh compatibility testing and a policy update.
3. **Stage before stopping anything.** Preflight the full group, including
   holds, disk space, Windows architecture, active Node users, pending
   restart state and agent restart capability. Fetch the official MSI for
   the approved target. Verify its hash against the signed manifest and
   its Windows signature against the approved publisher. Retain a verified
   previous installer and record its version, executable path and task
   configuration. Require a tested unattended recovery path for this
   version pair, including any MSI downgrade restrictions. Block unsupported
   installations or missing rollback media. Never uninstall speculatively.
4. **Change one host at a time.** Drain jobs, acquire the installation
   lock and recheck holds, approval expiry, release, current state and
   installer integrity. Journal the handoff and rollback deadline before
   stopping the agent. The independent task replaces Windows Node with
   reboot disabled, verifies the fixed executable and version, then starts
   the agent under its original identity. Leave Docker and Fracto running
   for standalone repairs. A restart-required result blocks progression
   and grants no reboot permission.
5. **Prove recovery.** Require a new authenticated agent session, matching
   host identity and run ID, correct process and Windows versions, local
   Docker access and successful release and health checks. Record before
   and after versions, artifact hashes, installer status and recovery
   outcome. Require coordinator acknowledgement before advancing. Halt
   the group on the first failure, even after successful rollback.
6. **Recover without the agent.** Persist progress locally across task
   interruption and coordinator loss. Reconcile the installed version and
   installer state before retrying. On failed installation or missed
   reconnect deadline, use the preauthorized local rollback once when
   safe, restore the previous agent launch configuration and verify it.
   If the effect is uncertain, a reboot is pending or recovery fails,
   retain the lock, mark the host blocked and provide local recovery
   instructions. Never start a second installer on lease expiry.

## T1-T4 enrolled mesh operations in listener 1.10.0

This narrow exception to the H1 production hold awaits lab qualification.
Use the [Fracto-4 runbook](mesh-m3-lab.md#mesh-only-clean-start-on-the-installed-images).

* **T1** Reuse the enrolled flight pair, mutual TLS, enabled certificates
  and managed listener pins. Require matching signed installations, active
  watchdogs, HOLD and current sessions. Report each host separately.
* **T2** The publisher-signed manifest explicitly delegates the reviewed
  application and five level-3 operations to the pinned Fracto-4 operator.
  Keep the private key on Fracto-4. Sign a mesh-specific digest so a
  listener update approval cannot be replayed as a mesh approval.
* **T3** Remove the second consent exchange and maintenance window for this
  path. Each agent verifies the policy, signature, session, application and
  predecessor evidence independently. Honor CLEAN-STOP and fail closed
  on legacy grants. Leave deployment, migration, Node and reboot gates intact.
* **T4** Plan centrally with two matching fresh inspections. Review and
  approve preparation, activation, assignment, one job and audit individually.
  Bind each approval to its exact plan and deadline. Preserve receipts and
  halt on partial work. Publishing a release never starts mesh operations.

## U1–U4 listener-only maintenance

Follow the [conversion and operator guide](../deploy/lab-host/LISTENER.md).
This separate mode starts with bundle 1.6.0 and retains the read-only
production HOLD. It is the exception to H3a's freeze restriction for
maintenance of the listener itself.

* **U1** Keep the listener permission separate from application maintenance.
  Require a held, idle installation with a current watchdog. Accept a paused
  queue. Block conflicting work and honor a separate LISTENER-HOLD.
* **U2** Convert each legacy read-only installation locally once. Preserve
  the enrolled identity, catalog, application, journal and survey. Verify
  signed files, retain rollback copies and check connectivity after restart.
* **U3** Publish signed bundles through the coordinated push. On a newly
  checked release, the [Fracto-4 publisher](../deploy/RELEASE.md#automatic-listener-updates)
  automatically reviews the exact plan for an idle, uniformly versioned
  listener-only fleet on production HOLD. A separate scoped key signs
  it locally. Apply adjacent compatible versions serially with
  authenticated session checks, one rollback and a stop on any failure.
  Retain manual approval for recovery and separate publication. Never
  automatically resume a partial handoff or start one on a delivery retry.
  Changes to fixed executables, trust or capabilities require separate review.
* **U4** Include the public pins and current signed tools in simplified
  pairing. Bind both to the operator's code comparison. Install the watchdog
  at enrollment without granting deployment or runtime authority.
* **U5 remains open.** Qualify an actual subsequent release on Windows,
  including successful handoff, loss of acknowledgement, rollback, an
  unavailable session and unchanged production evidence.

## H3a managed listener and agent updates

The listener is the HTTPS coordinator on Fracto-4. Windows agents connect
outbound. Keep nginx, Docker and the application checkouts out of the
update path. Qualify this phase on an isolated coordinator and spare
agents. While M3 is frozen, the live fleet may report versions and available
updates only. Do not bootstrap an updater, stage files or restart services
there. Unknown hold status blocks maintenance.

### Publish independently through the coordinated push

1. Track [host tools](../deploy/lab-host/), the
   [packager](../scripts/package_lab_host.mjs), installer and tests in the
   root Git repository. Give the management bundle its own semantic version.
   Record protocol, catalog schema and helper compatibility separately.
   Require review and tests for changes to packaged files. Reject a reused
   version with different contents.
2. Extend `npm run push:repos` to publish a bundle after the existing
   check, seven remote tip checks and checked tag verification. Package
   only allowlisted files from the verified root commit. Compare their
   content with the last published bundle. For an application-only change,
   reuse the bundle without rebuilding or reinstalling it. Separate today's
   generated `catalog.json` application pins from the tool payload. Retain
   signed, release-specific operation and script permissions. A bundle
   update cannot authorize a new application release or broaden local policy.
3. Sign an immutable manifest with a dedicated publisher key outside Git.
   Include the version, source commit, originating checked release, per-role
   files and hashes, archive SHA-256, supported predecessor versions,
   protocol and state schema ranges, Node requirements and issue time.
   Publish by digest to a trusted store. Notify the coordinator in report-only
   mode. Retry failed publication with the same verified artifact and show
   pending or failed status separately from the application push. Never
   repeat the test gate or trigger installation to recover a notification.

### Plan and authorize

* Extend `labctl hosts` and `host.inspect` to show installed and available
  versions and digests, last contact, compatibility and blockers for the
  coordinator and each agent. Distinguish current, upgrade available,
  incompatible, unknown and partially updated states. A matching version
  with unexpected bytes is an integrity failure. An identical verified
  bundle is a no-op without a restart.
* Replace today's exact tool version check with an explicit, tested
  compatibility table. A new coordinator must accept the current and
  immediately previous agent release during rollout. Negotiate only shared
  operations and schemas allowed by both signed policies. Keep exact
  application revision, identity and M3 evidence checks. Reject unsupported
  gaps or require a reviewed intermediate release. Keep supported Windows
  Node versions in place. Arrange any required Node upgrade separately via H3.
* Bind independent maintenance approval to the run ID, ordered roster,
  identities, observed predecessor digests, target manifest, policy,
  rollback scope and expiry. Require fresh evidence from every target.
  Include all enrolled agents in compatibility checks before replacing
  a shared coordinator, even when only one group will receive new agents.
  Drain work and acquire the same exclusive maintenance lock as H2–H4.
  Recheck holds, credentials, approval, disk, recovery media and installed
  state before each change. A push or heartbeat never grants permission.

### Install and recover

1. Provision a protected local updater at enrollment with a pinned verifier,
   fixed task identity and versioned installation directories. Existing
   installations without this capability need one supervised local bootstrap
   after the hold is lifted. Keep the updater independent of the processes
   it replaces. Exclude its own replacement, trust changes, Node installation
   and reboot from `listener.update`.
2. Stage and verify the whole group before stopping anything. Each updater
   independently checks approval, signature, hashes and allowed file paths.
   Reject unlisted files, traversal and reparse points. Accept no supplied
   shell commands or download locations. Retain the verified prior version
   and test that both versions can read persistent state. Preserve enrollment,
   private keys, ACLs, registry, holds, journals and original freeze evidence
   outside replaceable files. Block irreversible schema changes.
3. Update the coordinator first. Persist the run and local recovery deadline,
   pause dispatch and atomically switch the active directory reference.
   A local watchdog must restore the previous coordinator if startup,
   authenticated health, journal recovery or old-agent reconnection fails.
   Allow the CLI to reconnect by run ID. Resume only after reconciliation.
4. Update one canary agent, then one remaining agent at a time. Require a
   fresh authenticated session with the expected identity, run, version,
   digest and capabilities. Verify read-only host health, unchanged application
   release and preserved policy before acknowledging each handoff. Keep
   ordinary jobs suspended until the group passes final inspection.
5. On failure, stop the rollout. Allow one preauthorized local rollback of
   the affected component to its verified predecessor when safe, even if
   the coordinator is unreachable. Never roll back a coordinator past
   compatibility with upgraded agents. Record before and after digests,
   timestamps, health and recovery outcomes. Keep uncertain hosts locked
   for local recovery. Require a fresh plan and approval for partial rollout
   recovery. A lost response must never cause a duplicate switch.

## H4 deployment and cold boot after a coordinated push

1. In report-only mode, notify the coordinator after all seven remote tips
   and the checked tag verify. No action on individual repository pushes.
   Show Node and management tool compatibility alongside the seven revisions.
   A push grants no maintenance authority. Apply the freeze, runtime and
   listener gates above. A compatible pending tool update is advisory.
2. After H3 and H3a pass, enable the finite noninteractive production path shared with
   [cold boot](../scripts/cold_boot.bat). The manual batch path pulls itself,
   prompts about index refresh and tails logs. The supervised path uses separate
   signed preparation and cutover approvals, skips refresh and log streaming,
   and returns structured exit status.
   Keep the manual command working. Pin the manifest before running updated
   checkout scripts. Reuse preflight, [local build reuse and readiness](../scripts/production_release.js),
   exclusive ownership, managed recovery, migrations and routing checks.
3. Prepare locally on each host while its old installation serves. Require
   all required hosts prepared before cutover. Use one canary only for
   compatible, independent services. For coupled mesh operations, hold work
   until the entire group agrees. Coordinate shared database migrations once
   per database with a lock. Never assume a previous image reverses schema
   changes. Block unreviewed migrations and unavailable recovery paths.
4. For a release changing Node, verify the prepared image against the
   signed target. Keep compatible Windows versions unless an upgrade was
   approved. Stage H3 recovery for each host getting a Windows Node upgrade.
   Bind the old and new image/runtime pairs to the cutover approval.
   Within the locked cutover, switch one host at a time and use the H3
   helper for approved upgrades. Keep ordinary jobs blocked during cutover.
   Require a compatible agent and a safe recovery plan for both components
   before starting. If those conditions fail, defer to supervised recovery.
   Never point a standalone repair at a future image.
5. Verify local container identity, readiness, the pinned image Node version,
   Windows Node compatibility and all seven running revisions
   across the group. Halt on the first failure, report mixed versions and
   preserve recovery evidence. Allow rollback only to a retained compatible
   installation under explicit policy. Never loop on a failed upgrade.

## H5 scheduled cutover and serial Windows reboot

1. Make automatic deployment opt-in by host group and maintenance window
   after successful supervised rehearsals. Application restart and Windows
   reboot are separate actions. A reboot requires explicit authorization,
   drain, a persisted intent, a changed boot ID and a fresh agent heartbeat,
   Docker and service readiness. Reboot one host at a time. Never reboot on
   every push or retry a reboot because the connection dropped.
2. Queue a signed, prepared H4 cutover with `--scheduled`. Revalidate
   before dispatch and keep the maintenance lock across coordinator restarts.
3. Provision the isolated helper separately. Require signed approval from
   the pinned offline or explicitly provisioned local reboot authority and
   a one-use coordinator permit bound to a local challenge. Stop on
   uncertainty. Follow the [recovery procedure](../deploy/lab-host/AUTOMATION.md)
   to close a failed run after expiry and fresh inspection.

## Implementation order and acceptance

| Phase | Deliverable | Exit test |
|---|---|---|
| H0 | Windows identity and networking proof on a spare host | Verify trusted TLS, revocation, local Docker, Git, Node and storage in the real unattended account. Document session dependencies. No command route on port 3000. |
| H1 | Installer, coordinator, agent journal, CLI and read-only catalog | One command reports both hosts and the exact checked release. Compare results with manual checks. A third fixture enrolls without a proxy edit. Deny browser, wrong certificate, cross-host result, invalid arguments and stale requests. |
| H2 | M3 reports and multi-host workflows | On disposable stores simulate mismatched windows, a host going offline, lost responses, coordinator restart, a bad receipt and partial admission. No duplicate job, activation or data loss. No raw secrets in logs. |
| H3 | Signed release event, runtime inventory and independent Windows Node maintenance task | On spare hosts prove a no-op and a serial patch repair. Reject a tampered MSI, wrong signer, stale approval, unapproved major change and active freeze before stopping the agent. Interrupt the helper, lose the coordinator, simulate a reboot request, missed reconnect and failed rollback. Verify recovery evidence, no duplicate install, no reboot and no second host change on failure. |
| H3a | Signed management bundles, compatibility reporting and supervised listener and agent updates | Require H3 acceptance. Test application-only pushes, duplicate notifications, immutable versions, bad signatures, altered files, expired approval, incompatible peers and freeze refusal before staging. On spares rehearse coordinator recovery with prior agents, serial upgrade, disconnect, failed canary, rollback failure and partial recovery. Prove no duplicate switch, no next host on failure, preserved credentials and journals, unchanged application and no manual copying after bootstrap. |
| H4 | Noninteractive deployment and cold boot with supervised cutover | Require H3 and H3a acceptance. Rehearse an unchanged release, changed Node patch, mixed image versions, stale main, a partial push, dirty checkout, failed migration, bad image and failed readiness. Confirm one test gate, local builds, parity after cutover and no deployment during a freeze. |
| H5 | Optional scheduled deployments and isolated reboot helper | Rehearse a failed boot on a spare host. Require a fresh boot ID and all services healthy before continuing. Demonstrate revocation, emergency stop and manual fallback. |

Measure technician interactions per run, time from push to verified readiness,
per-host build time, time waiting for approval and failed or duplicate jobs.
The initial success criterion is one request and one consolidated report for
both lab machines, with no terminal copying. Keep high-impact approvals
visible. If the controller is unavailable, disable dispatch, reconcile any
running jobs and use the existing manual procedures.
