# Shared SDK utilities

`Cors.js` provides the common Express-compatible CORS middleware. Responses use
one serialized HTTP(S) origin with `Access-Control-Allow-Credentials: true` for
the configured UI or explicitly enabled `FRACTO_ALLOW_CORS_ALL`; other requests
use `*` without credentials. Malformed/multiple origins and opaque `null` are
never reflected with credential permission. Configured origin URLs normalize
host casing, default ports and the optional trailing slash. Methods, request
headers and exposed headers use validated explicit HTTP token lists; asset
consumers retain their PATCH/range profile and data retains its narrower list.
`public_cors_response()` clears inherited credential permission when public
health routes set wildcard access. This does not authorize API operations or
change mutation-origin checks. A consumer may supply an `additional_origins()`
callback for a bounded, feature-specific allowlist evaluated on each request.
The default is empty; declaring a lab alias alone does not affect other services.
See the Fetch standard's CORS protocol.

Consumers use these modules through exported `@fracto/sdk/utils/*.js` subpaths.
The SDK does not import a root/server implementation or own application data.

`AuthRequestOrigin.js` checks mutating request origins against the configured UI.
`ServiceAuthorization.js` provides common internal-token headers/verification and
enabled-user authorization using the root's documented `/auth/session` endpoint.
It preserves the existing authorization policy and bounded session-lookup timeout;
moving it here does not expand any API's personal-data authorization.
The root's old utility modules are compatibility exports through the npm package.

Other utilities in this directory provide shared file/stream algorithms; callers
own their input paths, storage lifecycle and service-specific policies.

`SyncPeers.js` resolves configured synchronization peers and authenticates
pair tokens. Its optional replication selector accepts only keys already
present in that map. The selection supplies initial defaults for peers with
no saved local policy. Authentication reports all keys matching the supplied
token so the admin service can disambiguate shared lab credentials.

`SyncPeers.mesh_level_peers()` resolves the explicit `FRACTO_MESH_LEVEL_PEERS` selection from the existing trusted registry. Missing configuration retains the full-registry default; invalid, duplicate or unknown selections fail closed. It does not select members by health or change database/replication peers.
