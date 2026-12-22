# Fracto SDK

`FractoComponentRuntime.js` validates immutable published scene packages: an
accepted component snapshot, exact calibrated material pins, bounded resource
paths, file byte counts/hashes and an attribution notice. Authoring descriptions
and full catalog records are excluded. Every reference must resolve within the
package; traversal, undeclared/unreferenced files and external resource paths are
rejected. Canonical manifest bytes define the release digest. The SDK owns no
publishing storage, HTTP endpoints or database connections.

`FractoPathMotion.js` owns renderer/model/page-independent planar-XZ path motion.
Its strict `polyline-ping-pong-v1` description contains metre-space points,
speed in metres per second, acceleration/deceleration ramp time, endpoint pause
and half-turn duration. `create_path_motion_controller` keeps its own supplied
seconds clock and returns position, heading, phase and instantaneous speed.
Travel eases to zero at each end, pauses, rotates 180° in place with zero angular
speed at either end of the turn, and resumes in reverse. Short paths use triangular
speed ramps. Intermediate polyline corners preserve position but change tangent
immediately; rounded corners are not part of v1. Models and component clip clocks
are never read or mutated. Callers pause by withholding `advance`; `sample` and
`reset` allow deterministic seeking and fast full-cycle verification.

Component documents optionally store `lighting: {direction_degrees, intensity}`.
Direction is a finite azimuth from 0–360 degrees; intensity is a finite Three.js
directional-light strength from 0.25–6, matching the materials viewer. New documents
store 45° and 3 explicitly. `component_lighting` resolves the same defaults for
older documents without adding fields or changing their canonical hashes.
Lighting participates in document validation, save/load, variants and undo/redo.

`FractoMidiCatalog.js` measures MIDI catalog records from the parsed song
(`music/MidiEvents.js`): format, PPQ, tracks, notes, duration, first tempo and time
signature, channels, programs, percussion, track names and title. `midi_text` keeps the
file's text (copyright, text, markers, cue points, track and instrument names) by kind,
and `midi_warnings` the parser's findings about the file as codes and counts. MIDI is the `midi`
category (kind "midi") of the shared catalog.

`music/MidiProgramEdit.js` sets channel programs in MIDI bytes: rewrites program changes in
place or inserts one at time 0, copying all other bytes (timing, chunks, trailing data).

`FractoMediaFeed.js` validates media feed definitions (a named folder of the media
catalog, optional subfolders, per-record display hints such as `zoom_out`) and the feeds
served to players (current items with content-hashed file paths).

`FractoMediaMetadata.js` validates the `media` section of media catalog records
(image, video or audio: format, size, duration, frame rate, codecs). Media is the
`media` category of the shared catalog; `FractoEnvironmentCatalog.js`'s
`CATALOG_CATEGORY_KINDS` marks each category as 3D `model` or `media`.

`FractoExpressionCatalog.js` validates the `expression` section of facial-expression
records (category `expression`, kind "expression", stored under `models/expressions`):
a rig convention (`arkit52`), a family (neutral, smile, emotion, viseme, blink, eyes,
brows, mouth, other) and weights for the blendshapes it moves, by ARKit name, each
0–1 with at most 4 decimals. An expression is a recipe applied by name to any
character whose meshes carry ARKit morph targets; variants point at the expression
they came from through the record's `parent_id`. `expression_influences` expands a
recipe to all 52 influences at an intensity; `expression_signature` identifies
equal recipes for duplicate checks.

`FractoComponentPublication.js` validates a component's publication log: its publish
decisions for play, newest first, each with release, source revision and scene hash,
the release it replaced, time, a one-line commit-like message (1–200 characters) and
the variants carried forward, rebased onto that revision. Entries chain through
`previous_release`; the first is the game's current release. The message is kept out
of the content-addressed manifest, so equal scenes give equal releases.

`FractoComponentVariant.js` derives isolated render previews from a base scene and
role-targeted deltas. It currently supports multiply/replace for insect patrol
  speed and walk-clip rate, plus replacement of `motion.algorithm` with one of
  the supported fixed algorithms. It checks the base component ID and saved revision,
resolves roles through group IDs and rejects unsupported, duplicate or unsafe
overrides. It returns a valid scene plus per-object clip-rate render options,
without mutating inputs or extending the saved scene schema. Always derive from
the base when switching variants; never apply a delta to a prior preview.

`FractoConstructionMemory.js` validates explicit local preference/recipe libraries,
revision-checked edits/deletes, keyword matching and identity-free planner guidance.
Storage belongs to the UI; the SDK performs no I/O.

