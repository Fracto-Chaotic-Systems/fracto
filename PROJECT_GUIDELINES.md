# Fracto project guidelines

This document records durable architectural principles and priorities for the
Fracto system. It is intentionally concise; feature-specific behavior belongs
in the README for that feature or service.

## Architecture and compatibility

- Dependency direction is mandatory: root code must not import files from any
  server repository, and server code must not import files from the root or
  another server. This includes static imports, re-exports, dynamic imports and
  CommonJS requires; do not hide a dependency behind an absolute path or alias.
- All shared functionality belongs in the SDK. Every consumer, including the
  root, must use its npm interface (`@fracto/sdk` and exported subpaths), never a
  relative/absolute filesystem import into `sdk/` or another package's internals.
  Declare the SDK in each consumer's own package manifest and lockfile.
- Inter-service interactions use endpoints with documented contracts: method,
  route, authentication, bounded request/response schemas, status/error semantics,
  versioning and retry/concurrency behavior. Calling a server's function by
  importing its implementation is prohibited, including in integration tests.
- The root may launch a service's declared executable as orchestration; this is
  not permission to import its modules or read/write its owned application data.
  The SDK must not import consumer implementations. Tests should exercise shared
  code through the npm package and service integration through endpoints.
- Existing violations are architectural defects, not precedents or exceptions.
  `npm run boundaries:audit` reports the repository state; `boundaries:check`
  fails on violations. Do not claim the repository is compliant while findings
  remain. The required baseline is zero; `npm run check` and CI enforce it
  without grandfathered violations.

- The root repository owns orchestration, deployment infrastructure and shared
  platform concerns such as authentication and service health. It must not own
  application handlers, asset import/conversion/storage, catalog business rules
  or direct application database access. Put those implementations and their
  tests/maintenance commands in their owning service repositories.
- The data server owns application database schemas, SQL, persistence and
  validation at its API boundary. New application migrations belong to the data
  server's `database/migrations/`; the root migration runner discovers service
  migrations and retains global ordering/checksum history. Historical root
  migrations remain immutable; relocating a migration must preserve its bytes,
  filename and recorded history.
- The asset server owns asset files, imports, format conversion, provenance
  catalogs and resource delivery. It uses an authenticated data-service API for
  database persistence; it must not import data-service implementation modules
  or open application database connections.
- The UI owns presentation and optional thin transport proxies. A UI proxy must
  not implement domain rules, read/write asset files or access the database.
- The shared SDK supports reusable contracts, validation, algorithms and common
  platform clients/helpers. It must not own a service's configuration files,
  application records, endpoint registration or database persistence.
  Services communicate through explicit, bounded APIs rather than importing one
  another's implementation files. The combined Docker image may install runtime
  tools for its services; those services retain ownership of how tools are used.

- Preserve existing behavior and backward compatibility whenever practical.
- Prefer incremental, reversible changes over broad rewrites.
- Keep service boundaries clear and avoid introducing side effects into shared
  rendering or data paths without an explicit reason.
- Browser generators share a fair work queue. Resource bounds control tiles in
  flight, rather than the number of clients allowed to participate; adding a
  client should not require changing a per-server client-count setting.
- An unavailable mesh peer delays distribution and new ownership coordination,
  not production on already committed local levels. Restarts can recover unchanged
  durable ownership offline. Never take over an offline peer's assigned levels;
  queued replication and later mesh synchronization reconcile remote gaps.
- Keep the persistent tile cache optional: it is valuable for lab/research
  installations, while network/CDN-backed operation may suit public use.
- In the physically controlled lab, the existing explicit anonymous lab policy
  provides operator/configuration access without browser pairing. Keep edits
  local to the connected server and preserve coordinated server identities and
  non-overlapping mesh levels. Future EC2 administration requires authenticated
  administrator access and proper peer credentials.

## Component and state ownership

- Gameplay consumes explicitly published, immutable component packages with all
  calibrated material dependencies and required resource files. Runtime playback
  must not query or fall back to authoring component tables/catalog APIs. Editing
  and saving a component does not change a published game release; publication and
  the consuming game's release binding are separate, deliberate steps. Keep path
  descriptions and their reusable operation separate from model data and pages.

- Publishing a component for play is a lab step: it needs no confirmation, and
  every lab server should run the same published releases. Deploying to public
  servers is the profound commitment where user-facing consequences are assessed
  (see the deployment checklist).

- Construct game components collaboratively with the coding assistant and keep
  a construction description current with each accepted change. Data-owned
  `servers/fracto-data-server/components/blueprints/` contains the descriptions,
  structured parameters and template. Describe material roles, physical size
  relationships, procedural distribution/exclusions, animation and verification;
  use exact coordinates only when a particular placement is intentional. Keep
  the description associated with the current realized scene revision. Read the
  component API's `construction_description` before editing; repository blueprints
  are versioned exports/companions, not a live mirror of browser edits.
