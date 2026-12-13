# Windows lab deployment

This guide exposes one Fracto UI URL to browsers on a trusted lab network. Nginx
runs on the Windows host and proxies HTTP traffic to Fracto's loopback-only
Docker ports. The lab profile disables application authentication to support
shared feature development. It is not a public deployment profile; keep the
production EC2 configuration and its required OIDC authentication separate.

## Request layout

Lab browsers open `http://<lab-host-ip>:3000/`. Nginx serves as the single LAN
entry point and sends `/api/main/`, `/api/data/`, `/api/asset/`, `/api/tiles/`,
and `/api/admin/` to the matching Fracto services on `127.0.0.1:3001` through
`127.0.0.1:3005`. Other paths go to the UI on `127.0.0.1:3006`. The API
prefixes are removed before forwarding. See
[`nginx/fracto-lab.conf.example`](nginx/fracto-lab.conf.example).

Compose should continue publishing Fracto's ports only on loopback. Nginx can
reach them on the host, while lab clients reach only the proxy port. Fracto's
UI recognizes port `3000` as a proxied deployment and uses same-origin `/api/`
paths, so the browser does not connect directly to the service ports.

## Lab-only environment

In the lab server's ignored root `.env`, set the following values. Replace the
example address with the lab host's stable LAN address:

```dotenv
FRACTO_AUTH_MODE=none
FRACTO_AUTH_REQUIRED=false
FRACTO_ADMIN_READONLY_BYPASS=true
FRACTO_ADMIN_SYNC_LAB_BYPASS=true
FRACTO_UI_ORIGIN=http://10.0.0.98:3000
```

`FRACTO_AUTH_MODE=none` selects bypass mode; no Google OIDC redirect is used.
These settings are for an isolated development lab only. Do not copy them to a
public deployment or commit the lab `.env` file. The GET-view bypass makes the
commits, logs, versions, social, and Reference pages available without sign-in.
Some GET handlers refresh local snapshots or diagnostic files. User lists,
login audit events and unrelated write operations remain protected by their
enabled-admin checks. The separate `FRACTO_ADMIN_SYNC_LAB_BYPASS=true` setting
allows the exact browser table import/export and database/mesh/instrument sync
routes from `FRACTO_UI_ORIGIN` and an optional exact `FRACTO_LAB_SYNC_ORIGIN`.
The additional origin applies only to the explicit lab sync operations under
the existing anonymous lab policy. It does not authorize peer exchange without its
dedicated token, or user management. It is inactive unless auth mode is `none`
and authentication is not required. The read-only bypass alone does not enable
table transfers.

For an installation registered with the managed Windows launcher
(`.fracto-production.json` exists), apply environment changes through its normal
`scripts\cold_boot.bat prod` workflow. Retain the managed container/storage
registration; do not replace it with the plain Compose recreation command below.
Current cold boot applies explicitly declared authentication/lab settings from
resolved Compose to the managed replacement container, overriding stale values
retained by older controllers. Other runtime settings and data mounts are
retained. Preflight logs `Managed authentication settings from resolved Compose`
with only the selected non-secret policy values. Confirm that this includes
`FRACTO_AUTH_MODE=none` and `FRACTO_ADMIN_SYNC_LAB_BYPASS=true`. Shell environment
overrides still take precedence over `.env`, as in normal Docker Compose.

Recreate the application container with the same Compose files and overlays
used by this installation so it receives the updated environment. For the
base Compose file alone, run this from the repository root in PowerShell:

```powershell
docker compose -f .\compose.yaml up -d --force-recreate fracto
```

If this host uses another Compose overlay, include it in the command as well;
do not omit a tile-source or other deployment overlay when recreating the
container.

## Configure Nginx on Windows

1. Copy `deploy/nginx/fracto-lab.conf.example` into the Nginx installation's
   `conf` directory, for example as `conf/fracto-lab.conf`.
