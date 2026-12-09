# ADR-0010: Concierge character — original MPFB character built in Blender, shipped as GLB

- **Status:** Accepted
- **Date:** 2026-12-07
- **Decided by:** user
- **Affects:** `Claude outputs/characters/persona.blend` (not in git); asset-server
  `models/characters/`; ui characters page
- **Supersedes:** none
- **Sources:** LOG 2026-12-06 [ai-persona] "Attribution for the first character asset
  (`person`)"; user, 2026-12-09 (why the scan was abandoned); LOG 2026-12-07 [ai-persona] "Blender + MPFB character pipeline; first
  persona base mesh"

## Context

The persona (ADR-0009) needs a face that can carry expressions and lip-sync in a
game engine. A first imported character, `person`, is a photogrammetry scan of a
real, unnamed person: no skeleton or morph targets, and a likeness-consent item on
the deployment checklist.

## Decision

- An original character made with MPFB in Blender 5.3: androgynous, about 20s,
  realistic. Named **concierge**.
- The working `.blend` stays in `Claude outputs/characters/` (not in git); only the
  exported GLB goes into the asset server's `models/characters/`.
- Face rig: the 52 ARKit shape keys (MPFB faceunits01) on the body, a `game_engine`
  rig (53 joints). Separate face parts (teeth, tongue, mouth lining, lashes, brows)
  get keys with the **same ARKit names**, driven by the body keys, so GLB morphs stay
  in sync by name.
- Export with `Claude outputs/characters/export_concierge.py`, because MPFB's own
  export fails on Blender 5.3 with shape keys.

## Options considered

- **The `person` scan** — abandoned because it could not be properly attributed
  (user, 2026-12-09). This led to the asset provenance policy, ADR-0012.

## Consequences

- Export rules learned: set all shape-key values to 0 before export (the first GLB had
  every expression fully on); one model per import folder (the asset server picked a
  backup GLB from the same folder).
- Replacing a model in the catalog uses `scripts/replace_model_file.js` (revision-checked).
- The concierge is a Fracto creation, declared `mixed` (ADR-0012): it is built from
  third-party MakeHuman/MPFB parts (base mesh, faceunits01, eyes, hair, brows, lashes),
  which keep their own creator and licence records. faceunits01's licence is not stated
  in its zip (confirm before shipping); CC-BY parts need credit. Open items are in BACKLOG.
