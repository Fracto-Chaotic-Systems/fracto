# How the builder works, and why

## Order of work (this order is what makes it scale)

1. Load the MakeHuman base mesh: 13,380 skin vertices plus helpers (joint markers, eye, teeth and
   lash strips, a body-hugging "tights" shell, a skirt). All share one vertex numbering.
2. Add body targets, then the proportion fields, then scale to stature.
3. Only then fit the skeleton, eyes, teeth, garments and hair. Because joint markers and shells were
   deformed with the skin, everything fits without adjustment, whatever the proportions.

Regions (where a sleeve ends, where hair grows) are chosen on an undeformed average human, the
**template**, so they stay put when proportions change.

| File | Holds |
| --- | --- |
| `archetype_core.py` | Genes, sampling, trait links. Pure Python. |
| `mh_assets.py` | Base mesh, targets, skin weights, fitted parts (own `.mhclo` reader). |
| `shape_fields.py` | Eyes, ears, head, hands, feet: smooth local scalings; the forehead, soft cheeks and the room between nose and lip. |
| `anatomy.py`, `anatomy.json` | Muscles, bones, tendons and hollows as lines under the skin: shape, shade, and finer faces where they need them. |
| `refit_skin.py` | Puts changed or new forms under the skin of a finished kit in seconds, without Blender. |
| `forearms.py` | Sets how wide the forearms and wrists of a finished kit are (`forearm.width`) and takes the hair off its arms, without Blender. |
| `skin_maps.py` | Takes the blotches out of the skin photographs and makes their relief from lines and edges only; the builder uses it, or run it once on a finished kit. |
| `ribs.py` | Lays the tunic of a finished kit over the form of a rib cage. The builder does not do this: run it once on every newly built kit, after `mhr_hands`. |
| `armpits.py` | Lets the tunic of a finished kit meet the sleeve in one curve in the armpit, and give evenly when an arm is raised. The builder does not do this: run it once on every newly built kit, after `ribs.py`. |
| `strays.py` | Puts back points of the skirt that a shape change drags aside, away from their neighbours. The builder does not do this: run it once on every newly built kit. |
| `waist.py` | Draws the clothes of a finished kit in at the waist and lets them out at the hips. The builder does not do this: run it once on every newly built kit, after `ribs.py`. |
| `rosy.py` | Adds the flush of the cheeks to the skin of a finished kit: the mask `rosy` and its colour layer. The builder does not do this: run it on every newly built kit. |
| `noses.py` | Gives a finished kit rounded, hollow nostrils that genes and expressions move as a whole, and tips of the nose without hooks. The builder does not do this: run it once on every newly built kit. |
| `mhr_hands/` | Gives a finished kit the docents' hands, from Meta's MHR, and solves the shapes of the hand by touch (ADR-0037). Run it again after a new build of the kit; its README says how. |
| `brows.py` | Finds the line along the brow ridge, where the app grows the eyebrows; also adds it to a finished kit. |
| `lashes.py` | Finds the edges of the lids, where the app grows the eyelashes; also adds them to a finished kit. |
| `build_character.py` | Skeleton, garments, skin colour, hair, materials, assembly. |
| `strands.py` | Short hair as tapered ribbons: brows, lashes, body hair. |
| `hairdo.py` | Head hair: locks walked through a style's flow, collision, clear zones, movement states. |
| `controls.py` | Rigify controls, expression sliders, stance, idle, hop and drop clips. |
| `export_character.py` | Baking, GLB, `compact` (byte weights, 16-bit colours, rounded offsets; core glTF only), provenance, read-back check. |
| `studio.py`, `session.py` | Preview renders; interactive helpers, including `hair_bust` (one hairstyle as an asset). |

## Skeleton

