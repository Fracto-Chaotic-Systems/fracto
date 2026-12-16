# Servers page: local configuration tab

Status: design reference. The implemented first version and its precise access,
capability and restart contracts are documented in [SERVER_CONFIGURATION.md](SERVER_CONFIGURATION.md).
Build/mount/port settings remain deployment-managed rather than accepting
runtime edits that cannot take effect. It builds on the existing Servers page and
[mesh production control investigation](MESH_PRODUCTION_CONTROL.md).

## Intended behavior

Add a tab labelled **config** for the selected server. It lists all observed
environment variable names and the application's registered settings, including
registered variables that are currently unset. It identifies invalid settings,
explains their effect, and supports correcting application settings through the
UI when the selected server is the installation serving the browser.

Remote selections show authorized, redacted, read-only configuration. They offer
an **Open this server to edit** link. There is no remote configuration-write API,
including for trusted mesh peers. Recognized aliases of this installation direct
the user to **This server** rather than creating a second editor.

## 1. Define the configuration catalog and inventory

Create SDK contracts for versioned descriptors, redacted snapshots, validation
issues, patches and apply results. Each service declares its own configuration
descriptors through a package-manifest resource; root orchestration reads these
declarations without importing service implementations. Complex domain validation
remains behind the owning service's private API.

Each descriptor specifies:

- Name, description, owner and consuming services; category and search terms.
- Type: strict boolean, integer/number, enum, text, URL/origin, path or structured
  JSON; default, required/conditional-required rules, units, bounds and choices.
- Cross-field dependencies, conflicts and any required explicit declaration.
- Sensitivity, edit permission, deployment locks and persistence destination.
- Application capability: live handler, named service restart, whole-app restart,
  container recreation, image rebuild, bootstrap-only or read-only.

Build snapshots from the supervisor's startup environment, authorized private
service snapshots and the persistent desired configuration. Report per-service
differences rather than assuming every child has the supervisor's exact values.
The current supervisor deliberately removes its internal token from the UI child;
that distinction must remain visible as a protected scope difference.

The inventory is the union of observed names and registered unset settings:

- Supported application settings get typed editors and full validation.
- Optional unset settings show their effective default; absence is not an error
  when the owner accepts that default.
- Required missing settings are errors. Feature-dependent requirements are
  evaluated against that feature's intended state.
- Unknown application variables show **Unregistered / validation unavailable**.
  If application policy permits editing them, accept bounded literal strings and
  classify them conservatively as restart-required. Do not invent bounds or
  promise live application.
- Platform-managed variables and generated values, such as the internal service
  token, remain listed but read-only with an explanation. Arbitrary OS or runtime
  injection controls such as `PATH` and `NODE_OPTIONS` are not general UI editors.
- Bootstrap variables superseded by persisted domain settings show that source
  and link to the owning panel. In particular, the generic editor must not bypass
  mesh membership or server-level assignment transactions.

Seed the catalog with all existing documented and code-consumed application keys,
not just the mesh flags. Inventory static references and dynamic configuration
loaders, then reconcile them with actual runtime snapshots. Require new settings
to declare descriptors as part of their owning service's normal change process.

## 2. Make sources and effective state explicit

For each setting, distinguish:

| State | Meaning |
| --- | --- |
| Startup environment | Value received when the process was launched. |
| Active value | Value the consuming service currently uses, with its applied revision. |
| Saved desired value | Durable operator choice, possibly awaiting application. |
| Source | UI override, deployment environment, image default, owner setting or generated value. |
| Validation | Valid, optional/defaulted, missing, invalid type, out of bounds, conflicting or unregistered. |
| Application status | Applied, pending live application, service restart required, server restart required, container recreation required, image rebuild required or failed. |

Root owns a durable configuration override store on a dedicated persistent
configuration mount, with schema/config revisions, operation records and a
stable installation ID. Existing owner application databases remain untouched.
The store must survive both Compose and managed container replacement.

Define precedence explicitly: deployment-locked fields cannot be overridden;
ordinary registered settings use saved UI overrides before startup values and
defaults. Owner-persisted domain settings retain their own authority and APIs.
Load overrides before importing or launching services that read configuration.

Do not infer host `.env` contents from a container's `process.env`. When a host
configuration source is unavailable, label it unavailable. The installed launcher
or host bridge can supply verified, redacted source metadata and reconcile saved
overrides into replacement-container settings. Avoid dual independent stores
whose values silently overwrite one another.

## 3. Enforce editing on the connected installation

Reuse the Servers page's local/remote presentation, but authorize every mutation
again on the server. Never accept a client-supplied `is_local` flag as permission.

