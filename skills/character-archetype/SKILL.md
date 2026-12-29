---
name: character-archetype
description: "Design a character species or type as an archetype file and build any number of unique, rigged, dressed individuals from it in Blender (MPFB/MakeHuman base, Rigify controls, 52 ARKit expressions, GLB export). Use for new Fracto characters, for changing the docents, and for populations of similar but individual characters."
---

# Character archetypes and populations

One **archetype file** holds the design numbers of a species. A **builder** turns
(archetype, world, individual) into a finished character. Never sculpt an individual by hand:
change a number or teach the builder something, then rebuild. Every individual is reproducible
from its name alone.

Worked example: the docents, `game/characters/docents/archetype.json`, character file
`game/characters/C-0003-docents.md`.

## Before starting

- Read the character's file in `game/characters/`. Its "Decided" section outranks this skill.
- Blender 5.3 must be running with the MCP add-on, MPFB 2 and Rigify on. MPFB needs the
  MakeHuman system assets and the `faceunits01` pack (already installed on this computer).
- The scripts are in `scripts/`. In Blender:

```python
import sys; sys.path.insert(0, r"D:\mediaplex\fracto\skills\character-archetype\scripts")
import session; bc, studio = session.reload_all()
A = r"D:\mediaplex\fracto\game\characters\docents\archetype.json"
T = r"D:\mediaplex\fracto\Claude outputs\characters\docents\textures"
rig, controls, meshes = session.fresh(bc, A, world=5, individual=1, textures=T)   # one, with controls
rigs = session.lineup(bc, A, [(9, n) for n in range(1, 6)], textures=T)           # a family
file, check = session.deliver(bc, A, 5, 1, r"...\export", textures=T)              # build, animate, export
```

`session.fresh` and `clear` remove only what this toolkit built. One build takes about 8 s, with
controls and export about 18 s. With controls allow about 20 to 30 s.
**Keep one call under about two minutes** (four builds); a longer
call times out here but goes on in Blender, so check the scene before repeating it.

## Workflow for a new character

1. **Words to genes.** Turn each stated trait into a gene or a constant. Record the user's words in
   the character file and what you made up under Suggestions.
2. **Copy the nearest archetype** and edit it. Set `base` first with all ranges at 0, until the
   average individual is right. Then open the ranges: `world` (what a family shares), `even` (anyone,
   the whole range) and `individual` (mostly near the middle).
3. **Check without Blender:** `python scripts/verify_archetype.py <archetype.json>`.
4. **Build one, look at it** (`session.sheet`: front, three-quarter, face). Fix the largest fault, repeat.
5. **Build a row across families and a row inside one family.** Decide first what a family should share. If
   families look alike, widen `world`; if members look too alike, move `world` into `even`. Docents share only their clothes (ADR-0029).
6. **Test it moving**, not only at rest: crouch, reach, blink, jaw, smile. Rest poses hide rig faults.
7. **Export and read the file back** (`check["ok"]`, then import the GLB and look at it).
8. **Import a single character that is accepted** into the asset library with `scripts/import_characters.js` (asset server) and a
   list of its own (`fracto-character-list/1`); new versions go through `replace_model_file.js`.
9. **For a whole population, ship a kit, not models** (ADR-0027): `character_kit.py`, `character_moves.py`, `population.py`; the
   steps are in `game/characters/docents/README.md`. Judge individuals in the app.
10. Update the character file, its archetype README and the memory files.

## Muscles, bones and tendons under the skin

`scripts/anatomy.py` shapes them on any body made here, from lines described in `scripts/anatomy.json` (points on the
template, half width, height, kind: muscle, tendon, bone or hollow). To add one:

1. Look up its origin, insertion and course, and note the sources in `anatomy.json`. Enter rough points, left side only.
2. `python anatomy.py lay <kit folder> <form>` sets the points on the skin.
3. Name the form in `shape_fields.SHOWN`. Run `refit_skin.py` on a **copy** of the installed kit, always from the same starting
   kit, with the earlier `shape_fields.py`, `anatomy.py` and `anatomy.json` from git, together in one folder. It takes seconds and makes finer skin where needed.
4. Look at it in the app from the front, half side and side, at rest and moving. Then install the kit.

**A muscle is one soft spindle:** thin at both ends, fullest in the middle, under skin, fat and sheet muscles (`cover`). It swells, it does not
crease: no grooves, no separate heads or cords unless the user asks for them. Sharp edges belong to bone.
Where it meets a bone it comes to a point, so that the two stay distinct: give the part a `cover` of its own, one number for each point, thinner toward the tendon.

Lay the line for the species, not only for the template: a docent's jaw overhangs the neck, so its neck muscle turns back
sooner than a human's. What the clothes have to follow (broad mass) belongs in `shape_fields.nape` and needs a full rebuild.

## Design rules

- Reference characters set proportions and mood only. Build an original: do not reproduce the
  features that make a film character recognisable.
- A family needs a sign of identity besides colour (I-0007). The docents have the torch-coloured hair
  swatch and the tunic, both told by colour; their clasp was withdrawn because the species wears no jewellery.
- Hair, ears and dress carry lore. Check the character file before adding anything decorative.
- Gender is two genes, `masc` and `fem`, each 0 to 1 and independent, so a character can have the
  qualities of both, either or neither.
- Keep `t:` weights near -1..1. Bigger changes of proportion belong in `shape_fields.py`.

Read [references/pipeline.md](references/pipeline.md) before changing the builder: it says how each
part works, what was tried and failed, and how to add garments, hair styles, bones and clips.

## Attribution

Whoever makes or changes a character, person or agent of any origin, is recorded with it: a row in `game/CONTRIBUTORS.md`,
`contributors` in the header of its file in `game/characters/`, and a commit trailer with the exact model designation
(`PROJECT_GUIDELINES.md`, "Attribution of contributions"; ADR-0035). A model that is not known is "not recorded".