103 bones: MPFB `game_engine` (the concierge's skeleton, ADR-0010, so body clips can be shared) plus
eyes, one bone per ear and four per earlobe, forearm twist, two bones per toe, and eight two-bone chains in the tunic.
No jaw bone: the ARKit shapes move the jaw. Four influences per vertex reach the GLB.
The tunic chains are baked into clips; in the game they may be driven as springs instead.

Rigify's 1,000-bone control rig drives it. Each game bone copies a `GAME-` helper in the control rig.

## Lessons (each of these went wrong first)

- **Enlarging a region folds the skin** if scaling just fades out. The eyes need the monotonic
  remap in `shape_fields.remap`; a plain falloff gave rings like spectacles. Make room first
  (targets for eye spacing and head width), then scale.
- **Scale the expression shapes with the region.** Fields return the same factor to the ARKit
  deltas, so a 1.6× eye still closes.
- **Armature constraints on parented bones double the motion** and look perfect at rest.
- **Rigify IK controls ignore local axes** (`use_local_location` is off). Use `controls.offset`.
- **Relax cloth only along its normals.** Ordinary smoothing slides vertices and makes hems wavy.
- **Cut hems by a scalar field** (`Cloth.trim`), not by deleting faces, or the edge is jagged. Trim is
  separate raised faces, so its colour edge is sharp without a texture.
- **Skin photographs carry a shaved-hair shadow** on the scalp. `even_skin` takes it out.
- **Hair needs its scalp's normals.** Lit by its own normals it glitters.
- **Vertex colour, not new textures.** Skin, cloth and hair colours are vertex colours over shared
  textures, so a crowd needs few materials.
- **Zero every expression before export** (the concierge's first GLB had all 52 on).
- **Long hair needs layers.** Each strand settles at its own height above skin and cloth; that is the
  volume. Aim it down once past the back of the head, or swept hair floats as if in wind.
- **Long hair is held by the head above the collar and by the torso below it**, or a turned head
  drags it through the shoulders.
- **Curl needs a fixed axis per lock.** Rolling toward the outward normal stops there and makes spikes.
- **Hair moves by growing it again.** Every random choice is made once in `Growth`; walking the same locks
  through a changed flow gives the same strands elsewhere, and the difference is a morph. Bending
  the finished mesh would not keep it clear of face and shoulders.
- **A slider must always be given a float.** `rig[name] = 0` turns the property into an integer; anything
  that finds sliders by type then misses it. Use `controls.face` and `controls.zero`.
- **One clip without slider movement flattens the sliders of every clip** in the glTF exporter. The bake
  therefore keys every used slider in every clip, which also resets the face between clips.
- **Start each bake from rest**, or controls a clip does not key keep the previous clip's pose.
- **Counting channels proves nothing.** `check` reads the exported values; play one file back as well.
- **Measure what hair hides** with `session.clear_view`; one style hid a tenth of a lobe unnoticed.
- **Under the chin, leave the middle bare** and let hair come round from the sides, or it is a beard.
- **Male skin photographs carry a beard shadow**; this smooth-faced species uses the others.
- **Measure before and after a change of proportion** (waist, chest, forehead angle), and build from
  the side as well as the front: the sloping forehead was invisible from the front.
- **Skin photographs are lit unevenly.** Face, neck, limbs and scalp differ by up to half. `even_skin` divides out
  the broad tone per island of the unwrapping and `match_ears` corrects the ears; `verify` by measuring texture
  times vertex colour per body region, not by eye.
- **Do not paint wide shade into vertex colour.** It doubled the light's own shading: dark necks, hollow cheeks.
- **A material found by name alone may be an old one.** `material` compares its textures too.
- **A chain that lengthens moves its joints apart**; the last joint has nothing after it, so the others make up
  for it. Location keys must be exported for such bones (`export_character.bake`).
- **A travelling wave needs three shapes** a third of a turn apart (`hairRoll1` to `3`, `hairdo.roll_weights`): weights from
  0 to 1 that go round make it move without swelling. Two shapes would also leave a standing wave.
- **Lying hair sinks near its roots**: a straight segment cuts through a round head, and tight hair shows a bald patch.
  Lying strands are therefore lifted a few millimetres from the root on.
- **Check sight lines in every movement**, not only at rest: put a shape key's positions into the mesh, call `clear_view`.
- **One set of faces for everyone** (kit): clothes are cut once, on the reference genome, and slid over the template shell to other lengths
  (`Cloth.slide`); choose anything that decides topology on the template or the reference, never on the individual.
- **Cut a neckline on a finer mesh:** `Cloth.refine(where)` halves the edges near the line before `Cloth.trim`; otherwise it comes out ragged.
- **A collar that stands is a strip of its own** (`sew_collar`): a closed curve of few, damped waves through the seam, swept from the lie of the cloth
  into the direction of the neck. Bending the cut cloth itself gives ragged edges and kinks at the shoulders. Its layout depends on the cut alone.
  The cut under it has corners that a smooth line passes by; there the strip must reach further down (`COLLAR["lap"]` beyond the seam), or skin shows behind the shoulder.
- **Shape in two layers:** broad mass as a field on the whole base mesh, so that the clothes' shell moves along (`shape_fields.nape`; the shell gets no
  furrows), small forms only on skin refined for them (`refine_skin`, `vertebrae`). Whoever carries the skin to the fine mesh must use the function that adds them.
  The refined zone must reach a whole coarse face beyond the form: a face is only refined when all of its corners lie inside. Hollows also need a little shade
  (`bone_shade`), or soft light hides them. The clothes are fitted without these small forms, so changing only them needs no new kit:
  change `shape_fields.py`, then `refit_skin.py` with the earlier file from git. It also splits faces for a form of `anatomy.json`; the older zones (`spine_zone`, `clavicle_zone`) must stay.
  Hair roots are dealt out by the area of the faces, so any change of the skin under them would restyle everyone: `refit_skin.py` keeps the old skin as `ground` for them
  (`KitHair.js`), and a form's `fine_below` keeps its finer faces off the hairline. A full rebuild starts a new ground and does deal the hair anew.
- **Splitting faces twice meets faces with five and more corners** at the border of the finer skin. Catmull-Clark weights have to count the real corners, and
  corners between only two faces stay put; otherwise the skin throws spikes.
- **Outside sources for anatomy** (looked at 2026-12-25): Z-Anatomy and BodyParts3D are good open atlases, but share-alike (CC BY-SA), so use them to look
  things up and put none of their meshes into a model. X-Muscle System (GPL, sold) simulates muscles in Blender and does not fit a light kit. MakeHuman has no
  targets for single neck muscles.
- **Do not smooth a kit's samples** to catch stray cloth points: hems move by centimetres where their neighbours do not, and were blurred with them.
- **What hangs over the skirt takes the skirt's weights** (`tie_sash`): it swings with the cloth under it, and no movement has to be exported again.
- **Hair that lies along the neck comes through a standing collar.** Short fur beside a garment must be skinned to its own root and end before the cloth
  (tried in ui `77bc944`, since removed).
- **A change of mass (trunk, clothes) can reach the finished kit without dealing the hair anew:** sample the genes it touches with the old and the new builder (`Kit.first`, `Kit.sample`;
  about 6 minutes each in background Blenders), and add the difference per vertex to the kit's `position` and `changes`; the clothes have the same vertices in both. On the body, take the
  difference by nearest `template` points and lower `ground` by it. Done for the trunk on 2026-12-26 (`shape_fields.torso`).
- **Where the chest meets the arm, fitting throws single points of cloth about** (30 mm spikes): `Cloth.clear(…, fold)`; look at the side and back with the arms down.
- **Rebuild a kit in a separate background Blender** (`blender -b --python …`, about 15 minutes); not with `--factory-startup`, which leaves out MPFB.
- **Measure, do not assume:** `Kit.compare(world, individual)` gives the distance between added-up genes and the same docent built whole.
- **Strand placement jumps** when the skin area under it changes, since roots are drawn by area. For the kit, strands follow their root vertex instead.
- **IK hands keep their own direction**, so a raised arm leaves its hand hanging. `controls.follow_arms` corrects every frame of
  each clip (every one: an old key left between corrected frames brings the droop back). `session.clips` does this for all.
- **Hands that touch are solved per individual** (`controls.join_hands`): close in on the wrist with damping, since the elbow moves
  with it, then swing each digit to the middle plane. Bring the hands in until the little finger reaches.
- **After editing `session.py`, reload it by hand**: `reload_all` does not reload the module it is in.
- **Lying hair needs its own rules** (`sleek` in a flow): little lift, no strays, roots that taper and fade into skin.
  The alert state takes `sleek` away again, which is what makes it scatter.
- **Work in a fresh Blender session for a full rebuild.** In a session that already held several scenes each docent
  took twice as long and Blender finally closed; a fresh one built all eight.
- Clamp the lower limit before the upper one; a missing limit must not cancel the other.

## Extending

- **Gene:** add it to the archetype; read `g["name"]` in the builder. Existing individuals do not change.
- **Garment:** in `garments()`, take a `Cloth` from the tights or skirt shell, `cut`/`trim`, `arrays`,
  add ease along normals, `relax`, `clear`, `add`. Add what it hides to `hidden`.
- **Hairstyle:** an entry in the archetype's hairstyle inventory; no code. See the inventory's README.
- **Shared gesture:** an entry in the archetype's `gestures.json`; `controls.gesture` plays it for anyone and it becomes a clip.
- **Swatch:** placements and movements are data (`swatches.json`, applied by `swatch.py` without Blender); the game grows and moves it.
- **Eyes:** the test movements look_left, look_right, look_up, look_down, cross_eyed and eye_roll come from `gaze.py`, without Blender (`python motion.py <populations/docent>` makes these and all others that need none); reach and timing are at its top. They name the point both eyes look at (rule `eyes_on`); how far each eye turns, the game works out per individual (ui `KitGaze.js`). `gaze.py` also gives the hop its look at the spot where it lands (rule `look_at`: head and eyes).
- **Walking and running:** `walk` and `run` come from `gait.py`, with `motion.py` as above; the path of the foot, the hips, the lean and the arms are at its top (`WALK`, `RUN`), and it works out hips and knees from them.
- **Stances:** an entry in `STANCES` of `stance.py`: tilt and turn of each part of the trunk, where the feet stand, how the arms hang. Breath, blinks, fingers and face come from `idle`. Listed in `under` of the index, so that gestures can lie on it.
- **Gestures of the arms:** an entry in `GESTURES` of `arms.py`, put together from a pose (`POSES`), a hand (`HANDS`) and a face borrowed from another movement. They are layers: laid over standing, walking or running (ADR-0036).
- **Before any new movement:** read ADR-0036 and build on what is there; what several makers need goes into `motion.py`.
- **Hair movement:** an entry in `hairdo.STATES` (`set` replaces the style's weights, for the same act in every style) (changes to the flow). It becomes a slider and a morph.
- **Fixed look for one family:** `"worlds": {"14": {"hair.v": 0.9, "skin.h": 40}}`.
- **One special individual:** pass `overrides={...}` to `build`.
- **Earlobe gesture:** `controls.lobe(ctl, rig, side, "wrap" or "reach", amount, curl)`; a new way is a new path function.
- **Hands:** `controls.stand` gives every movement the relaxed cup (`hands`, values in `CUP`); a movement that spreads them calls `hands(ctl, splay)`, a gesture sets `splay` in gestures.json.
- **Clip:** key the controls (see `hop`), then list it in `session.deliver`.

## Sources and licences

MakeHuman base mesh, targets, skins, eyes, teeth and `faceunits01` are CC0
(<https://static.makehumancommunity.org/assets/assetpacks.html>, checked 2026-12-23). More CC0 packs
exist there (beards, ears, arms, animal shapes); download only with the user's agreement and record
the author. Everything else is made by these scripts. `fracto-provenance.json` is written with each export.

## Not done yet

Lower-detail versions for crowds (about 94,000 to 116,000 triangles each now, a large share of it hair);
hands that grip; cloth collision between tunic and legs beyond the shared thigh motion; a walk clip;
hair that sways with movement (it has poses it can blend to, not physics).
