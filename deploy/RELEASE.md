# Verified production releases

## Before pushing

In a development checkout with all six service repositories and their test dependencies installed, run `npm run hooks:install` once. Repeat after cloning or replacing a repository. This installs local Git hooks in all seven repositories and preserves custom hooks. If a custom hook exists, integrate the check manually using the same stdin and working directory as Git's pre-push hook. Clear Git's local environment variables before invoking `node scripts/push_check.js check` from the root or `node ../../scripts/push_check.js check` from a service.

Commit all workspace changes first. Each push runs the root `npm run check` and verifies the same clean revisions again on completion. Push the checked-out commit. For a tag, check out its target commit first. A failed check blocks the push. Local hooks can be bypassed with Git options, so keep CI enabled.

## Build once

After pushing the coordinated commits, use a trusted builder with Node 22, Git, Docker and Compose. Check out the exact seven revisions to deploy. Set the same `FRACTO_PROD_URL` as the target hosts. Use a new directory outside the checkout, with space for an uncompressed Docker archive.

```powershell
npm run release:build -- D:\releases\fracto-001
```

The builder stages tracked files and generated build information. The Dockerfile runs the root checks inside Linux plus service tests, UI lint and compilation. A failed build cannot publish a manifest. The builder exports the image by immutable ID without changing the local deployment tag. It prints the image ID and `FRACTO_RELEASE_SHA256`, the SHA-256 of the manifest.

Copy `image.tar` and `release.json` together to each host outside its checkout. Keep the files read-only during deployment. Obtain the digest separately from the trusted builder output. Anyone able to replace both the files and the trusted digest can substitute an image.

## Deploy

Use one deployment at a time per Docker engine. Set these variables in the shell running the deployment. For Windows use

```powershell
$env:FRACTO_RELEASE_DIR = 'D:\releases\fracto-001'
$env:FRACTO_RELEASE_SHA256 = '<64 lowercase hex characters from the builder>'
.\scripts\cold_boot.bat prod
```

On a new Windows installation use [first-run](../README.md#cold-boot-after-a-computer-restart) with the same variables. For [EC2](README.md), export the values before the normal first-run or update command.

```sh
export FRACTO_RELEASE_DIR=/opt/releases/fracto-001
export FRACTO_RELEASE_SHA256='<64 lowercase hex characters from the builder>'
npm run deploy:ec2:update
```

Update the launcher checkout before the first deployment using this procedure. Cold boot and EC2 still refresh repositories. If any upstream branch has advanced beyond the manifest, stop and select a matching release. The production launchers also require matching clean checkouts. Development cold boot still builds locally.

Each host checks the trusted manifest, seven commits, Compose build settings and archive checksum. It retains managed production, loads the image, checks its ID and runs Node in an isolated container to confirm platform compatibility before replacing `fracto:local`. Use a compatible Docker engine or configured emulation on ARM64 hosts. There is no automatic rebuild on mismatch.

Cold boot keeps configuration and mount preflight, managed recovery, optional index refresh and database migrations. After startup the launcher checks the running container's image and polls `/readyz`. Investigate a failed readiness check before updating another server. Retain the previous release and follow the host's rollback procedure if needed. For mesh changes, continue the separate [cross-host qualification](../docs/mesh-correction-plan.md) on the deployed hosts. Importing a release does not authorize a mesh profile change.
