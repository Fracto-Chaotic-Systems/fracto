# Server configuration

The Servers page has a **config** tab. Select **This server** to change the
installation serving this browser. An aliased local address directs you back to
This server. Remote selections are read-only and offer a link to that server.

## Access

An enabled administrator can use the editor from the configured
`FRACTO_UI_ORIGIN`. The sync/read-only lab bypasses do not grant configuration
access. With authentication disabled (`FRACTO_AUTH_MODE=none` and authentication
not required), pair a browser once from that host's checkout:

```powershell
node scripts/server_config.js pair
# Development installation:
node scripts/server_config.js pair --dev
```

Enter the displayed code in the tab. It expires in ten minutes and works once;
the HttpOnly, SameSite=Strict editor cookie expires after eight hours. Pairing
requires host access, and does not grant access to another server. An anonymous
browser cannot issue itself a code. Existing paired grants are ignored when
authentication is required. Generate a new code to pair another browser.

Secret replacement requires HTTPS or a loopback browser origin. HTTP lab
connections can still correct non-secret flags. Secrets are never returned,
including in service snapshots, validation errors, operation responses or build
metadata. Unknown settings are masked conservatively until registered.

## Inventory and editing

The inventory includes the root environment, private snapshots from each running
service, and registered settings which are unset. Expand **Running services** to
see differences between processes. Vite's resolved environment is included in
development; static UI builds carry redacted build metadata. An unavailable
service is reported explicitly instead of being represented as healthy/current.

The table distinguishes active values, saved values, defaults, and their source.
Optional unset values show their defaults. Invalid bounds, strict booleans,
enums, URLs/origins, JSON and authentication/lab-worker dependencies are flagged.
Unregistered application settings allow bounded literal strings and explicitly
state that full validation is unavailable. OS values, generated credentials,
ports, mounts, and image-build settings are read-only. Peer membership and mesh
level assignment stay in their existing coordinated UI workflows.

Choose **Set override**, **Use deployment value**, or **Remove variable**. The
last two are distinct: reset removes the override; remove explicitly suppresses
the deployment variable. Validate the draft, review it, then save. Existing
unrelated configuration errors do not prevent correcting one setting, but a
change cannot introduce an error or bypass a dependent requirement.

Overrides are stored by the root platform in
`/var/lib/fracto/configuration/configuration.sqlite`, on a dedicated persistent
named volume (separate production and development stores). They take precedence
over deployment environment settings when the application starts, before root
constants, authentication and child services load. No service database or
`.env` file is rewritten. Back up this volume as confidential installation data;
it contains saved secrets and hashed editor grants. Do not put it in an image or
source control. Native startup defaults to `runtime/configuration`, or accepts
`FRACTO_CONFIGURATION_DIR` from the launch environment.

Saves require the installation ID, boot ID, current revision, an editor-specific
CSRF token and an idempotency key. Concurrent/stale edits return 409. Operation
records contain names/outcomes, never values. Interrupted application leaves the
desired settings saved and pending; refresh, then retry live application or
restart. A corrupt or newly protected saved override fails startup rather than
silently reverting policy.

## Live changes and restarts

Supported live handlers currently include the public server name,
`FRACTO_CONFIG_PEER_READ`, `FRACTO_MESH_LAB_BYPASS`, and
`FRACTO_ADMIN_SYNC_LAB_BYPASS`. Each consuming owner must advertise a handler and
acknowledge its effective value. Partial/failed application stays pending and is
reported; saving alone never claims that a running service changed.

Mesh production, authentication, browser-worker limits and other startup settings
require an application restart. Saving does not restart a server automatically.
The tab shows the requirement and this host command:

```powershell
node scripts/server_config.js restart
# Development installation:
node scripts/server_config.js restart --dev
```

The helper verifies the registered production container (or exactly one Compose
container) and restarts that container with its existing image and volumes. It
does not rebuild or recreate it. Refresh afterward to verify active values and
service health. Restarting reloads saved overrides even if Docker's original
`Config.Env` still contains old deployment defaults. Existing mesh level policy
continues to pause production until membership and non-overlap checks succeed.