- For every new component, create its own stable, unique folder under the data
  service's `components/blueprints/` directory. Keep its construction description,
  structured parameters, realized snapshots and supporting evidence together,
  with a README indexing the files. Reserve `variants/` inside that folder for
  future variations. A variant inherits every property of its referenced base
  component/blueprint revision and describes only explicit changes. Record the
  target role/property and whether each change replaces or scales the base value;
  do not duplicate the full component description. Rebase explicitly when the
  base revision changes.
- Material substitutions preserve the component's physical and visual intent;
  resolve live calibration and revalidate affected geometry instead of copying
  source scale factors. Future in-house AI work should consume these descriptions
  to propose scoped minor edits, preserving unrelated content. Automatic server
  generation is an existing capability, not the default authoring workflow.

- A page coordinates its tabs; each tab component owns its own independent
  state, timers, data loading, and feature-specific helpers.
- Pass props only for values genuinely controlled by the outer component, such
  as shared page dimensions.
- For tabbed interfaces, use an explicit dispatcher with a default branch that
  logs an error for an unimplemented tab.
- When a file grows beyond roughly 200 lines, consider extracting utilities or
  a cohesive child component so the file structure reveals the architecture.

## Settings and AppSettings

- Define settings in the appropriate feature settings file with a unique key,
  `data_type`, `default_value`, human-readable `description`, and `persist`
  flag when applicable.
- Add feature definitions to the application’s settings initialization merge
  so `AppSettings.initialize()` can establish defaults and load persisted
  values.
- Read a value with `AppSettings.get(KEY)`. Object and array values are copied
  unless the definition explicitly opts out with `no_copy`.
- Update values through `AppSettings.on_settings_changed({[KEY]: value})`.
  This updates the in-memory value, validates the broad data shape against the
  definition, persists eligible values, and notifies subscribers.
- Subscribe only when a component needs to react to changes made elsewhere;
  always remove the subscription when the component unmounts.
- Persistence uses browser storage and is controlled by the setting’s
  `persist` flag. Boolean, string, number, object, and array values are
  serialized and restored according to their declared type.
- Keep setting keys stable because they are storage identifiers. If a key or
  value shape must change, provide a compatibility or migration path.

## Splitter and layout ownership

- The outermost layout component owns splitter positions, orientations,
  persistence, and all top/bottom/left/right placement calculations.
- Nested layout components may own the splitter positions within their own
  area, but content components should not calculate their screen position.
- After splitter geometry is resolved, pass child components only the
  `width_px` and `height_px` of their available block.
- Area components should render as ordinary width-by-height blocks and remain
  independent of whether they occupy the left, right, top, or bottom pane.
- For complicated layouts whose geometry can be calculated independently,
  isolate those calculations in a dedicated layout method or helper, separate
  from component interaction and rendering logic.
- Persist each splitter position through `AppSettings` using a dedicated,
  descriptive setting key.

## UI and text

- After UI-only changes, refresh the active Vite development server and verify
  that it serves the updated UI. Keep unrelated services running.
  For the `fracto-dev` container, trigger its watcher with
  `docker exec --user 0 fracto-fracto-dev-1 touch -m /app/servers/fracto-ui/vite.config.js`.
  Touching the file from Windows may not notify the container's watcher.
- When a change also touches a server (root or any `servers/*` service other
  than the UI), restart the affected services if the session can reach them.
  If it can't, tell the user which services to restart. Claude's Linux shell
  has no Docker access, so from there, give the user the refresh or restart
  command instead of claiming it was run.
- Follow established component and styling patterns unless there is a clear
  reason to introduce a new one.
- Call a torch room, its emblem, docent, transport destination and assets by its room code, `W5-N2b`
  (ADR-0030). Make and read codes with `@fracto/sdk/game/RoomCodes.js`; file and asset names begin
  with the code in lower case, `w5-n2b-`.
- Register every user-visible string in the appropriate AppText catalog;
  internal codes and implementation details do not need registration.
- Keep styling centralized and theme-ready. Prefer shared semantic styles over
  scattered literals.
- Add styles to the core style declarations only when they are broadly reused
  across features. Keep special-purpose styles in the nearest feature or
  domain-specific utility, even when more than one related component shares
  them.
- Use Prettier for formatting and ESLint for correctness checks. Formatting
  must not change runtime behavior.
- Use monospace styling where values are compared or copied, and preserve
  complete values in the data model even when the UI displays abbreviations.