`FractoComponentTools.js` applies exact-shape construction command batches with
calibrated pinned materials and atomic snapshot semantics.
`FractoComponentScatter.js` freezes footprint-xz-v1 seeded placements and rotated
footprint exclusion checks. Both are shared by manual tools and future agents.

`FractoMaterialMetadata.js` defines portable dimensions, conversion, orientation,
anchor, footprint and tile-size facts with explicit unknowns.
`FractoMaterialEffects.js` validates a material's visual `effects` (v1: `fire`, anchored
in model source units). Flame colors are orbital pattern colors: `cardinality` 1, 3 … 15
selects the `FractoColors.pattern_hue` hue (`FIRE_CARDINALITIES`, `FIRE_PALETTES`).
`FractoMaterialSearch.js` supplies bounded queries and deterministic lexical
ranking/pagination over allowlisted projections. Both are pure; services own
catalog reads, membership, revisions and persistence.

All consumers, including the root, import the npm package (`@fracto/sdk` and its
exported subpaths). Relative filesystem imports into this directory are forbidden.
Common authorization/origin helpers are under `utils/`; service implementations
and application persistence remain outside the SDK.

`FractoComponentDocument.js` supplies the strict v1 authoring document contract
(meters, Y-up, pinned catalog assets, floor, placements, groups and scatter rules)
and bounded snapshot undo/redo. `component_document_json` validates and serializes
recursively sorted object keys for proposal base/preview hashes; array order is
preserved. It owns no persistence or rendering. The component
construction plan lives in the UI's `src/pages/games/COMPONENT_CONSTRUCTION_PLAN.md`.
Objects may set an optional `flame_cardinality` (1, 3 … 15) to recolor the fire of
their material (see `FractoMaterialEffects.js`).

`FractoEnvironmentCatalog.js` defines pure environment provenance projections,
catalog edit validation and the bounded service registration contract. It owns
no storage paths, HTTP routes, SQL or service configuration; those responsibilities
remain in the asset and data services.

`FractoAssetArchive.js` supplies framework-neutral folder/archive validation for
environment imports: safe relative paths, shared file/byte limits, bounded ZIP
expansion and supported model discovery. Browser and server supply their own
compatible ZIP decoder. It does not read files or contact services.

`terrain/` provides tile-level mesh planning, normalized mesh generation and
versioned binary caching for the freeform bailiwick test workflow. See its README
for cache layout, coordinate transforms, palette data and deferred edge handling.
`terrain/Inventory.js` adds exact and spatial mesh availability lookup, separate
from numerical tile coverage. Its in-memory inventory backs
the mesh heat map. `terrain/InventoryStore.js` now maintains its snapshot,
journal, publication recovery, and reconciliation for the tiles service.
`terrain/HeatMap.js` derives level-based mesh coverage buffers from that
in-memory inventory, with ready-only filtering, mirrored coverage and bounded
spatial queries. The tiles service exposes it as `/mesh_heat_map_buffer`.

Shared JavaScript utilities for Fracto's fractal calculations, coordinate handling, coloring, tile discovery, caching, and rendering data.

The SDK is defined as the `@fracto/sdk` package in this repository. It uses ES
modules and exposes a stable barrel entry point plus explicit `.js` subpaths.

Every consumer must use the npm interface:

```js
import { FractoCanvasBuffer } from "@fracto/sdk";
import FractoFastCalc from "@fracto/sdk/FractoFastCalc.js";
```

```js
import Complex from "@fracto/sdk/math/Complex.js";
import FractoFastCalc from "@fracto/sdk/FractoFastCalc.js";

const point = new Complex(-0.75, 0.1);
const result = FractoFastCalc.calc(point.re, point.im);
```

## Modules

### Calculation and math

`FractoTileGeometry.js` is a browser-safe numerical tile helper for canonical
upper-plane codes at levels 3–34, bounds, conjugate-symmetric point lookup,
native 256-sample indexing, and tile shape validation. It performs no file or
network access and does not start cache timers. Flight transport and browser
caching are documented in the UI flight README and tile-service README.

The flight frame pipeline uses `FractoColors` to derive a fresh whole-frame
palette before writing RGBA in a worker. Palette keys preserve finite fractional
iterations, and hue lookup includes the pattern-20000 boundary. Canonical
level-three point lookup reuses a 32-entry code table. Existing integer tone
behavior is retained; the SDK canvas regression suite remains applicable.

