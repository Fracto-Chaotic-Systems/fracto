# ADR-0039: Things are held by a handle, and belong to the movement

- **Status:** Accepted
- **Date:** 2026-12-29
- **Decided by:** user (a torch without its mount, in the size of the hand, held high and clear of the hair); the way it is built by the docent-characters thread
- **Contributors:** user (idea); Claude Opus 5.6 (`claude-opus-5-6`: design, making)
- **Affects:** asset-server `populations/<species>/`, `models/ingredients/hand-torch`, ui `games/population/KitThings.js`, `skills/character-archetype/scripts/`
- **Supersedes:** nothing; builds on ADR-0036 (layers) and ADR-0037 (one measured hand)
- **Sources:** user, 2026-12-29: "Remove the mount for this motion and scale the torch to fit the docent's hand size. The torch should be held high, and away from the hair"

## Decision

- **The kit knows how a handle lies in a hand** (`hands.handles`), found together with the shape of the hand that closes around it. It holds for every docent, in the size of its hand.
- **A thing to be held is a model of its own in the library**, with its origin in the middle of the grip and Y along the handle, in metres for the kit's hand. It needs no other data.
- **The movement says what is held** (rule `holds`), in which hand, when it is there and when it burns. Nothing is attached to a docent for good.
- **What is held stays held under other gestures** (`steady`): a docent can walk, carry a torch and wave.
- A pose may name what is held instead of the direction of the hand (`holds` in `POSES`, `arms.py`): the hand turns so that the thing points that way, with the wrist bent as little as possible.

## Options considered

- **The torch as part of a docent's own model:** every docent would pay for it always, and other things would each need the same work.
- **A file for every combination** (walking with a torch, waving with a torch): against ADR-0036.
- **A light for every flame:** each costs all surfaces in the picture. The nearest three get the lamps the stage has already.

## Consequences

- A lantern, a staff or a book needs a model with its grip at the origin, a shape of the hand if none fits, and an entry in `arms.py`.
- Two things in two hands work; passing something from docent to docent needs a rule of its own.
- `hand-torch` is made from `fire_torch`, bought from TurboSquid ("Fire Torch" by michael_egy; origin given by the user, 2026-12-29). Its licence limits WebGL games and passing on the files. That must be settled before it is published.
