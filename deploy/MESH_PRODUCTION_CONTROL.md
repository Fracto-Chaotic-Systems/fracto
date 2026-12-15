# Repair and central control of lab mesh production

## Current failure and immediate repair

Level ownership is healthy: `.194` owns 11, `.98` owns 12 and `.182` owns 13.
The production endpoints nevertheless report `.98` disabled and `.182` enabled
but without an authorized worker. These are independently enforced settings:

- Tiles constructs its production engine only when the running process has
  `FRACTO_MESH_PRODUCTION=true`. Editing a file or restarting a retained container
  does not establish that the new value reached that process.
- Anonymous worker access additionally requires mesh lab opt-in, the existing
  anonymous admin lab policy, explicit `FRACTO_AUTH_REQUIRED=false`, a nonzero
  browser limit, the exact configured UI origin and a valid worker identifier.
  `allowed:false` alone does not identify which prerequisite failed. The public
  URL and the configured worker origin can differ.

`scripts/repair_mesh_production.js` inspects the actual registered/Compose
container, compares its policy process to the public endpoint, reports only
allowlisted non-secret settings, and prepares the required production/lab flags.
It preserves the existing worker origin and refuses authenticated installations,
changed origins, drained workers, unverified membership, overlaps, remote Docker
contexts, wrong host machines and mismatched image tags.

From each host's existing Fracto checkout, pull the root repository, then run:

```powershell
# On .98
node scripts/repair_mesh_production.js --server http://10.0.0.98:3000 --apply

# On .182
node scripts/repair_mesh_production.js --server http://10.0.0.182:3000 --apply
```

Omit `--apply` for a report without changes. Apply backs up `.env`, normalizes
only the existing anonymous lab policy and mesh flags, and explicitly passes
them through Compose resolution even if the host shell retained stale values.
It uses the installed managed replacement workflow or recreates the production
Compose service with the existing immutable image. It does not rebuild the
application or regenerate the tile index. Existing volumes, credentials and
level assignments are retained. If the image tag differs from the running image,
finish the normal software upgrade first; the repair never retags an image.

Success requires that the registered container loaded the requested flags and
the public API reaches its exact policy boot identity, retains its server ID and
membership, reports the assigned active level, and permits the worker using the
reported `worker_origin`. Startup verification waits up to four minutes. A failed
verification returns nonzero and never claims that configuration is fixed. The
report does not prove mesh computation; production counters and job levels must
still be sampled after starting a worker. The local operator client currently
provides automation discovery; the API design below moves that loop to the owner.

The managed launch adapter supplies the validated policy contract before checking
whether an existing image can be reused. This fixes the older updater's early
"Built image is already active" return, which otherwise skipped an environment-only
repair. A matching image with different requested policy must still be replaced.
Policy values are also used for candidate payload construction; only validated
non-secret settings enter the temporary invocation copy. Peer secrets stay in
their existing payload reconciliation path. Rollback retains captured policy.

This command is a one-time host operation because the currently deployed APIs
cannot change process startup configuration. A general remote shell or a
credential-bearing configuration editor should not be added to mesh peer APIs.

## Proposed production control API

Status: investigated and specified; the following runtime APIs are not yet
implemented. They require one software upgrade before they can replace the host
repair procedure. Level editing remains restricted to the edited server's own UI.

### Ownership and persistence

Tiles owns a SQLite `mesh-production-control` record with a CAS revision,
`enabled`, `automation_enabled` and explicit browser-worker policy. Environment
values seed an absent record once. Afterwards persisted operator intent survives
container replacement, as level and UI-managed membership settings already do.
The production engine can be created dormant and enabled without restarting.
An explicit deployment kill switch, if supplied, is reported and cannot be
overridden by an API call.

Native automation discovery runs in the tiles owner. It schedules only levels
permitted by the verified level policy and its existing target queue; no browser
or workstation controller must remain connected. Enabling server computation
does not grant anonymous browser access. Authenticated browser operators and
explicit anonymous lab access remain separate, auditable permissions.

### Contracts

All endpoints below are versioned production-control protocol 1, accept bounded
JSON and fixed actions, and return structured reason codes. No endpoint accepts
arbitrary URLs, file paths, shell commands, environment names or peer credentials.

| Endpoint on admin | Input and outcome |
| --- | --- |
| `POST /mesh-production/status` | `{}`; local effective settings, their sources, capability/version, server and boot IDs, membership and policy revisions, worker authorization reasons, target/job levels and progress counters. Authenticated/explicit lab operator view; no raw environment or secrets. |
| `POST /mesh-production/control` | `{request_id, expected_revision, membership_revision, action}`; action is `enable`, `pause`, `resume`, `start_automation` or `stop_automation`. Idempotent, journaled owner operation with a CAS revision. |
| `POST /mesh-production/fleet/status` | Known member IDs; aggregate per-member capabilities, settings, reasons and progress through canonical configured connections. A missing/older peer is reported explicitly. |
| `POST /mesh-production/fleet/control` | Known member IDs plus a fixed action and revisions; produce per-server results and durable operation IDs. Never report whole-fleet success for a partial operation. |
| `GET /mesh-production/operations/:id` | Redacted durable operation state for recovery and audit. |

Admin orchestrates through private tiles-owner endpoints and bounded fixed peer
production routes. SDK owns schemas and reason-code contracts, with no storage.
UI owns presentation. Owner mutations serialize with existing inventory/production
operations; they never write another service's files or manipulate containers.

Worker diagnostics distinguish disabled production, explicit kill switch,
ownership hold, pending membership, no assigned levels, operator denial, missing
lab opt-in, origin mismatch, invalid client ID, zero worker slots and an inactive
automation queue. Authorized views show the expected origin. Separate container
versus public boot identities identify stale proxy routing rather than suggesting
another rebuild or credential rotation.

### Authorization and overlap protection

Local mutations use the existing administrator or explicit isolated-lab operator
authorization with an exact trusted installation origin. Remote production
control additionally needs a locally granted, revocable production-only fleet
delegation. General database sync credentials and legacy shared lab secrets alone
must not confer remote control. Bind delegation to member ID, canonical endpoint,
membership epoch, allowed actions and expiry; verify endpoint identity before use.

Fleet control cannot edit levels, membership, authentication mode, trusted origins
or browser access permissions. Those are distinct owner-local decisions. It may
request computation only after checking a consistent membership epoch, unique
identities and disjoint assignments across the group. Every owner independently
rechecks its own policy before accepting claims and publishing results. No timeout
releases ownership or activates an unavailable server's levels.

Pause stops new claims and discovery while allowing an already authorized publish
to finish. Leases remain bounded and interrupted work is recovered through the
existing journal. Retry ambiguous calls using the same operation ID; an unknown
outcome is not an abort. Audit records include actor, target, action, revision and
outcome, excluding credentials and source payloads.

### UI and rollout

Add a fleet production panel to Server Awareness with enable/pause/resume and
automation controls, explicit blockers, and progressing per-level counters.
Keep level editors local-only. A read-only connection should not appear to have
control permission. Unsupported API capabilities show a software-upgrade step,
not an authentication failure.

Implement diagnostics first, then persisted owner control/native discovery, then
explicit fleet delegation and aggregate UI actions. Validate restart persistence,
stale revisions, unauthorized callers, repeated/ambiguous operations, pause during
publication, changed identities, offline/older members, partial fleet outcomes
and overlapping-level rejection using isolated HTTP owner fixtures. Keep build
tests bounded with cleanup and diagnostics suited to slow lab machines.