- `FractoFastCalc.js` performs fast Mandelbrot-set and orbit calculations.
  Its established `calc(re, im, level)` continues to iterate from `z=0`.
  The separate seeded `calc_from_seed(re, im, seed_re, seed_im, level,
iteration_limit)` uses the supplied initial orbit point without changing
  `calc()`. An explicit iteration limit overrides the legacy level-derived
  horizon and also bounds its recurrence-refinement pass.
  `calc_big_complex_from_seed(re, im, seed_re, seed_im, options)` is another
  isolated experimental high-precision seeded calculator. It is separate
  from the Assets seed-survey page, which currently uses `FractoCardinality`.
  This method keeps the
  coordinates in BigComplex/Decimal arithmetic, reports candidate cycles,
  escapes, unresolved runs, or numerical failures, and returns decimal-string
  orbit points. Its precision, iteration cap, transient, and recurrence
  tolerance are explicit settings. It recognizes slow one-point convergence
  from successive-step and fixed-point residuals, although the survey
  intentionally omits singleton results from its dots. A repeated state
  within tolerance is a finite-precision candidate, not proof of an exact
  cycle. Neither seeded method changes the behavior of `calc()`.
- `FractoCardinality.js` is the single production entry point for best-known
  orbit return-cardinality detection inside the main cardioid. By default it
  uses the critical orbit from `z=0`; callers may pass `options.seed` as a
  complex `{re, im}` (or `{x, y}`) value to detect from another initial point.
  Results record the selected seed and detector method. It
  returns the candidate, evidence, bounded adaptive horizons, and an explicit
  non-proof status. Outside the main cardioid it returns `FractoFastCalc.calc()`
  directly without running the detector, unless `options.seed` is supplied;
  with a seed it returns `FractoFastCalc.calc_from_seed()` instead. Set
  `options.seed_level` for the legacy level-derived horizon or
  `options.seed_iteration_limit` for an explicit cap. Consumers import
  `@fracto/sdk/FractoCardinality.js` or the named `FractoCardinality` barrel
  export. See [`FractoCardinality.md`](./FractoCardinality.md) for input
  behavior, detector settings and result states, and the detailed explanation
  of how the Assets seed-survey image uses it. See
  [`FractoCardinality_flow.md`](./FractoCardinality_flow.md) for the control-flow
  diagram and candidate-exclusion criteria.
- `FractoOrbitalPoints.js` provides the common detector-to-Newton interface.
  It uses `FractoCardinality` by default or accepts an explicitly sourced
  cardinality candidate, recording that source in its result. Newton outputs
  are numerical candidates, not closure or stability proofs. Native and
  BigComplex modes remain selectable for comparison; the BigComplex mode
  preserves decimal input coordinates and performs the Newton quotient with
  decimal arithmetic. Outside the main cardioid it returns
  `FractoFastCalc.calc()` directly, even if a caller supplied a cardinality.
- `orbitals/FractoNewtonDerived.js` and
  `orbitals/FractoNewtonBigComplex.js` contain the SDK's Newton solver
  implementations. The data server's corresponding modules are compatibility
  re-exports; callers should use `FractoOrbitalPoints` for unified provenance
  and result structure.
- `orbitals/FractoOrbitSampling.js` and
  `orbitals/FractoReturnDetection.js` contain the sampler and return detector
  used internally by `FractoCardinality`; data-server compatibility modules
  re-export these same implementations.
- `FractoHyperCalc.js` and `FractoHyperComplexCalc.js` provide higher-iteration calculation strategies.
- `FractoBigNumber.js` supports high-precision numeric calculations.
- `FractoProjection.js` calculates projections for complex-plane points.
- `FractoUtil.js` contains shared fractal and coordinate helpers, including
  validated conversions between upper main-cardioid points and multiplier
  polar coordinates `(r, theta)`. The inverse conversion rejects points
  outside the closed cardioid or below the real axis; `theta` is a real turn
  fraction in `[0, 1/2]`, not necessarily rational. `r_theta_to_P()` validates
  the coordinate range, while the older `P_from_r_theta()` remains available
  for compatibility.
- `math/Complex.js`, `math/BigComplex.js`, and `math/HyperComplex.js` implement the numeric types used by the calculators.
- `math/utils.js` contains supporting math utilities, including Farey sequence generation.

### Orbital detection and refinement