## Documentation and code structure

- Always call out stale or inaccurate documentation encountered during work. Verify conflicting claims against the current implementation and correct confirmed problems in the relevant documentation as part of the task. Clearly identify any unresolved uncertainty.
- Treat documentation as part of completing a functional change. Whenever
  functionality is added or modified, update the relevant README or other
  nearby project documentation to explain the behavior and any affected
  structural or semantic details.
- Document details that help a future maintainer understand why the code is
  organized as it is: module and file responsibilities, ownership boundaries,
  data flow, invariants, important state transitions, and extension points.
  Prioritize details that are not obvious from names or signatures.
- Before making changes in a working folder, check whether it has a README.
  If it does not, create one and initialize it with the purpose of the folder
  and a description of the function of its files. Keep it current as that
  folder evolves.
- Prefer the README closest to the affected code for folder-specific structure
  and behavior. Use this project-level guide for durable principles shared by
  multiple areas, and avoid leaving contradictory descriptions in either
  place.

## Personal information and APIs

- The Inventory catalog editor has a task-specific exception requested by the
  user: asset creator credits, creator/source URLs, license terms and asset
  modification notes may pass between the Inventory UI, its same-origin transport
  proxy and the asset server's catalog API to read/save registered `asset.json`
  records. The asset server may send the same explicit provenance fields and
  source descriptors to the data server's internal environment registry API for
  persistence in `environment_assets`. Other record extensions are excluded.
  This exception is limited to asset provenance; it does not cover account,
  session, contact, device or other personal records. Use explicit fields, no
  metadata logging, existing authentication, trusted mutation origins, and
  revision checks. The general restrictions below continue to apply elsewhere.
  Inventory may also receive user-selected local asset folders for import,
  including model/texture files and their supplied readme/license provenance.
  Preserve the selected files, reject unsafe archive paths, and restrict served
  resources to files declared by a registered asset.

- Never transmit personal information of any kind via an API. This applies to
  request and response bodies, URL paths and query parameters, headers,
  cookies, error details, logs, and telemetry. It covers public,
  administrator-only, internal, and server-to-server APIs.
- Personal information includes names, email addresses, telephone numbers,
  physical and IP addresses, account/user/provider identifiers, personal
  profile data, identifying browser/device information, and any other values
  that identify or can be linked to an individual. Renaming or hashing an
  identifying value does not automatically make it non-personal.
- Authentication, administrator privileges, encryption, or a trusted network
  do not create an exception. Keep personal information within its owning
  process; design API contracts around non-identifying operational data or
  aggregates instead.
- Use explicit allowlists for serialized fields. Never return complete user,
  profile, request, or session objects. Check both successful and error paths,
  and add regression checks that personal fields cannot cross API boundaries.
- Treat an existing API that transmits personal information as a compliance
  defect, not a precedent or an implicit exception. Call out the conflict and
  document the remediation required; do not describe it as compliant merely
  because access is protected. Do not add further personal-data transmission
  while extending that API.

## Asset provenance

- Prefer original assets. Purchased or open-source assets are acceptable.
- Every asset obtained from a third party must record its actual creator
  information in `asset.json` attribution: creator, source, licence and the
  licence's conditions. An asset whose creator cannot be established is not
  used (the `person` scan was abandoned for this reason).
- An asset created from scratch for Fracto is registered automatically as a
  Fracto original creation, not left `unresolved`. Most assets mix sources (work
  often starts from a basic third-party object that Fracto then alters): record them as
  `mixed`, listing each third-party part with its own creator and licence. Fracto
  pipelines declare this in a `fracto-provenance.json` next to the exported
  model; the import dialog's "Fracto original" option covers assets made
  entirely from scratch (asset server `environment/README.md`, "Asset provenance").
- Missing provenance details never block imports or lab work. They are reported
  by the asset server's `scripts/provenance_report.js` and must be resolved
  before the game's final publication (`--final`, deployment checklist).
- Agents editing an asset whose origin is not clear from its name or record ask
  the user for a hint about its origin and record the answer
  (`scripts/apply_provenance.js` or the catalog details), so assets do not have
  to be replaced later for lack of provenance.
- Fracto creations are licensed CC BY 4.0 (attribution required), with a
  credit line in the Title, Author, Source, Licence form that names third-party
  parts and notes the modification. Avoid third-party parts under NonCommercial,
  NoDerivatives or ShareAlike terms (the report flags them). `CREDITS.md` in the
  asset server is generated from the records; the Fracto name and logos are not
  CC-licensed.
- Background: `docs/decisions/0012-asset-provenance-policy.md`.

## Attribution of contributions