- Editing is automatic for the existing explicit anonymous lab sync policy,
  without browser pairing. Outside lab mode it requires an enabled administrator.
  Authentication enabled/required always disables automatic lab access.
- Bind the editor session/CSRF capability to the installation ID, current boot,
  authenticated actor and trusted installation origin/base path.
- The mutation endpoint always edits its own installation. Requests include its
  expected installation ID and configuration revision; arbitrary target URLs,
  server selectors and forwarded remote-write requests are rejected.
- Verified current mesh peers can inspect redacted configuration automatically
  in explicit anonymous lab mode. Authenticated deployments retain source
  administrator authorization and target opt-in for remote inspection.
  Unsupported or unauthorized inspection shows a clear access/upgrade state.
- Peer configuration endpoints, if introduced, support redacted reads only.
  Network aliases, browser UI state and a forged origin cannot turn a remote
  inspection request into an authorized configuration mutation.

Keep raw secrets out of ordinary snapshots, remote responses, logs, audit diffs,
clipboard exports and browser persistence. List their names and set/missing
status, with write-only **Replace** and validated **Clear** actions locally.
Mask nested credentials inside JSON variables as well as obvious password/token
keys. Treat unclassified values conservatively until their sensitivity is known.
An unchanged secret is omitted from the patch; a masking placeholder must never
be saved as its replacement. Outside lab mode, secret replacements require HTTPS or loopback transport.
The explicitly configured HTTP lab UIs permit write-only replacements. Saved
credentials remain in the root-owned configuration store.

## 4. Validate before saving and before application

Share basic type/schema rules through the SDK. Services provide private,
side-effect-free validation for their own cross-field or operational requirements.
Client validation helps editing; server validation is authoritative.

Examples include strict boolean spelling, positive timeouts, legal and distinct
service ports, valid URLs/origins, valid JSON shape, writable/available paths when
the owner can check them, and `FRACTO_MESH_BROWSER_LIMIT` in the existing 0–8 range.
Zero worker slots is valid configuration but blocks browser work; explain that
effect instead of labelling the number out of bounds.

For mesh production, explain the specific failed prerequisite: production disabled,
missing lab opt-in, authentication-mode conflict, a required explicit false value,
origin mismatch, zero slots, ownership hold or pending membership. A generic
`allowed:false` message is insufficient. A valid configured origin different from
the browser's current alias should show the expected origin and an open-server
link, rather than silently relaxing its policy.

Reject an invalid batch before changing desired state. Preview dependencies and
the application plan. Use compare-and-swap revisions to prevent two tabs from
overwriting each other's changes. Changing authentication, origins, ports or
other access-affecting settings must show the resulting access/reconnection
impact before application.

## 5. Apply live changes only through supported owner capabilities

Do not mark a setting applied merely because the UI saved it or root changed a
`process.env` entry. Imported constants, initialized clients and existing child
processes may still use the old value.

| Classification | Application behavior |
| --- | --- |
| Live | Call the owning service's validated, idempotent configuration handler; wait for its effective revision/value acknowledgement. |
| Service restart | Persist desired state and identify the affected services. The supervisor may restart only its declared children through a fixed operation after the operator requests it. |
| Whole-app restart | Show **Saved — server restart required**, affected services and pending values. Verify state after the new boot. |
| Container recreation | Reconcile desired environment into the registered replacement payload. A process/container restart with unchanged Docker environment is insufficient. |
| Build-time | Show **Image rebuild/redeployment required**, including affected `VITE_*` settings where applicable. A runtime restart cannot substitute for a frontend rebuild. |
| Read-only / bootstrap-only | Explain the owner or deployment workflow that controls the value. |

Audit existing consumers before marking any field live. Initially classify
unsupported handlers as restart/redeploy-required. For example, today's mesh
production engine is conditionally constructed at startup; live enablement needs
the dormant-engine/runtime API work specified in the production-control proposal.

Validated desired configuration is persisted atomically. Runtime application across
services has per-owner acknowledgements and durable operation state. A partial
failure leaves explicit pending/failed entries and is retried idempotently; the UI
must not claim that every field was applied. Secret versions use opaque IDs for
comparison and audit, never exposed hashes of low-entropy secret values.

The root supervisor can manage its own children. Docker/container replacement
needs the existing installed host controller or a narrowly scoped authenticated
local bridge accepting a fixed configuration revision and named action. Do not
give the web application a general shell, unrestricted Docker socket or arbitrary
filesystem editor. If that bridge is unavailable, save pending settings and state
the exact supported restart/redeploy step instead of presenting an inert button.