`FractoCardinality` and `FractoOrbitalPoints` are the public, main-cardioid
entry points. Use them in order when both a candidate and refined points are
needed; use `FractoCardinality` alone when only candidate detection is needed.
The low-level Newton solvers accept a supplied period and do not search for
cardinality.

```js
import FractoCardinality from "@fracto/sdk/FractoCardinality.js";
import FractoOrbitalPoints from "@fracto/sdk/FractoOrbitalPoints.js";

const focal_point = {
  re: "0.22068356910785347",
  im: "0.24323356211767094",
};

const detected = FractoCardinality(focal_point);
if (detected.status === "cardinality_detected") {
  const refined = FractoOrbitalPoints(focal_point, {
    cardinality: detected.detection.candidate_cardinality,
    cardinality_source: "sdk_critical_orbit_return_detector",
    newton_mode: "big_complex",
    precision_digits: 128,
  });
  // Inspect refined.newton_big_complex.point_list and validate the cycle.
}
```

For a valid point outside the main cardioid, either entry point returns
`FractoFastCalc.calc(re, im)` directly. It does not return the normal orbital
envelope in that branch; the calculator's `{ pattern, iteration, ... }` result
shape is preserved, and Newton is skipped even if a period was supplied.
Invalid coordinates return an `invalid_input` envelope.

Within the cardioid, `FractoCardinality` samples the critical orbit from zero
unless `options.seed` supplies another initial complex value, then detects
repeated gaps between local minima. Pass a seed as
`{ seed: { re: "0.25", im: "-0.125" } }` or `{ seed: { x: 0.25, y: -0.125 } }`.
The result includes the actual starting seed and marks the detector as
`seeded_orbit_return` or `critical_orbit_return`. Omitting `seed` preserves
the existing zero-start behavior. The default horizon begins at
4,096 iterations and adaptively doubles up to 262,144 until the heuristic
evidence gate passes or the cap is reached. `iterations`,
`maximum_detection_iterations`, `minimum_return_repetitions`, and
`adaptive_detection` can bound or control this work. A successful result means
`cardinality_detected`; `detection.candidate_cardinality` is still a numerical
candidate, and `detection.ambiguous` can remain true even when a candidate is
returned. Recurrence gaps can be distorted by finite-precision stagnation,
particularly when a critical orbit approaches an attracting fixed point.
Neither the candidate nor a zero recurrence error proves a primitive period.

`FractoOrbitalPoints` detects a candidate by default or accepts a positive
integer `cardinality` supplied by its caller. `cardinality_source` records that
provenance. Its `newton_mode` is `native`, `big_complex` (default), or `both`;
`precision_digits` controls BigComplex arithmetic up to 512 digits, while
`newton_limit` bounds Newton cycles. Decimal coordinate strings are preserved
in the BigComplex solver. Both Newton solvers default their root guess to zero. The low-level
BigComplex solver accepts `options.seed` (`{x,y}` or `{re,im}`) to use another
initial guess; this does not change detector inputs or pipeline defaults. They can converge to a lower-period root such as the attracting fixed point
even when a larger period was supplied. Repeated points and zero Newton step
must not be treated as confirmation of the requested period. Check the number
of distinct points, closure, and primitive period independently. More
arithmetic precision can reduce rounding but cannot change a Newton basin or
restore coordinate digits that were already lost before string input.

Direct SDK results retain detailed samples and diagnostics for analysis. The
data-server `/orbital_newton` HTTP response is deliberately smaller and omits
large detector arrays and detailed solver evidence; it is not a serialization
of the complete SDK result.

### Color and tile data

- `FractoColors.js` converts iteration and pattern data into display colors.
- `FractoCanvasBuffer.js` converts iteration and pattern buffers into pixels
  on a canvas-like 2D context. It supports scale, heat-map, and selected-level
  arguments without depending on React, application settings, or a backend.
- Server-oriented tile, cache, coverage, and stream modules remain available
  through explicit subpath imports; they are intentionally not loaded by the
  browser-safe root entry point.
- `FractoIndexedTiles.js` defines tile-set names and retrieves indexed tile information.
- `FractoCoverageUtils.js` counts compiled-index coverage without duplicating
  all shortcodes at startup. Membership Sets are built on the first coverage
  request; the compiled spatial index remains available for ordinary tile reads.
