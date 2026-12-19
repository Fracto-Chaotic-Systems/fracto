# Internal lab releases

Use `npm run push:repos` from the root for every internal lab release. A release
publishes the tested Git revisions. Each lab host builds locally when updated.

The optional [H3a listener publisher](lab-host/LISTENER.md) reuses the
coordinated gate and publishes signed management tools independently of
application releases. A push never authorizes installation.

The optional [H3 runtime policy](lab-host/RUNTIME.md) adds a signed event
to this same command. It pins the gate and both Docker stages to the same
reviewed Node version. Publishing an event never starts maintenance.

## On the development machine

Use Node 22 and install the normal test dependencies in the root and six service repositories. Run `npm run hooks:install` once per development checkout, and again after replacing a repository. Existing custom hooks are preserved. The coordinated command runs the gate even without hooks.

Commit the changes in all affected repositories. With clean checkouts on `main` tracking their respective remote `main` branches, run

```powershell
npm run push:repos
```

This runs `npm run check:push` directly on the host. It includes the root `npm run check`, asset and data environment tests, data startup tests, AI checks and UI lint. A failure stops the command before the first push. The Git hooks share that result only for this command and these exact commits. A standalone Git push runs its own gate.

After pushing branches and missing tags, the command checks all seven remote tips. It publishes a lightweight root tag named `fracto-checked/<sha256>` pointing at the root commit. The hash covers all seven repository names and full commit IDs, including unchanged repositories. No image or archive is transferred.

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
