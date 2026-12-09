# ADR-0011: Facial expressions are catalog records of ARKit weights, not edited shape keys

- **Status:** Accepted
- **Date:** 2026-12-07
- **Decided by:** user
- **Affects:** SDK `FractoExpressionCatalog.js` and category `expression`; asset-server
  expression routes; ui expressions page; `persona.blend`
- **Supersedes:** none
- **Sources:** LOG 2026-12-07 [ai-persona] (smile options, "Expression catalog (new
  category `expression`…)", commits root `7b2973d`, asset `250edd6`/`e1aa918`, ui `bc68d3f`)

## Context

To strengthen the concierge's smile, the `mouthSmileLeft/Right` shape keys were
symmetrized and scaled ×1.3. The user found the boosted smile creepy and asked for
a catalog of expressions with room for variants.

## Decision

- The ARKit shape keys stay as authored by MPFB (the boosted smile was reverted).
- An expression is a catalog record in category `expression` (kind "expression"): a
  recipe of ARKit weights, previewed on a chosen character. Variants are separate
  records with a `parent_id` and carry their own strength. A PNG thumbnail is the only
  runtime file.
- 20 expressions were seeded (neutral, blink, smiles and smile variants, emotions,
  visemes AA/OO/EE/MBP, cheek puff, tongue out).

## Options considered

- **Tune expressions by editing the shape keys themselves** — rejected: the user found
  the ×1.3 smile creepy and asked for a catalog with variants instead.

## Consequences

- Any character with ARKit-named morph targets can play the same expression records.
- Shape-key fixes (mouth, teeth, lashes) are still made in `persona.blend` and
  re-exported; expression thumbnails then need re-rendering.
