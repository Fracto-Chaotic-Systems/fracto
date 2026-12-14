# Server-owned mesh level plan

Design reference, December 14, 2026. The implementation and current operating limits are documented in [Server-owned mesh levels](../servers/fracto-admin-server/MESH_LEVELS.md).

Each server owns its mesh level setting. A browser connected to that server can edit it. Other servers can discover it and coordinate exclusive level ownership, but cannot edit it. Remove the fixed partner relationship and the operation that saves both servers' assignments together.

## Scope and current behavior

Interpret “mesh synchronization level” as the existing mesh production responsibility: which levels this server generates. Preserve the existing ability to assign several exact levels, including a single level. These are not cumulative maximum levels. Receiving, storing, serving and forwarding eligible mesh files remain governed by the existing transfer and replication policies; replicas at the same level are expected and are not ownership overlaps.

The current implementation already has some durable server state:

- `servers/fracto-tiles-server/terrain/LevelPolicy.js` stores `division` in the inventory SQLite database's `mesh-production-settings` collection. It records levels, partner, revision and pending state. Its identity currently uses the inventory epoch. `null` permits every level; `[]` permits none.
- `servers/fracto-admin-server/handlers/mesh_sync.js` implements `/mesh-levels/status`, `/save` and `/release`. Save prepares and commits assignments on both the local server and one selected remote server. The peer `/levels` route accepts prepare and commit mutations.
- `servers/fracto-ui/src/pages/admin/AdminMeshLevels.jsx` presents two editable lists only after selecting a remote server. The browser sends both lists and both revisions.
- Production, target discovery and legacy job entry points already consult the level policy. These are useful enforcement points to retain and strengthen.
- Browser settings also hold server selection, address book, titles and roles. They must not determine authoritative membership or ownership. No dedicated persisted client mesh level setting was found in the inspected UI settings; audit any older deployment keys during implementation.

The main change is therefore from pair-controlled assignments to independent server settings, with group-wide coordination.

## Intended user experience

1. Open a server's own UI and select **This server → Meshes**.
2. Show **Mesh levels**, with a single local editor and an explicit **Paused / no levels** choice. Validate distinct integers from 2 through 34. Start with the existing list capability; offer a simple single-level selector if desired without changing the stored contract.
3. Show saved levels, effective status, current revision and a read-only table of all mesh group members: name, address, levels, reachability, conflict and pending status.
4. Save changes only this server. Refresh/reopen or another browser connected to the same server sees the saved value. Browser storage may retain an unfinished draft, never the operational value.
5. Selecting a remote server shows its levels read-only, with **Open this server to change its mesh levels** linking to its configured UI address. No remote edit or partner release controls remain.
6. If a requested level is occupied, identify the owning server and overlapping levels. If verification is unavailable, identify the unreachable or incompatible member. A pending operation has a resumable status rather than an ambiguous “saved” message.

Moving level 12 from A to B requires releasing it in A's UI, then selecting it in B's UI. B cannot release A's level. Keep file sync destinations and sharing permissions separate from production ownership.

## Ownership and persistence

The tiles service remains the sole owner of the setting, coordination journal and production enforcement. The admin service performs authenticated peer HTTP exchanges and calls its own tiles service. The UI presents state and submits local intent. Shared validation/contracts belong in the SDK, without importing implementations across service repositories.

Persist a versioned local policy record containing:

| Field | Purpose |
| --- | --- |
| `schema_version` | Policy migration version |
| `server_id` | Durable installation identity, independent of URL and inventory epoch |
| `group_id`, `membership_revision` | The exact coordination membership used for approval |
| `levels` | Committed local level list; `[]` means paused |
| `revision` | Opaque revision for concurrent browser saves |
| `operation_id`, `phase` | Durable intent and recovery state for an in-progress change |

Store participant grants and decisions separately, keyed by group, operation, requester and level. These records reserve ownership; they do not change the participant's own setting. Derive effective levels from committed policy plus any startup/conflict hold. Expose configured levels and effective levels separately so a hold cannot masquerade as a successful edit.

New installations start paused. Remove unrestricted `null` from the coordinated model. For a deliberately standalone server, use a one-member group with explicit levels. Preserve the production target queue separately; it selects work within assigned levels and cannot expand ownership.

Persist server identity in service-owned storage and retain it across inventory rebuilds. Rebuilding coordination storage requires rejoining the group while paused. A copied database must not create a second active server with the same identity: detect duplicate live identities using authenticated endpoint/boot identity checks and hold both for resolution.

## Membership and overlap definition

Use an explicitly configured mesh group over existing trusted-peer connections. Remove the distinguished partner, not peer authentication. Bootstrap member addresses from an explicit `FRACTO_MESH_LEVEL_PEERS` selection of `FRACTO_DATABASE_SYNC_PEERS` keys (defaulting to the full registry when omitted); persist the group's canonical member IDs and revision server-side. A small full mesh of trusted connections is the initial supported topology.

Every member must agree on the same member list and protocol capability. A browser's address book, health filter or selected transfer destination must never shrink that list. Discovery can report additional members and mismatches, but cannot silently trust or enroll them. Adding/removing a member is a coordinated membership change while production is held, not an ordinary settings save. Never evict an unreachable member automatically.