2. In the existing `conf/nginx.conf`, add this line inside its `http {}` block
   if it does not already include the lab file:

   ```nginx
   include conf/fracto-lab.conf;
   ```

   Do not create a new `nginx.conf` under the Fracto repository. Nginx uses the
   configuration beneath its own installation directory unless started with
   an explicit prefix or configuration path.

3. From the Nginx installation directory, validate the full configuration:

   ```powershell
   .\nginx.exe -t
   ```

4. If Nginx is not already running, start it from that directory with
   `.\nginx.exe`. If it is running, reload it with
   `.\nginx.exe -s reload`. A reload requires a running Nginx master using
   this installation's configuration.

The example listens on port `3000` on all interfaces. If another application
already uses that port, choose an unused port and update both the Nginx
`listen` directive and `FRACTO_UI_ORIGIN` accordingly. Keep the UI proxy port
different from `3006` and `3106`, which Fracto reserves for direct-port UI
operation.

## Restrict network access

Allow inbound TCP on the proxy port only from the trusted lab subnet. Replace
the example CIDR with the actual subnet used at the site; do not assume every
`10.0.0.x` network uses `/24`.

```powershell
New-NetFirewallRule -DisplayName "Fracto lab Nginx" `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 `
  -RemoteAddress 10.0.0.0/24 -Profile Private
```

Do not create LAN firewall rules for Fracto ports `3001–3007`. Keep the
Windows network profile and allowed remote subnet aligned with the site's
network policy. This HTTP, authentication-bypass profile is intended only for
a trusted, isolated development network.

## Verify access

Check `/api/main/auth/session` after applying the lab configuration. An anonymous
lab session should report `auth_mode: "none"` and `auth_enabled: false`.
`auth_mode: "oidc"` with `auth_enabled: false` allows anonymous application
browsing but still requires a signed-in administrator for table transfers.
That combination therefore produces `401 Authentication required` on
`/api/admin/table-transfer/groups` rather than granting anonymous lab sync access.
If `.env` has the correct lab values but the session still reports `oidc`, run
the latest `scripts\cold_boot.bat prod` to apply the managed authentication
snapshot, then check that preflight logged `FRACTO_AUTH_MODE=none`. A stale shell
override or an older running container can still explain a different effective
value. No changes to table-transfer authorization are needed.

### Published Play background

Deploy the updated asset service, its complete
`components/published/grass-strip/bd9af53adc6de4a1be2b1bf8a789ef99fa5bd6399dcedf35b0db1d5a655caf69/`
directory, and the matching UI build. The UI pins this release in
`GamesPlayGrassRelease.js`. The existing `/api/asset/` Nginx route serves it:

```text
http://LAB-HOST:3000/api/asset/component-runtime/grass-strip/bd9af53adc6de4a1be2b1bf8a789ef99fa5bd6399dcedf35b0db1d5a655caf69/manifest.json
http://LAB-HOST:3000/motions/slow-strip-patrol.json
```

Play loads the component snapshot, calibrated materials and files from this
immutable package. No component-table row, authoring catalog reconciliation or
compatibility API location is required for background playback. A missing package
is a deployment error, not a reason to restore an authoring record. There is no
database/catalog fallback. The optimized package totals about 41 MB; visible
sections load first and nearby sections preload as the camera moves. Files receive
immutable browser caching. Deploy the matching UI's bundled Meshopt decoder with
the compressed release. Editing an authoring scene has no effect
until an accepted revision is published and the consuming UI binding is updated.
See the asset service's `components/README.md` for explicit publication commands.

### Authoring editor routes and records (separate from playback)

Pulling Git repositories does not copy authored component rows between databases.
The component editor needs its saved component, registered material pins and
the UI compatibility proxy routes. These are authoring dependencies only.

Check these URLs through the lab origin (replace `LAB-HOST`):

```text
http://LAB-HOST:3000/motions/slow-strip-patrol.json
http://LAB-HOST:3000/api/component-documents/0bb37175-0459-49bf-b5fc-f918bf090563
http://LAB-HOST:3000/api/environment-catalog/animated-grass/construction
```

