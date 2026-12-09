# ADR-0012: Asset provenance — creators recorded for third-party sources, Fracto creations declared at import

- **Status:** Accepted
- **Date:** 2026-12-09
- **Decided by:** user
- **Affects:** asset server (`environment/provenance.js`, `import.js`, `catalog.js`,
  `scripts/provenance_report.js`, `scripts/apply_provenance.js`); ui import dialog;
  `PROJECT_GUIDELINES.md` "Asset provenance"; `deploy/DEPLOYMENT_CHECKLIST.md`
- **Supersedes:** none
- **Sources:** user, 2026-12-09 (three messages in the decisions chat); LOG 2026-12-06
  [ai-persona] "Attribution for the first character asset (`person`)"; ADR-0010

## Context

The `person` character (a third-party scan) had to be abandoned because it could not
be properly attributed. Every import started with attribution status `unresolved`,
including assets Fracto made itself (the concierge was recorded as "Creator and
license details need review"). On 2026-12-09, 86 of 178 active (not archived)
assets had attribution status `unresolved`. Most assets will mix sources: work often starts from a basic third-party object that
Fracto then alters (for example a new texture or reshaped geometry).

## Decision

1. **Preference:** original assets first; purchased or open-source assets are also fine.
2. **Third-party sources need actual creator information** (creator, licence, source).
   An asset whose creator cannot be established is not used.
3. **Fracto creations are declared at import**, not left `unresolved`:
   - Fracto pipelines write a `fracto-provenance.json` next to the exported model
     (origin `fracto-original`, `mixed` or `third-party`, plus a list of parts with
     their own creator/licence/source); the asset server reads it during the import.
   - The import dialog's "Fracto original" checkbox covers assets made entirely
     from scratch.
   - Mixed assets are recorded as `mixed`, creator Fracto, with every third-party part listed.
4. **Missing details flag, never block.** They are listed by
   `scripts/provenance_report.js`; `--final` fails while any remain and is the gate
   before the game's final publication (deployment checklist). Lab work and earlier
   deployments continue.
5. **Ask while editing.** When an agent edits an asset whose origin is not clear from
   its name or record, it asks the user for a hint and records the answer (with
   `scripts/apply_provenance.js` or the catalog details). Diligence up front avoids
   replacing assets later for lack of provenance.

## Licence for Fracto creations (user, 2026-12-09)

- Fracto creations are licensed **CC BY 4.0 International**: a Creative Commons licence
  that requires attribution, as the user asked. Declared Fracto creations get it by
  default, with a credit line following Creative Commons' recommended Title, Author,
  Source, Licence form, naming each third-party part and noting that Fracto modified it.
- The asset server's `ASSETS-LICENSE.md` states the licence and its scope (Fracto's
  contribution only; third-party parts keep their terms; the Fracto name and logos
  are not licensed). `CREDITS.md` is generated from the records
  (`scripts/generate_credits.js`) for the game's credits.
- Third-party parts under NonCommercial or NoDerivatives terms cannot ship in a CC BY
  asset; ShareAlike parts would make the whole asset CC BY-SA. The report flags both.
- Code stays under its own licence (the repositories carry GPL-3.0 `LICENSE` files;
  their `package.json` files say ISC, an inconsistency not resolved here).

## Options considered

- **Block imports without complete provenance** — rejected by the user: omissions
  must not block progress, only be resolved before final publication.
- **Only a checkbox, or only a provenance file** — both were adopted: the file for
  Fracto's pipelines (fully automatic, can list parts), the checkbox for assets
  brought in by hand.
- **CC BY-SA 4.0** (attribution plus share-alike) — not chosen: it would oblige
  derivatives to use the same licence and complicates mixing with other terms.
- **CC BY-NC 4.0** (no commercial reuse) — not chosen; others may reuse Fracto's
  assets commercially with credit.

## Consequences

- The `provenance` section (origin, declared_by, declared_on, parts) stays in
  `asset.json`; it is not in the SDK catalog view, so it is not listed or sent to the
  data service, and the UI does not show parts yet.
- Catalog attribution edits keep the status of declared originals.
- The concierge was declared `mixed` on 2026-12-09 with 6 third-party MakeHuman/MPFB
  parts (`Claude outputs/characters/concierge-provenance.json`, copied next to the GLB
  by `export_concierge.py`); its open gaps are in the report.
- 2026-12-09: the concierge (mixed), the three stone wall blocks (Fracto originals)
  and the stone pillar and lintel (mixed: Fracto geometry, ambientCG Granite003A
  texture) were declared with CC BY 4.0; their `license-decision` checklist items
  were closed.
- Not covered yet: MIDI imports (no declaration), showing provenance in the UI, and a
  verification step for recorded third-party attribution.