Define overlap as two members of the same group claiming the same exact level. Initially keep one responsibility map for the group across source/profile changes; do not accidentally permit overlap by changing an inventory namespace. Continue checking source/profile compatibility independently for mesh file transfers. Independent installations can use different group IDs.

The guarantee applies to all configured group members, with intact durable coordination state and authenticated communication. “All servers running” also requires that they can reach each other and run a compatible protocol. Unknown/unconfigured installations cannot be included in the guarantee.

## Safe save protocol

A status poll followed by a local write is insufficient: simultaneous saves can both observe a free level. Use unanimous durable reservations, with no central coordinator service. The server being edited coordinates its own operation; it never edits another server's configured levels.

1. **Record local intent.** Validate the list, expected local revision and membership revision. Serialize policy changes through the tiles owner. Reject while local production, worker leases, queued legacy work, sync reservations or publication intents are active. Set a durable settings-change barrier so work cannot start between the idle check and commit. Persist the operation ID, old levels and proposed levels before contacting peers. Serialize to one local operation at a time.
2. **Reserve additions on every member, including self.** Each participant atomically checks its own ownership and all existing committed/pending grants, then persists an exclusive grant for each newly requested level. Authenticate the requester identity and bind the grant to the immutable operation payload and membership revision. Return a conflict for an occupied/reserved level. Old ownership remains reserved throughout the operation. Requests and responses are bounded; repeated requests with identical operation IDs are idempotent.
3. **Commit only after every grant is confirmed.** The requester durably stores the complete grant set and commits its new local policy and terminal commit decision in one transaction. Recheck revision, barrier and busy state there. Persisted participant grants already exclude competing owners, so notification does not have to finish before this local commit. Effective production can resume after this durable decision and removal of the local barrier.
4. **Notify and release.** Send the committed decision to all participants. Convert the added-level reservations into committed ownership observations and release removed levels. Retain the local decision and retry notifications after restart. A dropped notification may conservatively block another save; it cannot free an owned level. A removal-only change or pause can commit locally without reaching every peer, then queue release notifications. A new owner must still obtain every participant's approval before activation.
5. **Abort or recover.** Before any commit, the requester may durably record abort and release its tentative grants. Never decide abort from a browser timeout or an ambiguous commit reply. Recovery reads the requester’s durable terminal decision and replays commit/abort. Unknown decisions keep reservations held and the operation visible as pending. Reject conflicting replay payloads and delayed messages from a terminally aborted operation. Do not expire ownership reservations on a timer; worker lease expiry is a separate mechanism.

Unanimous exclusive grants prevent two completed saves from owning the same level. Simultaneous conflicting operations may both fail to collect all grants; abort uncommitted attempts and retry with bounded jitter. Do not hold a SQLite transaction or inventory queue lock open during network calls. Persist each transition under the owner, exchange HTTP outside the lock, and recheck before the next transition.

For the first implementation, preserve the existing idle-only editing rule rather than introduce live job handoff. Policy checks must cover target selection, enqueue, local/browser claims, renewals, result acceptance and the final publication boundary. Bind work to the policy revision so a stale result cannot publish after a level is released. Complete any in-progress owner publication before acknowledging release.

## Failure behavior

| Situation | Required behavior |
| --- | --- |
| Another member owns/reserves a requested level | Reject with conflicting member and levels; retain the previous local setting |
| Member unreachable, unauthenticated, incompatible, or membership differs | Block additions; allow local pause/removal and queue notifications |
| Browser closes during save | Server completes/reconciles the durable operation; reconnect reads its status |
| Requester or participant restarts | Recover journal/grants before allowing new ownership or production; reconcile with peers |
| Lost reply after commit | Query/replay the same operation; never start an inverse operation as compensation |
| Two browser tabs save the same server | One wins revision validation; the other reloads on 409 |
| Existing overlapping ownership is discovered | Hold affected production, show all owners, require local releases; do not silently rewrite settings or select a winner |
| Network partition after valid ownership | Existing owners may continue; no additions without all members. Never take over an offline server's levels |
| Fresh startup, migration, or lost coordination storage | Hold production until membership/ownership recovery succeeds; never fall back to unrestricted generation |

Poll peer status periodically with bounded concurrency and backoff for visibility, and check on every addition. Startup reconciles before resuming persisted jobs. Periodic status detects legacy/manual inconsistencies; it is not the exclusivity mechanism. Replication and ordinary reads can remain available during production holds.

## API changes

Version the new policy/coordination protocol independently of the existing mesh file transfer protocol. Keep authenticated endpoint allowlists and strict response validation.

