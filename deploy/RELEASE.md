# Internal lab releases

For listener 1.19.1 only, publish with `$env:FRACTO_LISTENER_AUTO_UPDATE = '0'`
and follow the [watchdog refresh procedure](lab-host/LISTENER.md#live-production-during-listener-updates).
The fixed watchdog changes in this release. Browser production can continue.

Use `npm run push:repos -- <topic>` from the root for every internal lab release. A release
publishes the tested Git revisions. Each lab host builds locally when updated.

See [lab deployment timing](../docs/lab-deployment-timing.md) for the measured cost of the block production release and the incremental build path. Compatible browser-only changes can use [versioned UI bundles](lab-host/LISTENER.md#apply-a-complete-vite-build).

### Automatic listener updates

On Fracto-4, a newly checked coordinated push updates the managed
listener-only fleet by default. Use the normal `npm run push:repos -- <topic>`
with the saved `FRACTO_LISTENER_PUBLISHER` and `FRACTO_LISTENER_INBOX`
settings. The inbox must be the enrolled user's `%LOCALAPPDATA%\FractoLabH1`.
Other publication destinations and deployment-capable installations retain
their existing approval process.

The publisher verifies all seven tips, milestone tags and the checked
release before the handoff. Both configured publications must succeed.
The signed tool archive must match the checked root commit. A previously
published version with identical files is eligible if the fleet still runs
its predecessor. A current fleet skips installation. An unchanged push
that only retries notification never starts a handoff.

The release command checks the pinned publisher, fixed bootstrap files,
catalog, enabled roster, identities, sessions, watchdogs and exact target
before the scoped operator key signs the short-lived plan. Keep the
production HOLD. The coordinator restarts first, then one agent at a time.
The command waits for authenticated replacement sessions on the target
digest. No application deployment, Node update, host reboot or mesh
operation is part of this handoff. Leave `FRACTO_AUTO_DEPLOY` unset or
`0` on a listener-only coordinator. Setting it to `1` conflicts with
automatic listener maintenance.

For publication only, set `$env:FRACTO_LISTENER_AUTO_UPDATE = '0'` in
the publishing shell. Remove that override to restore the default.
`LISTENER-HOLD` on any member blocks a switch. A failed handoff returns
a nonzero exit after publication. Check `& $ctl hosts --json` and, if
a run ID printed, `& $ctl status $runId --json`. A lost connection during
restart retries status only. For blocked, mixed or interrupted updates,
use the [reviewed recovery procedure](lab-host/LISTENER.md). Do not
retag, rebuild or clear the production HOLD to recover a listener.

The optional [H3 runtime policy](lab-host/RUNTIME.md) adds a signed event
to this same command. It pins the gate and both Docker stages to the same
reviewed Node version. Publishing an event never starts maintenance.

## On the development machine

Use Node 22 and install the normal test dependencies in the root and six service repositories. Run `npm run hooks:install` once per development checkout, and again after replacing a repository. Existing custom hooks are preserved. The coordinated command runs the gate even without hooks.

Commit the changes in all affected repositories. With clean checkouts on `main` tracking their respective remote `main` branches, supply a short descriptive topic. For example, for mesh preparedness run

```powershell
npm run push:repos -- mesh-preparedness
```

This runs `npm run check:push` directly on the host. It includes the root `npm run check`, asset and data environment tests, data startup tests, AI checks and UI lint. A failure stops the command before the first push. The Git hooks share that result only for this command and these exact commits. A standalone Git push runs its own gate.

### Coordinated lab milestones

The person or agent performing the release chooses the topic from the
changes and announces the full expected tag before pushing. Check existing
milestones first. Reuse the original feature topic for fixes, refinements
and minor improvements so each release advances its `-vN` number. Start
at `-v1` for a distinct new feature. When a topic is explicitly requested,
use it for that release.

Supply one topic using lowercase letters, digits and hyphens. The command
adds `milestone/` and the version suffix. A missing or malformed topic
stops a main release before any push. Feature branches take no topic.

Each topic has its own sequence across all seven remotes. A new topic
starts at `milestone/mesh-preparedness-v1` in the example above. The next
changed set under that topic gets `milestone/mesh-preparedness-v2`.
Switching to `server-config` continues from its highest existing number,
including annotated tags made with `scripts/tag_milestone.ps1`.
Every repository receives the same lightweight tag on its own verified
commit, even if only one service changed.

After the checks pass, the command requests an atomic branch and tag push
per repository, services first and root last. A server can still accept
a branch while filtering a tag. The command verifies all seven remote tags
and main tips before publishing the root `fracto-checked/<sha256>` tag.
That hash covers the repository names and full commit IDs. The checked
marker remains the deployment requirement. A version tag alone does not
prove that the entire push finished.

If a remote rejects a push, keep the same commits, resolve the cause and
rerun `npm run push:repos -- <topic>` with the same topic. The command reuses matching tags and completes
missing ones. It stops on conflicting tags. Never force a tag to another
commit. A repeat of a completed release keeps its version.

## On each lab server

For managed spare-host rehearsals use the [H4 two-approval workflow](lab-host/DEPLOYMENT.md).
The coordinated push only publishes release evidence. Keep the manual
path below separate from an active managed operation.

Run the usual command from the checkout.

```powershell
.\scripts\cold_boot.bat prod
```

Cold boot updates the repositories and checks local configuration and recovery state. It requires clean checkouts matching remote main and the corresponding Git tag. You can also run `npm run lab:verify` to check an existing checkout without building, stopping or starting anything.

Each host builds for its own Docker architecture, using its local build cache. The checked path skips the host test suite in Docker and still builds the UI. The server reuses its image when the commit set, Compose build arguments and local image ID match its previous build. Manual Docker builds run checks by default. Use one deployment at a time per Docker engine.

The normal deployment safeguards still apply, including managed image retention, mount validation, database migrations, running image verification and readiness. Continue separate [cross-host mesh qualification](../docs/mesh-correction-plan.md) when required.

## If versions disagree

* If a branch is ahead, behind, diverged or dirty, resolve the reported repository first. Never reset a server's local work automatically.
* If a push was interrupted or someone pushed a service separately, the current combination may lack a marker. Finish the coordinated push from the development machine and rerun cold boot. The coordinated command can publish a marker even when the branches are already up to date.
* Avoid another push between server updates. After updating both, run `npm run lab:verify -- https://lab-a.example https://lab-b.example` from the clean development checkout, substituting the actual lab origins. It compares each server's `/api/main/healthz` revisions with the checked set and reports missing, dirty or stale repositories and unreachable or unready hosts.

The tag records a successful coordinated push under the team's normal Git permissions. Anyone with permission to create tags could manually create one. Keep CI enabled for independent Linux coverage. Platform-specific tests may skip on Windows.