Extend the managed same-image reuse check to consider the complete relevant
desired configuration, not image identity alone. Both managed and ordinary
Compose paths must apply the same precedence and verify the effective result
through the public route and intended installation/boot identity. Preserve existing
volumes, source data, credentials and mesh ownership. Drain/recover active work
through its owner before an approved restart; do not silently interrupt jobs on Save.

## 6. Add the config tab and API contracts

UI changes belong to `fracto-ui`:

- Add `config: "config"` to `SERVER_TAB_TEXT`, preserving tab keyboard behavior.
- Add `AdminServerConfig` to `AdminServers` panels using its existing local/remote
  selection. Keep all edits bound to the current installation's backend.
- Show name, active value, saved value, source, validation status and application
  status. Use service/category groups, search, issue filters and missing/defaulted
  views to keep a large inventory manageable.
- Use typed controls, inline explanations and a reviewable changes preview.
  Display **Apply now**, **Save pending changes**, **Discard edits** and **Reload**
  according to the plan returned by the server. Surface durable pending settings
  again after page refresh and restart.
- Remote views have no editable inputs or save/apply/restart controls. Provide
  **Open this server to edit**. Unsupported peers show their capability status.
- Register text in `AdminText`; keep styling centralized, keyboard accessible and
  consistent with the current server tabs. Clear unsaved sensitive input on exit.

Suggested browser-facing contracts, with versioned bounded JSON:

| Endpoint | Contract |
| --- | --- |
| `POST /server-config/status` | `{}`; redacted catalog, observed variables, desired/effective revisions, issues, permissions and capabilities for this installation. |
| `POST /server-config/validate` | `{server_id, expected_revision, changes}`; normalized preview, owner validation results and application/restart plan, without persistence. |
| `POST /server-config/save` | `{server_id, expected_revision, request_id, changes}`; persist validated desired state and return an operation/application plan. |
| `POST /server-config/apply` | `{server_id, request_id, configuration_revision, plan_id}`; apply only the validated named capabilities; return per-owner results and pending restart/rebuild reasons. |
| `GET /server-config/operations/:id` | Redacted durable outcome for polling and recovery. |

Admin supplies authorization and presentation-facing orchestration; root owns
environment/deployment persistence and supervisor operations; each service owns
its runtime validation/application. Interactions use fixed private APIs with
internal service authorization. SDK owns shared contracts and validation helpers.
The UI and admin service do not import root/service implementations or write their
files. Root reads service configuration declarations as metadata, not code.

There is no `server_url` parameter on mutation routes and no fleet configuration
write endpoint. The earlier production-only fleet-control proposal remains a
separate scoped feature; it cannot be used to edit environment/auth settings.

## 7. Deliver in phases and verify

1. **Catalog and inventory:** audit consumers, classify sensitivity and application
   behavior, define schemas, stable installation identity, redacted private snapshots
   and source attribution. Deliver accurate local diagnostics first.
2. **Persistence and validation:** add the protected desired-state store, revisions,
   owner validators, preview/save APIs, audit metadata and restart/rebuild planning.
3. **UI:** add the tab, filters, typed local editor, remote read-only behavior,
   secret replacement controls and refresh-safe pending state.
4. **Application:** implement proven live handlers first, then named supervisor
   restarts and the installed host-controller/bridge integration. Update both
   Compose and managed replacement workflows and build-time propagation.
5. **Rollout:** perform one software upgrade on each server, seed existing effective
   settings without changing them, and verify `.194`, `.98` and `.182` through their
   own browser connections. Subsequent supported corrections use the UI.

Acceptance tests must cover:

- Every observed variable is represented and every registered required missing
  variable is flagged; optional defaults and unknown settings are distinguished.
- Bounds, types, cross-field validation and owner errors are consistent between
  preview and save. Sensitive values never appear in responses, logs or exports.
- Local selection permits authorized editing; remote selection, aliases, crafted
  write requests, foreign origins and wrong installation/boot IDs cannot bypass
  the connected-server restriction.
- Live handlers actually change effective behavior and acknowledge revisions.
  Unsupported or failed live application remains pending with the correct reason.
- Desired settings, secrets and audit revisions survive refresh/restart; stale
  editors cannot overwrite a newer revision. Interrupted operations are recoverable.
- Service restart, container recreation and build-required changes have correct
  distinct outcomes. Same-image environment changes are applied and verified.
- Mesh production/worker diagnostics explain the existing lab failures, while
  membership, assigned levels and overlap prevention remain under their owners.
- An upgraded server can display an older peer's capability limitation without
  inventing validation results or enabling remote writes.

Use isolated owner HTTP fixtures for service interactions, meaningful UI behavior
tests, deployment payload tests and the repository's zero-violation dependency
check. Scale test deadlines and cleanup for the lab's slow image builders.
