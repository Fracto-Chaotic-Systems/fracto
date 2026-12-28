# nginx examples

The block transport under `/api/tiles/mesh-work/blocks/v1/` streams pages and
uploads to the existing tiles worker routes. The 17 MiB proxy ceiling leaves
room for one maximum-size mesh plus framing. Tiles-server enforces tighter
group, control, frame and decoded limits. The prior tiles proxy also forwards
these routes, but can spool large transfers to disk until the proxy is updated.

The /api/main/ proxy examples forward WebSocket Upgrade/Connection headers for /api/main/ws/telemetry. Keep the existing administrator/session and Origin rules; no producer ingestion credentials are exposed. Deploy the updated proxy configuration when using same-origin TLS routing.

Fracto services own CORS response headers through the shared SDK policy. Keep
these proxies from appending another `Access-Control-Allow-Origin` or credential
header: combined origin values and wildcard/credential conflicts break browser
access. Public main health/readiness uses `*` without credential permission;
credentialed service responses use one allowed serialized origin. The example
configs forward these headers unchanged. See the
[Fetch CORS rules](https://fetch.spec.whatwg.org/#cors-protocol-and-credentials).

The explicit `/api/environment-catalog` location preserves the Assets inventory
URL through the UI-owned transport proxy; the asset service owns the application
route and calls the data service for SQL persistence. The former unknown-API
fallback would reject this URL. Folder bodies are bounded at 128 MiB and forwarded
without request buffering, with a 180-second read timeout for Blender conversion.
Install/test the updated example when deploying this feature. These files are
examples; editing them does not reload a live nginx server.

`fracto.conf.example` is the public TLS proxy; `fracto-lab.conf.example` is the
private lab HTTP profile. Install header snippets as instructed in ../README.md.
The AI proxy exposes health/status and dedicated authorized construction planning.
Machine inference and peer-operation namespaces
are blocked, including case variants. Local inference stays on its machine-only
HTTP API; enrolled peers connect directly to the separate mutual-TLS listener
(3447 production, 3547 development). Do not route peer TLS through these examples
or inherit browser bypass. See the AI repository peers/README.md for enrollment.

Administrator chat uses `/api/admin/chat`; the protected bridge reaches the local
AI service internally. Streaming responses set `X-Accel-Buffering: no`, and the
examples' existing 600-second proxy timeouts exceed the chat's server deadlines.
The direct `/api/ai/inference` namespace remains blocked.

Stage planning uses exact `/api/component-construction/plan`, forwarded to the AI
service's authorized `/construction/plan` browser route with a 1 MiB body limit
and 180-second read timeout. Component save/load uses the explicit
`/api/component-documents` UI proxy mount. The lab example adds
`/api/component-publications` (publish for play; 4 KiB body, 300-second read timeout);
the public example blocks `/api/asset/component-publications`, because publishing is a
lab step and public servers only read releases. Install and validate these examples
before reloading a deployed proxy; editing examples does not change live nginx.

Instrument export uses a narrower `/api/admin/instrument-transfer/` location
with a 512 MiB per-request ceiling and request/response buffering disabled.
It preserves `/instrument-transfer/` when forwarding to admin. Backend controls
retain their smaller JSON limits; file PUTs stream with backpressure and their
own inactivity deadlines. Existing 600-second proxy timeouts allow normal status
and acknowledgement traffic. Install this location on both peers when their
configured endpoints use nginx, and test configuration before reloading it.
