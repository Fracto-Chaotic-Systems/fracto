# ADR-0036: Movements are built from one another

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decided by:** user (that it must be so); the four ways and their form by the docent-characters thread
- **Contributors:** user (principle); Claude Opus 5.6 (`claude-opus-5-6`: design)
- **Affects:** asset-server `populations/<species>/movements/`, `skills/character-archetype/scripts/`, ui `games/population/`
- **Supersedes:** nothing; builds on ADR-0027 (shared kit) and ADR-0031 (scripts)
- **Sources:** user, 2026-12-27: "there should always be a way to systematically build on what has been done in the past, not just for the sake of consistency, but also for
  efficiency, so that we don't end up repeating ourselves or missing the propagation of changes in composite forms"

## Context

Movements had begun to contain one another: the drop is in delight, the hop looks at the carpet, the eye roll folds the ears as withdraw does. Each was
put together in its own way, and when delight changed, the drop did not (2026-12-27).

## Decision

Before a movement is made, look for what it can be built from. There are five ways, from the most to the least automatic:

1. **Layer** (`over`): holds only its own joints and values, and is laid over another movement when it is played. Nothing is copied. For whatever can happen during something
   else: gestures of the arms, looks. It can be laid over any movement, and over another layer. **Postures** (added 2026-12-27) are layers that lie between the two and last as long as the gesture: walking, torso to the left, waving.
2. **Script** (ADR-0031): movements one after the other, by name.
3. **Rule**: what must fit the individual (feet on the floor, fingertips that meet, eyes on a point, fingers that lie on the palm) is said once and worked out by the game for every docent.
4. **Expression** (added 2026-12-28): what a smile is, is said once by name (`movements/expressions.json`), can be made from other expressions, and is worn by movements, that only say when and how much. Nothing
   is copied. The user: "make sure that changes to the smiles propagate through the future movements and scripts, because that's an area that will require lots of work later on (for speech, as well as general expressions)".
5. **Borrowed part** (`uses`): a movement takes a part of another when it is made (the ears of withdraw, the rolling hair of delight). The file names its source with a
   fingerprint. `motion.py` makes all of them anew in the right order, and a test of the asset server fails while one is older than its source.

What several makers need is in `motion.py`; poses of the arm and shapes of the hand are named once in `arms.py` and used in many gestures.

## Options considered

- **Every combination as a file of its own:** greeting times standing, walking, running, each to be made again after every change.
- **Everything as a layer:** the drop's blinks depend on when it lands; such parts have to be fitted in time and are better borrowed.

## Consequences

- A change of the walk shows at once in a greeting while walking (since 2027-01-01 the greeting is a sign, ADR-0043, laid over the walk in the same way). After a change of a movement that others borrow from, run `motion.py`; the test says so if it is forgotten.
- Poses, hands and borrowed faces make a new gesture an entry of data. A meeting of two docents (a fist bump) will need a new rule, not a new kind of movement.
- The older parts made in Blender (`controls.py`) still copy; they are moved over when they are next touched.
