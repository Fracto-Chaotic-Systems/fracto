# Deployment checklist

Everything that must be settled before a production deployment, collected in one
place as it is discovered. Add an item as soon as it is known; tick it when it is
done and verified (and remove a matching `deployment_todo` from its asset record).

Asset items are also recorded in the asset's `asset.json` as
`deployment_todo: [{ id, added, item }]`. List each one here as
`` `asset-id` · todo-id ``. `npm run deploy:checklist` reports open items and fails
when an asset record's item is missing here or ticked while still open.

## Future EC2 administration

- [ ] Before exposing lab configuration or mesh sharing on EC2, enable authenticated
  administrator access and disable anonymous lab bypasses. Verify anonymous config
  requests fail; configure HTTPS and explicit peer credentials/read opt-in.
  Lab server identities and level assignments continue to prevent duplicated work.

## Mesh v3 rollout

- [ ] Verify the coordinated v3 launch configuration and pinned numerical
  snapshots on every operator.
  Deploy matching SDK, tiles, admin and UI revisions together. Test the
  Mesh v3 protocol by synchronizing files between the two servers. Verify the
  mesh inventory and validation receipts before enabling production. Preserve shared settings and existing production
  volumes. The development flight sample is local only.
- [ ] Verify mesh-volume free space and SQLite-compatible local locking/fsync
  before first startup migration. Retain legacy inventory metadata. Provide enough
  admin temporary-plan space (`FRACTO_MESH_SYNC_PLAN_DIR`) for the expected transfer
  count. Before claiming 70-million-mesh capacity, measure full-scale inventory,
  preflight duration, disk usage and transfer throughput; regression tests cover
  500,001 records with bounded buffers, not a complete 70-million-mesh deployment.

## Assets

- [ ] `coding-chameleon` · attribution — before final game publication, confirm creators, source and licensing for the model and reference images.
- [ ] `coding-chameleon` · scale-and-textures — verify real-world scale and texture roles before production use.
- [ ] `duck` · attribution — before final game publication, confirm creators, source and licensing for the model and reference images.
- [ ] `duck` · scale-and-textures — verify real-world scale and texture roles before production use.
- [ ] `elephant` · attribution — before final game publication, confirm creators, source and licensing for the model and reference images.
- [ ] `elephant` · scale-and-textures — verify real-world scale and texture roles before production use.
- [ ] `teapot` · attribution — before final game publication, confirm creators, source and licensing for the model and reference images.
- [ ] `teapot` · scale-and-textures — verify real-world scale and texture roles before production use.

- [ ] `camaro` · attribution — before final game publication, confirm creator, source and license for the imported model.
- [ ] `camaro` · scale-and-textures — verify real-world scale and texture roles before production use.

- [ ] **Final game publication only:** asset provenance is complete. In
  `servers/fracto-asset-server`, `node scripts/provenance_report.js --final` must
  pass: every third-party asset and part has its creator, licence and source, and
  every Fracto creation has its licence decided (`docs/decisions/0012-asset-provenance-policy.md`).
  Gaps do not block lab work or earlier deployments.