Ports/mounts require deployment changes; `VITE_*` settings require an image/UI
rebuild. They are explicitly read-only here, since a runtime override cannot
change host port bindings, mounts or already-built browser assets. The web
application gets no Docker socket or shell/restart privileges.

## Remote inspection

On a target server, enable `FRACTO_CONFIG_PEER_READ` locally to allow redacted
inspection by current mesh members. It defaults to false and applies live. The
source browser must independently have local configuration access. The source
admin service selects a current configured member; the target verifies existing
peer credentials and endpoint identity, including shared-credential challenges.
Neither caller-supplied endpoints nor arbitrary proxy paths are accepted.
There is no peer write endpoint. Older peers or disabled/unavailable inspection
show an error and the **Open this server to edit** link.

## HTTP contracts (version 1)

All JSON responses are `no-store`. Public paths below are under the main service
`/server-config`; normal deployment proxies expose them under `/api/main`.

| Method/path | Contract |
| --- | --- |
| GET `/status` | Authorized redacted inventory, installation/boot/revision, local CSRF token, active/saved/default sources, scopes and capabilities. Same-origin GETs may use Referer when Origin is absent. |
| POST `/pair` | Exact local Origin; one-use code; rate limited; sets editor cookie. No inventory or secrets in response. |
| POST `/validate` | Local Origin + editor + CSRF; identity/revision and 1–100 `{name,action,value?}` changes. Returns field issue codes without values. |
| POST `/save` | Same checks and patch; `request_id` and optional `apply_live` (default true). Persists desired state before applying supported live handlers. Repeated identical request IDs return their recorded outcome; reuse for another patch is 409. |
| POST `/apply` | Same checks and identity/revision; retry supported live application of saved overrides. Unsupported settings stay restart-required. |
| GET `/operations/:id` | Authorized redacted save outcome, or 404. |

Validation failures are 422, invalid requests 400, access failures 401/403,
stale identities/revisions/in-progress operations 409, unavailable services 503.
Bodies are bounded to 128 KiB. CSRF tokens are in `X-Fracto-Config-CSRF` and are
bound to the editor and boot. Values are literal strings; `unset` deletes the
environment key and `reset` returns to the deployment layer.

Root-private `/internal/server-config/{pair-code,check-access,remote-status}`
accepts POST only, loopback connections, and `X-Fracto-Service-Token`. The peer
transport is POST `/mesh-sync/peer/level-policy/configuration/status` on admin;
the local UI orchestration route is POST admin `/server-config/remote` with a
current member's `server_url`. Both paths only read. No root implementation
imports service code or accesses service-owned application storage.

Each child has its own ephemeral loopback configuration adapter, launched via
the SDK preload, authenticated by a separate random per-child token. Its bounded
POST `/snapshot` and `/apply` contracts use protocol/instance IDs, 3-second root
timeouts and explicit handler acknowledgments. No private adapter port is
published. The UI child still never receives the root internal service token.
The launcher accepts runtime credentials only when their service ID matches the
selected service; standalone launches discard inherited adapter credentials.
Only an explicit supervisor preload in the service's main thread starts an
adapter. SDK imports in diagnostic tools and inherited worker preloads do not
create extra listeners or replace the service's runtime announcement.

## Upgrade and verification

Upgrade each host through its normal cold-boot workflow once to install the new
UI, SDK and service handlers. Compose creates the persistent configuration store;
the managed configuration-mount adapter adds that exact declared named volume,
preserves it on upgrades, and refuses a replacement identity. AI-only rehearsal
uses a disposable scratch configuration directory and cannot edit the live
store. Existing effective settings are unchanged until the first UI save.

Run `npm run test:server-config` for the focused HTTP, UI, validation, persistence,
secret-masking, live-acknowledgment and mount checks. The default test command
also includes the new configuration tests; `npm run check` enforces dependency
boundaries, syntax and migration validation before the full suite.