| Surface | Proposed contract |
| --- | --- |
| Browser `POST /mesh-levels/status` | Local policy, effective state, pending operation and bounded read-only member summaries; no selected `server_url` required |
| Browser `POST /mesh-levels/save` | `{levels, expected_revision, membership_revision, request_id}`; changes local intent only; return 200 completed or 202 with a durable operation ID |
| Browser `GET /mesh-levels/operations/:id` | Durable pending/completed/aborted result for reconnects and ambiguous replies |
| Peer `POST /mesh-sync/peer/level-policy/status` | Read-only committed policy, identity, membership, protocol and operation decision lookup |
| Peer `POST /mesh-sync/peer/level-policy/reserve` | Identity-bound operation, proposed additions and group revision; return durable grant or conflict |
| Peer `POST /mesh-sync/peer/level-policy/decision` | Apply verified commit/abort notification to grant records only; never set the receiver's configured levels |
| Internal tiles endpoints | Separate local-setting commands from peer-grant commands, protected by the internal token |

Use 400 for invalid levels/payload, 403 for unauthorized origin/identity or a remote edit attempt, 409 for revision/ownership/busy conflicts, and 503 for unavailable members or incompatible membership/protocol. Return structured safe conflict details. Initial bounds: at most 33 levels, 64 members and 64 KiB per coordination message, with explicit rejection on overflow. Use deadlines and bounded retries; never retry an ambiguous request with a new operation ID.

Protect browser saves with the existing administrator policy or explicitly enabled lab policy **and** an exact origin mapped to this installation. Reuse configured public UI aliases; do not require literal localhost. Reject remote target fields and forwarded setting mutations even with a valid peer token. CORS alone is not authorization. Peer coordination must reliably identify the caller; reuse/extend the replication identity challenge where lab tokens are shared, rather than accepting a caller-supplied server ID. Validate decision notifications against the requester’s persisted decision over its configured endpoint.

Remove peer access to the old `/levels` prepare/commit operations. Update authorization route lists, UI transport and error text together. Older clients must receive an explicit upgrade error rather than accidentally invoking a partly compatible pair workflow.

## Implementation sequence

1. **Contracts and state migration:** add SDK policy schemas/validation; separate server identity from inventory epoch; add versioned policy, operation and grant records in the tiles-owned SQLite store. Exercise the state machine before wiring UI. Keep deployment activation disabled initially.
2. **Peer coordination:** add authenticated status/reservation/decision APIs and the admin exchange loop, membership verification, idempotency and restart reconciliation. Retain durable decisions until all participants have acknowledged; define safe journal compaction without allowing stale messages to resurrect operations.
3. **Production enforcement:** route all generation paths through effective policy and the change barrier; prevent restart recovery from starting jobs before coordination initialization. Fence publication by revision and reset target discovery only after committed changes.
4. **Local UI:** move `AdminMeshLevels` onto the local server view, replace the two-list form with one local editor and member table, add pending-operation recovery, and show remote levels read-only. Update `AdminServers.jsx`, `AdminBackend.jsx`, access errors and translated text. Keep browser titles/selection as presentation preferences.
5. **Cutover:** drain active generation and upgrade all group members' SDK, admin, tiles and UI services before enabling the new protocol. Export old division records. Import each committed local level list as a candidate; validate the complete group and seed consistent grants before activating production. Preserve `[]`. Keep `null`, pending divisions and overlaps paused for local resolution. Remove partner constraints only after conversion succeeds. Preserve mesh files, receipts, target settings and replication settings.
6. **Retire the pair workflow:** reject old paired save/release payloads and peer assignment mutations; remove partner UI/state usage after migration. Update admin `MESH_SYNC.md`, tiles terrain README and operational deployment notes. Document how to move a level, resolve a pending operation and rejoin a restored server.

Rollback must keep generation paused until a consistent ownership map is restored. Do not restart old unrestricted/pair code against partially migrated state. Keep the exported settings for recovery; verified mesh files need no conversion.

## Acceptance checks

- Set a level from A's UI, refresh, restart A and open another browser: the same server value persists. Remote views cannot edit A, even by crafting peer or browser requests.
- Use three or more servers with independent levels and no partner selection. Confirm all members participate even if absent/unhealthy in the browser list.
- Concurrently request the same free level from different servers: at most one becomes active. Also test different free levels, conflicting multi-level sets, exchanges and concurrent local tabs.
- Interrupt before/after every persisted transition and HTTP acknowledgement, including local commit before notification. Restart requester/participant, replay messages and delay abort/commit messages. Never activate overlapping ownership or silently lose a committed setting.
- Test unreachable members, mismatched group revisions, duplicate server IDs, shared-token caller impersonation, stale revisions, unknown decisions, mixed old/new peers, restored storage and bounded payload errors.
- Verify a policy barrier races safely against job enqueue, lease renewal, worker upload and publication. Released levels stop generating; stale results are rejected; existing valid meshes and replica reception remain usable.
- Verify migration of committed pairs, empty assignments, unrestricted legacy state and interrupted pair handoffs. Repeated migration is idempotent. Existing mesh checksums remain unchanged.
- Run focused SDK/admin/tiles/UI tests, then `npm run test:mesh-sync`, `npm run test:terrain-cache`, and dependency boundary checks. Extend the service fixtures to three-node HTTP cases and crash recovery. Record the coordinated activation procedure before deployment.

Completion means operators manage one setting on each server, no server can edit another's setting, and simultaneous saves cannot create duplicate generation responsibility within a healthy configured mesh group.