- [x] `stone-pillar` · authentic-texture — done 2026-11-28: ambientCG Granite003A (CC0).
- [x] `stone-lintel` · authentic-texture — done 2026-11-28: ambientCG Granite003A (CC0).
- [ ] `stone-pillar` · texture-source — confirm Granite003A's ambientCG page and CC0 license; record source_url.
- [ ] `stone-lintel` · texture-source — as above.
- [ ] `stone-wall-block-large` · authentic-texture — generated placeholder stone texture; replace with an authentic, attributed texture.
- [ ] `stone-wall-block-medium` · authentic-texture — as above.
- [ ] `stone-wall-block-small` · authentic-texture — as above.
- [ ] `torch-room-01` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-03` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-05` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-07` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-09` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-11` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-13` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [ ] `torch-room-15` · authentic-texture — approve or replace the generated granite and regenerate the room.
- [x] `stone-pillar` · license-decision — done 2026-12-09: Fracto creations are CC BY 4.0 (ADR-0012).
- [x] `stone-lintel` · license-decision — done 2026-12-09: Fracto creations are CC BY 4.0 (ADR-0012).
- [x] `stone-wall-block-large` · license-decision — done 2026-12-09: Fracto creations are CC BY 4.0 (ADR-0012).
- [x] `stone-wall-block-medium` · license-decision — done 2026-12-09: Fracto creations are CC BY 4.0 (ADR-0012).
- [x] `stone-wall-block-small` · license-decision — done 2026-12-09: Fracto creations are CC BY 4.0 (ADR-0012).
- [ ] `ground-079s` · texture-source — confirm Ground079S's ambientCG page and CC0 license; record source_url.
- [x] `fire-torch` · attribution — done 2026-12-29: replaced by Fracto's own design, CC BY 4.0 (ADR-0040).
- [x] `fire-torch` · scale-metadata — done 2026-12-29: the new model is made in meters.

### Characters

- [ ] `person` · likeness-consent — 3D scan of a real, unnamed person ("portrait of model 2.0" by 3130, CC BY 4.0); the license does not cover her likeness. Do not ship her face as the speaking persona without her consent or a model release; reference/placeholder only.

### Media (Game Play TV screens)

- [ ] `screen-fractal-0495` · provenance — Confirm who made the fractal render 0495.png (likely a Fracto render) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-flyer-58` · provenance — Confirm the right to show the scanned Kenny Holladay concert flyer (58.jpg) publicly; its artwork and photo belong to their makers.
- [ ] `screen-house-1` · provenance — Confirm who made the house photo House1.jpg and that it may be shown publicly; record the creator and licence.
- [ ] `screen-are-we-not-mad` · provenance — Confirm who made the sketch Image3.jpg ('ARE WE NOT MAD') and that it may be shown publicly; record the creator and licence.
- [ ] `screen-piano-interior` · provenance — Confirm who made the piano interior photo 'In Process 2.jpg' and that it may be shown publicly; record the creator and licence.
- [ ] `screen-masks-logo` · provenance — Confirm who made the masks drawing Logo.jpg and that it may be shown publicly; record the creator and licence.
- [ ] `screen-pink-flower` · provenance — Confirm who made the flower photo 'Pink Flower.jpg' and that it may be shown publicly; record the creator and licence.
- [ ] `screen-color-wheel` · provenance — Confirm who made the colour-wheel screenshot of 2025-02-20 (and what it shows) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-q-neg-formula` · provenance — Confirm who made the formula screenshot of 2026-09-27 and that it may be shown publicly; record the creator and licence.
- [ ] `screen-toggle-switches` · provenance — Confirm who made the toggle-switch screenshot of 2026-11-16 (the photo inside it may be a stock image) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-starry-night-drawing` · provenance — Confirm who made the drawing 'Starry Night.jpg' (artist unknown) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-porthole` · provenance — Confirm who made the interference pattern porthole_1024.png (likely generated) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-light-streaks` · provenance — Confirm who made the video 13.10.13-06 (converted from an AVI original) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-ntsc-ink` · provenance — Confirm who made the video ntsc.003.upperleft.9x (converted from an AVI original) and that it may be shown publicly; record the creator and licence.
- [ ] `screen-rainbow-flight` · provenance — Confirm who made the video rbFlight and that it may be shown publicly; record the creator and licence.

## Code and compliance

- [ ] Authentication personal-information gap recorded in `AUTHENTICATION.md` is not fixed yet.
- [ ] The Game Play TV's static-burst title card (`CrtStaticFlash.js`, AppText) names the band Hüsker Dü; decide whether to keep it publicly.
- [ ] Remote coverage-classification fallback in `sdk/FractoCoverageUtils.js` was due for review on 2026-10-04 (see its README).
