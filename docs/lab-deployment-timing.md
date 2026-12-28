# Lab deployment timing

Measured on Fracto-4 for `milestone/mesh-block-production-v1`, December 28, 2026.
The coordinator workflow was `4940cf31-804f-4dd5-be5b-01e0aba3d7dd`.
The release stayed on listener 1.18.6. Both images were built locally in parallel.

## Where the time went

| Phase | Elapsed | Evidence |
|---|---:|---|
| Successful coordinated push on Fracto-4 | 12m 47s | Creation and last write of the release log. Includes the checks and publication. |
| Preflight and startup of both build steps | 18s | Workflow start to first build |
| Build on .182 | 14m 01s | Concurrent with .98 |
| Build on .98 | 15m 31s | Slower parallel build, including Git update and packaging |
| End of slower build to start of .98 replacement | 5m 25s | Includes .182 replacement, one retry and orchestration. The final successful attempt alone took 16s. |
| Replace application on .98 | 60m 43s | .98 deployment step, including local controller and service checks |
| **Deployment after publication** | **81m 57s** | First preflight to final completion. This is elapsed time, not downtime. |

An additional one-time cost on Fracto-4 preceded the successful push. A concurrent
game edit required isolating the release. Creating new checkouts and installing
dependencies took about 26 minutes. Keep a dedicated release checkout with cached
dependencies, update to the chosen commits and reinstall when the lockfiles,
runtime or platform change. Keep the coordinated push and its normal gate.

## The recurring delay

The coordinator stores step start and finish times in its local workflow journal.
For the last four successful releases the slowest step moved between the .98
build and the .98 replacement. Rows are in local time, newest first.

| Start | .182 build | .98 build | .98 replacement | Deployment |
|---|---:|---:|---:|---:|
| Dec 28 16:11 | 14m 01s | 15m 31s | 60m 43s | 81m 57s |
| Dec 28 13:16 | 17m 10s | 63m 24s | 13m 41s | 82m 48s |
| Dec 27 22:15 | 10m 02s | 46m 15s | 45m 25s | 97m 02s |
| Dec 27 19:27 | 12m 56s | 41m 11s | 16m 08s | 62m 44s |

On .98, the local managed upgrade capture started at 16:36:24. The previous
image export ran from 16:36:30 to 16:37:28. The candidate export ran from
17:29:11 to 17:30:01. **51m 43s elapsed between exports.** Saving the two
images took 1m 48s combined. The AI store archive took 3s. The controller
journal closed at 17:33:23. Removing backups alone cannot fix this delay.

The [listener](../deploy/lab-host/mesh-worker.mjs) calls
[production_release.js](../scripts/production_release.js) for a checked build.
It passes the verified source list to [build_windows_image.js](../scripts/build_windows_image.js),
which sets `FRACTO_PRECHECKED=1`. The [Dockerfile](../Dockerfile) skips the
full test suite on that path. The subsequent managed replacement delegates to
[managed_production.js](../scripts/managed_production.js) and the host-installed
`.fracto-managed/manage-production.mjs`. The latter is outside the checkout.
The Compose replacement path explicitly specifies `--no-build`.
The filter below returned no matches in the .98 capture. The log provides
no confirmation of a second build or test run. The activity during the
51m 43s interval remains unresolved.

For a local diagnostic on the managed host, run this in PowerShell at the
checkout root. It prints matching terms only. Keep raw capture files local.

```powershell
$d=Get-ChildItem .fracto-managed\captures -Directory -Filter managed-upgrade-* | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Select-String -Path (Join-Path $d.FullName operation.log) -Pattern docker\s+build,compose\s+build,check:push,prechecked,production_release,build_windows_image,DONE\s+\d\d+\.\d+s,duration_ms\s+\d\d\d\d\d+,tests\s+\d\d\d+ -AllMatches | ForEach-Object { $_.Matches.Value } | Select-Object -Last 35
```

## Shorter incremental releases

### Implementation in listener 1.19.0

The coordinated release gate stays on Fracto-4. Full releases still build
on both architectures. The build receipt pins the exact local image through
replacement. The managed controller's invocation-only adapter intercepts
recognized direct build requests and checks the candidate payload before
rehearsal or promotion. It preserves the previous image, mount contract,
readiness checks and rollback. Compose continues to use `--no-build`.

For each deployment step, read `steps[].[].result.timings` in the coordinator
status. Values are milliseconds grouped by operation. Child counters under
`child-*` are nested in `managed-upgrade` and may overlap. Do not add them to
the parent. The last eight reported failed attempts are retained on the step
under `attempts` with the issue code, finish time and available counters.
An interrupted process may leave no counters. On the next rollout inspect
the first lab182 attempt and compare lab98's managed duration with
`child-save`, `child-reuse` and readiness. The historical 51-minute delay
cannot be attributed to a specific command from the available logs.

For the measured release the asset server's models and components together
account for 1,878,894,635 bytes. Catalogs include runtime dependencies inside
source folders, even ZIP archives. Keep the files in the image and send them
as a separate, filtered BuildKit input. This reduces uncompressed input to
the main gzip archive from 2,125,576,918 to 246,682,283 bytes (88.4% less).
The initial build still needs the full asset input. In a local scratch
build on Fracto-4, a repeat transfer of a 5 MB fixture fell to 540 bytes
when the context path stayed stable. Actual lab timings are pending.

The Dockerfile prunes production dependencies from installed manifests
and compiles Vite from UI and SDK sources. Catalog checking and knowledge
generation need the complete application source and run separately.
Backend edits no longer invalidate the Vite or prune stages unless they
change the dependency inputs. For browser-only changes use the
[single asset or versioned bundle workflow](../deploy/lab-host/LISTENER.md#live-ui-updates-from-fracto-4).
Container replacement clears these overlays.

### Original recommendations

1. Make the managed handoff consume the exact image ID recorded by the build.
   Keep the retained image, configuration and volumes, readiness check and
   rollback. Record elapsed times for each child operation and report only
   step names and durations through the coordinator. Check the first .182
   attempt separately, since all four deployments retried that step.
2. Reduce the archive sent to Docker. Applying the release ignore rules to the
   tracked files in the seven pinned repositories gives 5,640 files and
   2.126 GB before compression and generated build metadata. The asset server
   accounts for 1.926 GB, including 1.363 GB in 444 files under source folders.
   [The packager](../scripts/docker_build_context.js) reads and gzips the whole
   input for every changed release. Inventory runtime dependencies before
   separating authoring originals from shipped assets. Preserve all runtime
   models, catalogs, credits and required licenses.
3. Separate stable assets and UI build inputs in the Dockerfile. Today a
   broad copy invalidates the UI build and dependency pruning after unrelated
   changes. Verify that a backend-only edit reuses those layers and that a
   UI or bundled SDK edit still rebuilds the UI.
4. Use the [existing UI patch workflow](../deploy/lab-host/LISTENER.md) for
   compatible single-asset edits. For larger UI changes, prefer an atomic
   versioned UI bundle with a manifest, serving old hashed imports until
   clients reload. The current single-file operation cannot safely install
   an arbitrary set of interdependent chunks.