An Nginx HTML 404 for the last two indicates an outdated installed proxy profile,
not a missing database table. Compare the installed server block with
`nginx/fracto-lab.conf.example`; preserve the host's other custom configuration.
These locations must be inside the active `server` block, forwarding their full
paths to the UI's transport proxies:

```nginx
location ^~ /api/component-documents {
    client_max_body_size 1m;
    proxy_pass http://127.0.0.1:3006;
}
location ^~ /api/environment-catalog {
    client_max_body_size 128m;
    proxy_request_buffering off;
    proxy_read_timeout 180s;
    proxy_pass http://127.0.0.1:3006;
}
```

Run `nginx.exe -t` from the actual Nginx installation before `nginx.exe -s reload`.
Editing the repository example alone does not change the running proxy.

The direct service route `/api/data/component-documents/ID` distinguishes missing
data from the blocked UI route: JSON `component_not_found` means the component
row is absent; a 503 is a service/database failure and must not be treated as an
empty database. Once the operator authorizes importing the accepted grass base into the editor,
the data-owned command below can restore it through that working route:

```powershell
node servers/fracto-data-server/components/restore_blueprint.js --blueprint grass-strip --endpoint http://LAB-HOST:3000/api/data/component-documents
```

It verifies the checked-in snapshot hash, creates only an absent component with
`expected_revision:0`, and checks exact save/reopen. Existing lab edits are never
overwritten. The destination gets its own revision 1; source revision 17 is not
a globally shared database counter. Variant previews require an explicit rebase
to that destination revision. This command does not change Nginx or material files.

On the Windows host, test the UI and one routed API:

```powershell
curl.exe --noproxy "*" -i http://127.0.0.1:3000/
curl.exe --noproxy "*" -i http://127.0.0.1:3000/api/admin/ports
```

The first request should return the UI HTML. The second should return the
runtime port map as JSON. Then, from a different lab computer, test the proxy
port and open the same address in a browser:

```powershell
Test-NetConnection 10.0.0.98 -Port 3000
```

Use `http://10.0.0.98:3000/` in the browser, replacing the IP with the host's
stable LAN address. If the host-local requests pass but the remote test fails,
check the Windows Firewall rule, the active network profile, and the lab
subnet. If `curl` reports connection refused on the host, verify that Nginx is
running and that no other server block has conflicting listeners.

## Production separation

The lab HTTP listener and bypass settings must remain confined to the lab
network. Public deployments use their own HTTPS proxy, OIDC credentials,
callback URI, secure cookies, and `FRACTO_AUTH_REQUIRED=true`; see
[`README.md`](README.md) for the production EC2 procedure. Google sign-in on a
non-localhost address requires HTTPS and a registered hostname, so re-enabling
OIDC for browsers on the lab LAN requires a separate hostname and TLS setup.

## Repair the Server Awareness origin

On .182 or .98 run `node scripts/mesh_lab.js origin` in the workspace root.
It detects the host and sets FRACTO_LAB_SYNC_ORIGIN to that machine's own
private port 3000 proxy address. It backs up the local .env and leaves the
primary UI origin, login policy, assignments and peer credentials intact.
To also correct the browser worker address, supply this host's actual HTTPS
origin, for example `node scripts/mesh_lab.js origin https://tiles98.lab.example`.
The full configure command below sets both addresses automatically.

Reload the environment with the installed launcher. Managed hosts use
`scripts\cold_boot.bat prod`. Check that the preflight reports the expected
origins. Use the LAN proxy for Server Awareness and the primary HTTPS UI
for browser workers. To revoke the additional origin on a managed host,
explicitly set FRACTO_LAB_SYNC_ORIGIN to an empty string and recreate.
Only trust a private listener protected by the lab network restrictions.

## Four browser workers per physical lab host

This procedure is for the isolated .98 and .182 installations only. Run commands
from the workspace root. Keep the previous partner FRACTO-4 available until the
handoff finishes. Pause automation, drain queues, check that no persisted job
will resume at startup, and leave sharing off. Protect the .env and backup files.
Preserve local changes before updating all repositories to matching main revisions.

### Browser and network prerequisites