- `FractoTileData.js` loads manifests and packets, selects tiles in scope, and fills raster buffers.
- `FractoTileCache.js` retrieves and manages tile files. Remote-cache mode
  uses the configured HTTP tile origin and local disk cache; local-source mode
  reads from the mounted filesystem and does not load that network
  configuration. Remote mode accepts `FRACTO_TILE_REMOTE_BASE_URL` as an
  explicit setting. The root launcher may translate its own network configuration
  into this environment variable; the SDK never reads root configuration.
- `FractoIndexedTiles.js` loads tile short-code CSV listings. Local-source mode
  streams them from `FRACTO_TILE_SOURCE_DIR/manifest/` (including `indexed`,
  `interior`, and `blank` listings); remote-cache mode retains the configured
  HTTP listing source. Both paths currently materialize the parsed short codes
  for the callback API. A remote fetch or CSV-stream error marks the process
  unsuccessful so a tile-index refresh cannot publish an empty generation.
- `FractoTileSource.js` resolves and decodes authoritative tiles from a local
  `L<two-digit-level>/<short-code>.gz` source tree and validates the paired
  release manifest for local-source deployments. New schema-3 manifests bind
  the configured source generation to the compiled index fingerprint and a
  representative tile check; legacy schema-2 exact-inventory manifests remain
  supported. Other missing or invalid tiles are handled when requested.
- `FractoTileIndexCache.js` builds, validates, and loads the compiled tile-index cache used at startup. Local-source index metadata also records its paired source-generation identifier.
- `utils/StreamJson.js` streams JSON data from disk.

### Orbital pipeline contracts

- `OrbitalPipelineContracts.js` defines the transport-neutral vocabulary shared
  by orbital detection, Newton refinement, curve interpolation, waveform
  construction, and audio playback.

The canonical complex-point shape is `{ re, im }`. A `CurveSample` is
`{ t, C }`, where `C` is a complex point. A `WaveformSample` adds `value`, the
distance from `Q`, and may add a normalized `audio_value` in the range `[-1, 1]`.
The optional `OrbitalPipelineResult` envelope carries `focal_point`, `Q`,
`cardinality`, `orbital_points`, `curve_samples`, `waveform_profile`, and
diagnostic metadata. `to_complex_point()` is available only at input
boundaries to normalize legacy `{ x, y }` values; internal stages should use
`{ re, im }` consistently.

## Runtime considerations

The modules under `math/`, along with the core calculation and color utilities, are mostly self-contained. Node tile modules use explicit environment settings, filesystem storage and network access. Consumers supply their configuration; the SDK never imports their implementation or configuration files.

Some modules provide both named and default exports. Follow the exports in the
individual source file. `index.js` is the browser-safe root barrel; Node
consumers can also import explicit `.js` subpaths.

## Validation

From the repository root, run:

```powershell
npm run check
```

This checks repository JavaScript syntax, validates migrations, and runs the root Node test suite, including SDK math and selected service, authentication, deployment, and startup regressions. See the root `package.json` for the current test list.

Newton results now explicitly report `closure_reached`, `closure_error`, and
`closure_tolerance` (1e-7). Closure checks every transition, including wraparound;
BigComplex checks use its decimal precision. Failure has status
`closure_not_reached`, an empty `point_list`, and accepted `cardinality: 0`.
The supplied estimate remains `candidate_cardinality` for diagnostics only.
Callers must require `closure_reached === true`; an iteration-limit approximation
must never be rendered or counted as an orbital. Closure does not prove the
supplied primitive period or dynamical stability.

Best-iterate selection in BigComplex uses Decimal comparisons, not JavaScript
object comparisons, and saves the updated root estimate. This corrects stale
approximations caused by exponent-form comparisons and avoids constructing the
saved cycle from the pre-update iterated point. The formerly reported six-point
99.74% example now closes within tolerance after this correction; an insufficient
iteration budget remains explicitly rejected.

## Dynamic rays for selected periodic orbitals

`orbitals/FractoDynamicRays.js` exports `find_dynamic_rays(c, {points}, options)`
for bounded numerical dynamic-plane ray searches. It checks orbital closure,
repulsion, and connected-Julia evidence before searching periodic angles and
tracing their inverse Böttcher curves. Results include exact fraction angles,
complex-coordinate polylines, landing/precision diagnostics, and explicit
unsupported/no-result statuses. It does not claim to find every access or
produce parameter-plane wakes.