Everything built for the game has a stored attribution: characters, lore, rules, levels, music, assets, code. It
holds for people and for AI agents of any origin, in every session (ADR-0035).

- **Name the contributor exactly.** An agent gives its product, model designation and, if it knows it, model id: "Claude Opus 5.6
  (`claude-opus-5-6`)", not "Claude" or "the AI". Name only what you know to be true of yourself. If the model is
  not known, write "model not recorded"; never guess, for yourself or for others.
- **Say what each one did:** the idea, the direction, the design, the making, the review. An idea and its making are often
  by different contributors. The user's notes and decisions are contributions too.
- **Where it is stored:**
  - commits: a trailer for each agent, `Co-Authored-By: <model designation> <address the agent's maker uses for this>`;
  - game elements: a row in `game/CONTRIBUTORS.md`, and `contributors` in the header of the item's own file;
  - ideas and lore: beside the fact, with the date (`game/LORE.md`, column "Whose idea");
  - `memory/LOG.md`: the entry names the agent that did the work;
  - assets from third parties: their creators, as "Asset provenance" says. This section does not replace that one.
- Correct a wrong or missing attribution when you find it, if there is evidence. Do not rewrite commits or tags for it.
- Names of people as they wish to be credited; nothing else about them ("Personal information and APIs").

## Data, logging, and operations

- Telemetry must preserve application algorithmic complexity and remain within a
  measured small overhead budget. Instrument bounded metadata only; never await
  telemetry I/O or recompute/clone application payloads for observation. Batch
  persistence off the request thread, back off failed storage/transport, and
  report capture gaps instead of slowing application work. See ADR-0016.

- Treat the cloud tile source and database migration history as authoritative;
  local caches and packaged snapshots are operational conveniences.
- Keep logs structured enough to identify their source, preserve useful ANSI
  color semantics, and make anomalous data-layer conditions visible.
- Write all test and benchmark logs to an appropriate subdirectory of `logs/`,
  such as `logs/mesh/` for mesh tests and benchmarks. Never write these logs
  directly to the project root.
- Mark temporary fallback code with a clear TODO describing exactly when it
  should be removed, and summarize such cleanup work in the relevant README.
- Record anything that must be done before a production deployment in
  `deploy/DEPLOYMENT_CHECKLIST.md` as soon as it is known (placeholder assets,
  unresolved licenses, unconfirmed scale, known compliance gaps). Asset-specific
  items also go in the asset's `asset.json` `deployment_todo` list;
  `npm run deploy:checklist` (and `npm test`) fails if one is missing from the
  checklist. Review the checklist before every deployment.
- Default release policy: inventory all outstanding code changes across the root
  and six service repositories, commit and push them to their respective `main`
  branches, and deploy the matching `main` revisions together. Include the recent
  application additions in the release inventory, rather than independently
  selecting a subset of changes for production.
- For internal lab testing, use `npm run push:repos` from the root after committing
  the relevant changes on `main`. This is the standard release command for all
  seven repositories. It checks the workspace once on the development host and
  publishes the checked Git tag after confirming the remote revisions. Verify
  the release with `npm run lab:verify`. Before a milestone tag or a push of all
  repositories, run `npm run open:items` in the asset server and read
  `docs/CLEANUPS.md`: open drafts need the user's word (ADR-0045). Image builds and server updates are
  separate steps. See [Lab releases](deploy/RELEASE.md).
- If existing authorization does not cover committing and pushing the complete
  release scope, present that scope and ask the user for permission before doing
  so. Resolve release scope with the user instead of silently excluding work.
- All repositories stay on `main`; feature branches are not used (ADR-0013),
  even while several development efforts run at the same time. Each effort keeps
  track of the files it changes (its thread row in `memory/THREADS.md` and its
  LOG entries) and commits only those files, by explicit path.
- Before changing a file, check whether another effort has changed it and not yet
  committed it (`git status`, `git diff`, THREADS rows). If one file is being
  changed for two different features, tell the user before continuing.
- If committing and releasing everything is impractical or undesirable, explain
  the exception and check with the user. Without branches, unfinished work that
  must not reach production has to be kept out of the release some other way
  (for example left uncommitted, or hidden behind a setting); agree that with the user.
- Avoid destructive operations by default. Schema changes and initial database
  snapshots use versioned, idempotent migrations; routine editorial record edits
  use the data service registered request API with validated keys/fields and
  optional expected-value checks. Resets or forced migration reapplication
  require explicit confirmation.

## Collaboration and maintenance

- Document new durable principles here when they are established.
- If a newer decision supersedes an older one, update this document rather than
  leaving contradictory guidance in place.
- Keep commits focused and describe behavior changes clearly so history can be
  used to investigate regressions.