Provide a different trusted HTTPS reverse proxy origin on each host. The sample
names below are placeholders. Both the browser machines and the host running
verification must resolve the names to the correct server and trust the certificate
chain. Use a certificate covering each DNS name. For example, add the following
to each host's existing private lab Nginx server block, substituting its paths and
name and replacing the existing server_name directive. Keep the current API
locations, upload limits, and LAN listener on port 3000.

```nginx
listen 443 ssl;
server_name tiles98.lab.example;
ssl_certificate     C:/nginx/certs/tiles98-chain.pem;
ssl_certificate_key C:/nginx/certs/tiles98-key.pem;
```

Test Nginx configuration before reloading. Restrict access to the isolated lab.
HTTPS authenticates the server. The lab bypass grants access to trusted clients
without individual logins. The helper retains the existing private HTTP transport
for server-to-server traffic on port 3000, including sync credentials. Restrict that
listener to trusted hosts on an isolated network. Do not expose it publicly.
For a private CA, supply its PEM bundle to Node via NODE_EXTRA_CA_CERTS before
running verification. Keep TLS validation enabled.

### Manual setup

1. Update both installations. On each host run the matching command below. Use a
   password manager to generate one random 32-byte secret encoded as 64 hexadecimal
   characters. Enter that same value at both hidden prompts. Use a fresh secret
   for this pair and keep it out of chat, command arguments and source control.
   The helper detects the local IP, backs up the root .env next to it, and edits
   only the local configuration. It does not change Nginx or start services.

```powershell
# On 10.0.0.98
node scripts/mesh_lab.js configure https://tiles98.lab.example
# On 10.0.0.182
node scripts/mesh_lab.js configure https://tiles182.lab.example
```

2. The helper sets FRACTO_UI_ORIGIN to that host's exact HTTPS origin, enables
   FRACTO_MESH_PRODUCTION, FRACTO_MESH_LAB_BYPASS and FRACTO_ADMIN_SYNC_LAB_BYPASS,
   sets FRACTO_MESH_BROWSER_LIMIT to 4 and uses the isolated lab's none/false
   auth mode. FRACTO_MESH_LAB_PEER selects the other host's existing-style
   http://IP:3000 key in FRACTO_DATABASE_SYNC_PEERS. Its endpoint ends in
   /api/admin. Keep the old .194 entries and internal service tokens. The managed
   launcher merges only the selected peer and rejects conflicting credentials.
   Check for shell overrides. Do not enable automatic sharing through the environment.
3. Restart both hosts manually through the installed workflow described above
   (managed Windows installations use `scripts\cold_boot.bat prod`). On **both**
   hosts run `node scripts/mesh_lab.js verify`. It checks the local HTTPS route,
   browser eligibility, four slots, and idle reciprocal sharing via the peer API.
   Check that the UI loads without certificate warnings from each client machine.
4. Only after both checks pass, run `node scripts/mesh_lab.js pair` **on .98 only**.
   This pauses .98 in its old division, preserves FRACTO-4's level 11, releases
   .98 locally and assigns level 12 to .98 and level 13 to .182. FRACTO-4 retains
   its old partner reference. Its previous division cannot be edited while .98
   is paired elsewhere. If interrupted, inspect both assignments and pending
   states before retrying. A released host stays paused. Never delete the inventory
   to clear an assignment.
5. Verify levels under Server Awareness. Leave sharing disabled until the baseline.
   Open Mesh Transforms → Client mode on four client machines per server, using
   each server's exact HTTPS origin. Confirm four distinct active leases under
   load. Only enable bidirectional sharing for the selected pair during the test.

For rollback, pause producers, drain healthy queues, and disable sharing on both
ends. Restore the protected .env backups and use the original startup workflow.
Managed settings are retained when omitted, so explicitly set FRACTO_MESH_PRODUCTION
and FRACTO_MESH_LAB_BYPASS to false to turn them off on managed hosts. Restore
the previous UI origin and browser limit explicitly. Environment rollback does
not undo durable assignments or remove trusted entries from retained containers.
