# ADR-0037: The docents share one measured hand

- **Status:** Accepted
- **Date:** 2026-12-28
- **Decided by:** user (a ready-made hand, its finger lengths accepted, open-source or low-cost); the choice of MHR proposed by the docent-characters thread and accepted
- **Contributors:** user (principle); Claude Opus 5.6 (`claude-opus-5-6`: study, design, making)
- **Affects:** asset-server `populations/docent/kit/` (`hands`), ui `games/population/KitHandShape.js`, `skills/character-archetype/scripts/mhr_hands/`
- **Supersedes:** nothing; ends the filming of hands (same day)
- **Sources:** user, 2026-12-28: "We may have to accept that digit length of the models has to be accepted due to the precise regulation of lengths when the fist and thumb-to-tip positions are attempted"

## Context

Fists of the docents did not close, and finger and thumb did not meet. Shapes measured on films of a hand did not help. The reasons were in the hand itself: the ends of the
fingers were some 20 percent too long, a gene changed the fingers by up to 18 mm, and the skin followed the joints badly. The number of points was not the reason.

## Decision

All docents have the hand of MHR (Momentum Human Rig, Meta, Apache License 2.0): its shape, the places of its joints and how its skin follows them, laid on the docents' own skin with its nails. It is set on
each wrist in the size the genes give (`hand.scale`), a little broader or slimmer; the lengths of the fingers to one another are the same for everyone. Shapes of the hand are solved once, by touch, and named.

## Options considered

- **NIMBLE** (MIT licence, with skin textures): not tried; its files are only on Google Drive.
- **Anny** (Apache 2.0, all ages): the same MakeHuman hand the docents had. Useful for the proportions of the young.
- **MANO, Handy:** for research only, not for a game.
- **Bought hands** (about $10 to 70; "handz", $29, 21 hands): single or cartoon-like.
- **Splatted hands:** those found are built on MANO; none ready-made with a free licence.
- **MHR's own corrections at bent joints:** 1 to 2 mm at the fingers, up to 6 mm at a far-bent thumb; left out, as they would cost every docent more shapes.

## Consequences

- The gene `t:hand-fingers-length` no longer changes hands.
- A newly built kit has the old hands until `mhr_hands/` has been run on it.
- A new shape of the hand (fingerspelling, holding things) is solved in `poses.py` and named in `arms.py`.
- MHR must be named in the credits of the game, and its licence shipped with the kit.
