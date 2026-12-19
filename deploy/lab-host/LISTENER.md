# H3a managed listener updates

**Isolated spare hosts only.** Leave Fracto-4's existing 1.0.0 installation,
the two frozen lab servers, nginx, Docker and the mesh profile alone.
The commands below describe the spare-host rehearsal after the reviewed
tools are committed. Automatic installation on push is disabled.

## What is versioned

Bundle 1.5.3 includes the coordinator, outbound agent and CLI. Protocol 1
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
Node 24 host. Use the 1.5.3 installer for fresh Node 24 installations.

Version 1.5.3 follows 1.5.2. Upgrade the coordinator first, then both
flight agents before using management-only mesh diagnostics. Older
agents still block the inspection on root drift.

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
