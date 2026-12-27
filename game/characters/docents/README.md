# docents

Working design data for [C-0003](../C-0003-docents.md).

| File | Purpose |
| --- | --- |
| `archetype.json` | The docent species as numbers: 152 genes with their base value and their spread: `even` (any docent, the whole range), `individual` (mostly near the middle), `world` (shared by a world: only the clothes); which traits are linked; the worlds' hues. |
| `hairstyles.json` | The hairstyle inventory: twelve ways docent hair grows, each a few flow weights with a one-line description. Independent of the archetype, which only deals them out. |
| `swatches.json` | The swatch, a thin ribbon of torch-coloured hair: where on the skull it can sit, how strong its colour, and what it does in each movement. |
| `gestures.json` | What hair and ears do together in each state of mind: one definition for every docent, with timing. `hold` repeats for as long as the feeling lasts. |
| `music/` | The clans' harmonic speech: numbers and sound (I-0027). |
| `library.json` | What is in the app's asset library: name, folder, description and tags of the eight docents and twelve hairstyles, and where their built files come from. |

## The population

There is one docent for every emblem (158 in configuration C). They are assembled in the app from one shared kit
(ADR-0027) and are reviewed on the page games, **docents**: look, play movements, move the sliders, approve or mark "needs work",
save. Reviews are kept in the asset server, `populations/docent/edits.json`.

**To add a characteristic:** add a gene to `archetype.json` and let the builder use it (`shape` for form, a colour layer in
`character_kit.COLOURS` for colour). Then rebuild the kit and run the population again:

```python
import session; session.reload_all(); import character_kit as ck, character_moves as cm
P = r"D:\mediaplex\fracto\servers\fracto-asset-server\populations\docent"
job = ck.Kit(A, P + r"\kit", T); job.start()     # about 12 minutes, in the background; job.status()
cm.write_all(A, P + r"\movements", T)            # when movements changed, or the reference body did
```

`python skills/character-archetype/scripts/population.py game/characters/docents/archetype.json game/worlds
servers/fracto-asset-server/populations/docent/population.json` (from the root) gives every docent the new gene. Nobody else's looks
change, no one moves to another emblem, and reviews stay. The slider appears by itself.

**To change the swatch** (a placement, the colour's strength, what it does in a movement): edit `swatches.json`, then, without Blender,
`python skills/character-archetype/scripts/swatch.py game/characters/docents/archetype.json servers/fracto-asset-server/populations/docent`, and
`population.py` as above if a placement or its `often` changed.

**To add a movement:** see `character_moves.py`. **To add a hairstyle:** see below, then rebuild the kit.

**Age follows rank** (ADR-0033): in every ring of a room the youngest keeps the largest emblem and the oldest the smallest. `population.py` works it out from the
magnitudes in `game/worlds/`; the gene `age` in `archetype.json` only says how old a docent can be.

**Heads and necks fit their bodies** (user, 2026-12-27): `population.py` measures head and frame on the kit and sets the gene `head.scale` accordingly (`head_fit.py`; `KEEP` says how
much of the difference stays). It lengthens short necks by the gene `t:neck-scale-vert` (`LONG`, `SHORT`). Run it again after the kit or a gene of the body has changed; heads can then shift a little.

Docents are called by room code, `W5-N2b` (ADR-0030); `world` in `population.json` is the torch whose room they are in.

## The archetype

Edit `archetype.json` to change what docents look like. `python skills/character-archetype/scripts/verify_archetype.py
game/characters/docents/archetype.json` (from the root) checks it. The builder and workflow are in
[skills/character-archetype](../../../skills/character-archetype/SKILL.md).

To settle something for a whole world, put its values under `worlds`, for example
`"14": { "hair.v": 0.9, "cloth.v": 0.8 }`. Until then the cut of a world's clothes comes from its
random seed and is a `placeholder`.

The first eight docents and twelve hairstyles, made before the kit, are finished models. They are version controlled in the asset server, `models/characters/docent-world-NN/`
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
