# docents

Working design data for [C-0003](../C-0003-docents.md).

| File | Purpose |
| --- | --- |
| `archetype.json` | The docent species as numbers: 107 genes with their base value, how far a world's family may drift, and how far one docent may drift from its family; which traits are linked; the worlds' hues. |
| `hairstyles.json` | The hairstyle inventory: twelve ways docent hair grows, each a few flow weights with a one-line description. Independent of the archetype, which only deals them out. |
| `gestures.json` | What hair and ears do together in each state of mind: one definition for every docent, with timing. `hold` repeats for as long as the feeling lasts. |
| `library.json` | What is in the app's asset library: name, folder, description and tags of the eight docents and twelve hairstyles, and where their built files come from. |

Edit `archetype.json` to change what docents look like. `python skills/character-archetype/scripts/verify_archetype.py
game/characters/docents/archetype.json` (from the root) checks it. The builder and workflow are in
[skills/character-archetype](../../../skills/character-archetype/SKILL.md).

To settle a world's look, put its values under `worlds`, for example
`"14": { "hair.v": 0.9, "cloth.v": 0.8 }`. Until then a world's look comes from its random
seed and is a `placeholder`.

The accepted models are version controlled in the asset server, `models/characters/docent-world-NN/`
and `docent-hair-<style>/` (GLB, provenance, and the `genome.json` or `hairstyle.json` that rebuilds it).
In the app they are under games, characters, in the folders `docents` and `docents/hairstyles`.

To publish rebuilt docents and hairstyles as new versions (model, recipe and provenance together), from the
asset server: `node scripts/import_characters.js --update "what changed" ../../game/characters/docents/library.json
"../../Claude outputs/characters/docents"`. Unchanged ones are left alone.
To add new ones, export them, add entries to `library.json` and run
`node scripts/import_characters.js ../../game/characters/docents/library.json "../../Claude outputs/characters/docents"`.
Hairstyle busts are exported with `session.hair_bust(bc, A, "<style>", r"...\export_hair", textures=T)`.

The Blender working files are not in git: `Claude outputs/characters/docents/` holds `docents.blend` (one docent per
torch world, with animator controls), `export/`, `export_hair/` and `renders/`.

## Working on the hairstyles

A style is a set of weights (its file explains each). To add one, copy the nearest entry, rename it and
change two or three weights. See it on one head, from three sides, in Blender:

```python
session.hair_lab(bc, studio, A, ["heron", "my_new_style"], r"...\renders\_wip\lab", textures=T)
session.clear_view(rig)   # share of ears, lobes and face hidden by hair; should be near 0
```

Accept a style only if it is elegant at every age (try `age=0.55` and `age=0.93`), leaves face, ears and
lobes free, and still looks itself when startled (`rig["hairAlert"] = 1`). Every added style changes how
styles are dealt within each world, so add them in batches. The current inventory is pictured in
`Claude outputs/characters/docents/renders/hairstyle_inventory.jpg`.