See [the algorithm and limitations](orbitals/RAYS.md). The published theoretical
basis is [Milnor, Astérisque 261 (2000)](https://numdam.org/item/AST_2000__261__277_0/)
and [Benini–Lyubich, AIF 64 (2014), polynomial case in §2](https://doi.org/10.5802/aif.2888).

The environment contract includes model categories material/component/area,
media, midi and character, relative library tier names and validated paginated
asset summaries. `character` (library tier `characters`, kind `model`) holds 3D
game characters such as the persona; it lives on `main` so every branch reads
the same catalog, since an unlisted category fails validation and an unlisted
tier directory reads as material. Construction
category (`model_category`) is separate from descriptive `category`. Legacy
registrations omit it and default to material; shared helpers perform no I/O.

Logical model folder paths use the shared normalize_model_folder validator:
empty for the category root, slash-delimited canonical names, up to eight levels,
64 characters per name and 512 overall. Traversal, absolute paths, empty segments,
colons, backslashes and control characters are rejected. Catalog views and model
summaries carry folder_path; legacy records without it remain at the root. Catalog
edits may omit it to preserve existing organization, or send empty to clear it.

FractoModelManagement.js defines bounded tree management requests and exact
folder-prefix matching. Folder actions are rename-folder, move-folder (new
`parent`, keeping the folder's name; never into itself or a subfolder) and
delete-folder. Model rename/archive extend the revision-checked catalog
edit and registration allowlists; resource paths and permanent IDs remain stable.

Archive callers may defer the no-model error with expand_asset_files(..., {allow_no_model:true}) while another service-owned codec runs. asset_model_paths applies the same safe-path and model-format ordering after expansion. Default ZIP/folder expansion remains strict.

`FractoComponentTools.js` also supports an exact `place-pattern` command with one
asset pin and up to 1,000 explicit instances (id, position, rotation, scale).
It expands into normal ungrouped document objects, preserving the document schema,
atomic batch semantics, instance/document/pin bounds and material checks. This
allows reviewed dense construction recipes to stay within small command batches.

Component v1 documents may carry `animation_speed`, a finite multiplier from 0
to 10. Omission means 1× and remains omitted during validation, preserving legacy
canonical bytes and proposal hashes. Zero pauses authored clips. It is component
content, included in JSON persistence, hashes and snapshot undo/redo, rather than
a camera or browser preference. Runtime consumers apply it to authored clip time.

The optional v1 `construction_description` string carries the component's readable
Markdown description, bounded by `COMPONENT_DESCRIPTION_LIMIT` (65,536 characters)
and the total document limit. It is stored with the model and included in hashes
and history. Omitted legacy fields remain omitted. Description edits do not
generate geometry changes; renderer consumers treat this string as inert data.

Authored objects can optionally include `motion:{algorithm:"facing-patrol-v1",
speed_mps,distance_m}`. `FractoComponentMotion.js` validates this exact bounded
shape and samples deterministic positions/facing from component time. Models walk
along their local +Z heading and turn 180° before returning, rather than sliding
  backwards. `facing-wander-v1` uses the same speed/distance fields but follows
  an ID-seeded circuit of varied-heading straight segments inside a local ellipse:
  forward span is `distance_m`, lateral radius is `distance_m/4`, centered halfway
  along the original heading. Chords stay inside that convex shelter region;
  positions are continuous at corners and the cycle seam, and facing matches
  segment velocity. Cached normalized paths are independent of frame order and
  sampling history. `component_motion_bounds` exposes a world-space envelope for
  either algorithm so streaming includes sideways travel. Component animation
  speed scales this clock too; zero pauses both
translation and clips. Missing motion preserves legacy documents and hashes.

An object's optional `animation_speed` (0–10) overrides the component clock for
that object's clips only. Omission inherits the component clock; an explicit 1
means native 1× playback, independently of component speed or pause. Patrol
translation still uses component time. The value is persisted, hashed and included
in undo/redo; legacy objects remain unchanged. Variant clip-rate multipliers apply
after selecting the object's explicit or inherited clock. Hiding the stage pauses
all rendering regardless of these authored rates.

`COMPONENT_MATERIAL_LIMIT` in `FractoComponentTools.js` bounds a component to 128
distinct pinned material revisions, allowing complete unique-part collections
such as the 84 extracted rocks. The UI uses that same limit and resolves pins
four at a time; the 1,000-instance document bound remains in force.

`game/` holds executable game rules shared by the UI, the AI service and tests
(`@fracto/sdk/game/*.js`); design lives in the root `game/` folder (ADR-0024). The first
modules are `BoxingDayRules.js` and `BoxingDayEngine.js`: the rules of Boxing Day chess and
a computer opponent with five difficulty levels. See [game/README.md](game/README.md).
