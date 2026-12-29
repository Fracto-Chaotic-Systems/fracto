# Hands from MHR

The docents' hands (user, 2026-12-28): a measured, ready-made hand whose finger lengths are taken as they are, so that a fist and thumb to
fingertip close exactly on everyone. The hand is that of **MHR, the Momentum Human Rig** of Meta (https://github.com/facebookresearch/MHR,
Apache License 2.0), fitted by Claude Opus 5.6 (`claude-opus-5-6`). Its form is kept in the kit (`hands`, with `from`); its files are not in the repository.

Run in this order, on a copy of a kit **without** `hands` (the one in git before it was added, or a newly built one), from a folder with MHR's `assets`:

| File | What it does |
| --- | --- |
| `model.py` | Opens MHR and names what belongs to the right hand. Says what to install. Used by the others. |
| `rest.py` | Puts MHR's hand in the pose of the docents' hand at rest: joints, the way fingers point, the way nails face. |
| `skin.py` | Lays the kit's own skin of the hand on it, nails kept, and takes over how MHR's skin follows the joints. The left hand mirrors the right. |
| `poses.py` | Solves the shapes `fist`, `pinch`, `point`, `a` by touch. For another shape, add it here; movements then name it (`SHAPES` in `../arms.py`). |
| `grip.py` | Solves a hand around a handle (`grip`) and finds how the handle lies in it. Thickness in mm as argument, 32 for the torch. |
| `add_shape.py` | Adds shapes solved since to a kit that has the hands already, without touching them: `python add_shape.py grip`. |
| `into_kit.py` | Writes all of it into the kit. |

    KIT=<kit folder> HANDS_WORK=<folder> python rest.py     (then skin.py, poses.py, into_kit.py)

After that run `motion.py`. The app sets the hand on each docent: `KitHandShape.js` in the UI. No Blender needed. Fingers turned by 90 degrees would in MHR
also bulge by 1 to 2 mm (the thumb up to 6); that is left out. MHR has no ages; for a youth, scale the hand and shorten the bones (tried 2026-12-28, the pinch closed too).
