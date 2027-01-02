---
id: C-0003
title: Docents
type: character
state: concept
experiences: [torch-room]
layers: [design, content, presentation, rules]
links: [X-0003, I-0002, I-0006, I-0004, I-0007, C-0002, ADR-0026, I-0020, I-0022, LORE]
contributors: [Mike Hall, "Claude (model not recorded, to 2026-12-26)", Claude Opus 5.6]
updated: 2026-12-26
---

# Docents

## In one line

The keeper of each torch room: gate-keeper, guide to its lore, and proud representative of its world.

## Who they are

The user, 2026-12-21:

- Each torch room has **one or more characters who are "docents"**.
- ~~A docent takes various unique forms, sometimes humanoid, other times resembling animals or
  abstract entities.~~ **Retracted by the user, 2026-12-23**: docents are one species (below).
- **To the docents, their own torch room is a sacred place**, which represents the world
  it inhabits with pride and dignity.

### A species with a calling (user, 2026-12-23)

- "Docents are a species **who have chosen it upon themselves to administer the torch rooms**."
- "**Over hundreds of generations** [they] have evolved to meet that special purpose **with such
  expert care that no one would dare consider taking the responsibility from them**."
- They are "a highly intelligent, frontal-lobe species".

## Organization and character (user, 2026-12-22)

- ~~Within a world the docents all look similar, with slight variations amongst the group.~~ **Replaced by the user, 2026-12-24:** each is unique; see "Known by
  swatch and tunic" below.
- **Every world has at least one "presiding" docent.** The inline minibrots are the best
  candidates for "these more prestigious members of the docent team".
- **Some patterns have more than one inline representative**, giving a dual or
  multi-member core team.
- **A world with no inline member is a viable organization of its own** (some of the
  primes), "so that every type of organization has some type of its own advantages".
- **A merit-based hierarchy.** The docents of a world respect a hierarchy whose terms are
  "perfectly well understood within the team, and beyond question among them".
- **Rank follows the emblem** (user, 2026-12-25; ADR-0033): "In every World, the docents should be arranged from youngest to oldest, where the younger docents care for the
  larger, typically nodal emblems while the elders attend the smaller inline and freeform minibrots." It is "the mark of a more experienced docent to be able to attend the
  smaller minibrots, because of their extra complexity and smaller magnitude scale". This is what the hierarchy's merit is.
  Each ring has its own progression: "the young-to-old progression is for every torch, not for every World. So Torch 5 has a lineup by age, and Torch 10, the lineup behind them for that
  World, has its own age step-ups." (user, 2026-12-25)
- **A career** (user, 2026-12-25): each docent rises "in the ranks within their torch room, as the elders retire over the years", normally in "the torch room they originally
  represent". The recruit begins at one of the larger nodes (I-0020); if everyone moves up by one, that is the largest (Claude's reading).
  - An elder has kept every larger emblem of the ring before, and can speak for all of them. (Claude, 2026-12-25; extends "a career")
  - On the day an elder retires the whole ring moves up, one pedestal each, within the same hour; nobody has ever been seen to hesitate. (Claude, 2026-12-25; extends "a career")
- **Devotion.** Each docent's devotion to its realm (torch room and challenge combined) is
  unwavering, "like the continuous cyclical patterns they each identify with". Every one
  knows its exact place and duty at all times.
- **Docents and The Concierge.** Both seem to operate best in hyper-controlled situations.
  The difference: "docents operate under a personal ethic that is derived from deep within
  their character, whereas the Concierge operates entirely on the direction of others".
- **Realm:** a docent's realm is its torch room and challenge combined.

## Appearance and place on screen

### Known by swatch and tunic (user, 2026-12-24)

- **No family resemblance.** Docents of one world "should each be **unique in facial proportions, hair/eye/skin color, and other body proportions**".
- "**The swatch of hair and their common tunics are the key identifiers** that a docent serves a given torch room."
- **The swatch:** hair colour varies within a world group, "with the addition of **a swatch of vibrant color, matching their torch color**".
- It appears "in different areas of the hairstyles", at "any part of the skull (usually in front)", "always the same length as the rest of the hair".
- **More expressive than the rest of the hair:** it "could move to point in some direction, or wipe the brow dramatically in a tense situation, and
  sometimes it should glow a bit and sparkle".
- Swatches are "separate elements that can be applied to any docent": [docents/swatches.json](docents/swatches.json) (ADR-0029).
- **A ribbon, not a block:** "a very thin row of hair, the row aimed from front to back and about 1.0 to 1.5 cm in the length of the row. It should appear like
  **a magic ribbon of hair, often moving in its own way, as if more aware of the surroundings** than the other, more ordinary hair around it".
- **The hair that is won.** "Swatches should be **earned as a signifier of torch room service**." It is more expressive "because it is '**the hair that is
  won**' and not just the '**hair that was given**' (at birth)".
- **It leads.** It "will often lead the rest of the hair in expressive ways, like when standing ground in a confrontation, or draping over one of the ears in
  shyness".
- **It begins at the hairline,** "instead of mid-scalp", and "should **flow with the rest of the hair with an occasional extra undulating motion**. Very rarely
  should it stick up independently, unless for a specific reason."
- **Silk or satin** (user, 2026-12-25): "very dark in some stretches, then light, with the saturated color mixed in according to lighting conditions".
- **Place and direction** (user, 2026-12-25): "always position the frontmost point on the hairline, never hidden behind other locks"; the row runs "parallel to a path down the exact
  center of the top of the head, front to back". This narrows "flow with the rest of the hair": in height and curve it does, to the side it does not. Other hair passes under it.
- **Its behaviour belongs to the conversation.** It "will probably be more complicated than can be encoded in the model, it will **depend on the context of the
  conversation in real time, like the facial expressions**".
- **A microcosm.** "The swatch therefore is a microcosm of docent society, in that the swatch is more prominent and more privileged due to the merit earned in
  achieving it."

### Names (user, 2026-12-24)

A docent is called by the code of the torch room: `W5-N2b` is the docent of World 5's second node, below the axis (ADR-0030).


### The species (user, 2026-12-23)

"Docents are humanoid in structure, but they have evolved into a distinctly specialized species
of their own."

- **Proportions** similar to those of "Dobby" in the Harry Potter films: head, hands and feet
  larger than a human's. The hands "smaller by a bit" since 2026-12-30 (user): 8%, in all their shapes; the
  feet as they were.
- **Height:** much shorter than modern humans, "averaging 4-4.5 feet" (1.22 to 1.37 m).
- **Eyebrows** (user, 2026-12-25): "individual strands of hair instead of the clumps", evenly spread "and not bunchy"; "a wide variety of eyebrow densities, widths, and shapes",
  the thinnest about half as dense as the thinnest were before ("too full for the entire population"). This narrows "bushy eyebrows" below: some docents are bushy, not all.
  A patch of the swatch's colour in one eyebrow was tried the same day and taken out; the user wants to work on it later (`memory/BACKLOG.md`).
- **White under the iris** (user, 2026-12-26): "a small amount of white or sclera showing under the cornea", by angling the eyeball upward. Where the lids are close, the iris is also a little smaller, so that the upper lid does not cover the pupil (ui `KitEyes.js`, `set_irises`).
- **Eye movements for tests** (user, 2026-12-26): "left, right, up, down, and eye roll": `look_left`, `look_right` (the docent's own sides), `look_up`, `look_down`, `cross_eyed`, `eye_roll` (up, round to the docent's right, straight back in a slow blink, with "a slight shaking of the head at the end", from when the eyes shut: quick and small, "not so much disapproval as ... shaking off the effects of a bad vibe"; the ears fold back as in `withdraw`, not forward as in `confront`, in "one slow motion" until the shake, then quickly home, user, 2026-12-27). The body stands still; lids and caruncles go along.
- **Both eyes on one thing** (user, 2026-12-26): the eyes "are stereoscopically directed at objects in front of them", never turned in parallel: each is turned toward the same point, 5 m away for a glance, 10 cm before the nose when they cross. This holds in every movement; what does not say where it looks, looks 5 m ahead.
- **Lacrimal caruncle** (user, 2026-12-26): "should be placed in both eyes of each docent". A distinct, rounded pink mound in the inner corner; the plica semilunaris beside it is narrow and pale (user, same day: "can be reduced somewhat", "the caruncle should be more distinct", then "tucked into the corner a bit more", smaller; the colour is right); size and form differ a little per docent (ui `KitCaruncle.js`). When an eye turns toward the nose, both go with it, "in most cases being hidden by the motion". The lids shade them as they shade the white, blinks included.
- **Eyelashes** (user, 2026-12-25): "individually specified and finely distributed across the top and bottom of the eyelids", "a distinguishing feature of an individual, with
  lash color matching the hair and eyebrow color". Number, length, curl, thickness and how far the outer ones fan out differ from docent to docent.
  They grow from the lids alone and stop "where the upper eyelid meets the lower eyelid".
- **Eyelids** (user, 2026-12-25): "Even in old age the eyelids should match the form of the eyeballs, and show age only in wrinkles around the eyelids and branching from the
  endpoints as 'crows feet'". The lids lie on the ball, open, half shut or shut. Shut, they look like they cover "spherical eyes", not
  "wavy" (user, 2026-12-27): their edges meet on one even arc, and the skin that comes out of the crease has the tone of the skin around it. The wrinkles begin in middle age and deepen; no two docents have the same.
  Crow's feet are "only … directed horizontally away from the eye, not upwards".
- **Upper lip** (user, 2026-12-27): no "very small space between the nose and upper lip": there is a least room between them, in every docent (ui `KitNose.js`).
- **Smile** (user, 2026-12-27): "the cheek muscles should play important part of the smile movement": the cheeks go along with the corners of the mouth, rise and bulge,
  and the skin folds in beside the mouth, across its line ("nasolabial folds"), in the form itself, not only as shading. "On older faces, these lines extend towards the top of the nostril"; in the oldest they show a little at rest (ui `KitSmile.js`).
- **The inside of the mouth is dark** (user, 2026-12-28), beside and behind the teeth (ui `KitMouth.js`). Teeth and gums have "a shadow next to the lips and darker tones further within the mouth"; tight, "since the lips are right against the teeth", not reaching their ends.
- **The lips smile in a curve** (user, 2026-12-28): "The upper lip should follow a more curved shape during the smile, and not be distorted": in the middle it stays on the teeth, and bends up and back only toward the corners.
- **The corners of a smiling mouth are round** (user, 2026-12-28): not a point, but "a rounded transition of cheek and lips", with the thickness of the cheek to be seen; the lower lip is "more rounded in the direction of the teeth". The mouth at rest stays as it is.
- **The flesh at the corners of the mouth is pink** (user, 2026-12-28): "a pinkish color matching the lips, that turns darker towards the inside of the mouth"; each docent's own lip colour.
- **Cheeks are round in a smile** (user, 2026-12-28, of W4-N1b): they were "very flattened"; now they gather into a ball beside the nose, resting on the fold, on every docent more than at rest.
- **The mouth follows the curve of the teeth** (user, 2026-12-28): the face under the nose is "more like a plane than a curvature"; when smiling "the corners of the mouth will recede towards the face, not spread apart side to side". A little of that curve is there at rest too, which the user confirmed.
- **A mouth does not grow in a smile** (user, 2026-12-28): it enlarges "by some amount due to elasticity of the skin, but not by so much": the lips get about 11 % longer in a smile and 23 % in a broad one (it was 28 and 58), and the corners go back half as far.
- **The teeth stand in an arch** (user, 2026-12-28): not "arrayed straight across" but "curved to the shape of the jaw", upper and lower, with their gums.
- **The chin keeps its shape in a smile** (user, 2026-12-28): "The shape of the chin should not change, since its shape is defined mostly by the jawbone"; it turned pointed.
- **Little gum shows** (user, 2026-12-28): the teeth are raised, "upper and lower, so that less gum is showing"; each docent's by 1 to 3.5 mm, more under a high upper lip.
- **More room under the nose** (user, 2026-12-28): "the minimum distance under the nose should be increased", "especially during smiles": at least 14.6 mm at rest and some 12 mm in a broad smile (it was 11.5 and 7).
- **Smiles by name** (user, 2026-12-28): changes to them must "propagate through the future movements and scripts". There are `smile`, from which all are made, `happy` (delight, drop), `broad_smile` (greet), `lopsided_smile` (flirt), `shy_smile` and `faint_smile` (point), in
  `movements/expressions.json` of the asset server.
- **The face at rest smiles a little** (user, 2026-12-30): "The smile that appears while carrying the torch should be used for the idle expression". It is `at_ease`, worn by `idle`, `carry_torch`, and the looks and crossed eyes, that stand as idle does.
- **Head and body** (user, 2026-12-27): "the head and body sizes generally track each other: smaller frame should receive a head at the smaller end of the head scale". Some difference between docents stays.
- **Neck** (user, 2026-12-27): "the longer necks work better", so "the minimum neck length should be longer". W16-N1b "has nice overall proportions between head, neck and body".
- **Head:** large eyes, bushy eyebrows, **pointed earlobes with rounded tops of the ears**.
  The lobes still taper, but end round in profile, and are as fleshy to the tip as the rest of the ear, not "paper-thin" (user, 2026-12-25).
- **Irises** (user, 2026-12-26): the limbal ring "generally bolder, especially for the lighter eye shades"; in dark eyes "radial streaks of brighter hues away from the pupils", so that the
  pupils stay distinct and the eyes do not "look like black dots"; pupils large, "because they work in a darkened room". No two docents have the same streaks, nor quite the same pupils.
  The eye is "a little darker right under the eyelids", and "while blinking" the shade goes with the lid (user, 2026-12-26).
- **Forehead:** upright, not sloped back.
- **Body:** muscular but lean, with the upper body slightly broad, and forearms and wrists a little wider than ordinary (user, 2026-12-29); "sometimes lots of body hair", but none on arms and hands (user, 2026-12-29). The skin is smooth, of the young above all; only age draws lines (user, 2026-12-29).
- **Rib cage** (user, 2026-12-29): "less bulky at the top", without build-up beside the shoulders. The lowest rib joins the breastbone "halfway between the sash and the collar, then slopes downward along the side of the body" and "defines the shape of the upper torso". This refines the barrel chest of the next point: a cone, fullest at that rib. Its lowest part on either side is "just above the sash": a ring "tilted back by about 30deg". The abdomen between the ribs is "a bit lean, to show off this structure". Later the same day: the ribs meet the breastbone "much higher", are "less pronounced", closer to the body, and the sides under the arms narrower. Then the line comes down "to almost at the sash": seen from the front, "sternum to side waist is about 45deg"; "the overall size of the chest is good now".
- **Cheeks** (user, 2026-12-30): "some rosiness to the cheeks, very subtle, so that the skin is not so uniform in color". More on some, hardly any on others, by the gene `blush` (Claude Opus 5.6).
- **Noses** (user, 2026-12-30): "Nostrils should be rounded in appearance", never "pulled straight", and there is no "hook at the end of their nose". Noses still differ in length, width, bridge and in how far the tip points up or down, all with a soft tip.
- **Trunk** (user, 2026-12-26): no "female gender specific attributes", and the ribcage "more prominent": "a slightly more barrel chest", so that docents look "more capable of
  physical work", none "too frail looking and skinny". Breastbone and ribs are part of the form under the tunic, the abdomen is "filled out to fit the ribs", and the garment
  fits "comfortably around it". This replaces the narrow waist of the first description. Since 2026-12-30 "the waists should be a bit narrower, and the hips a bit wider" (user): 8% and 6%, the same for all docents. The slighter the build, the more the chest makes up for it.
- **Neck** (user, 2026-12-25): strong from behind, "built out more on their backs, and more muscular ... even showing some ridges of spine"; the front
  of the neck stays as it was. Seen from the side it carries the large head. The collar stands clear of it.
- **Collar bones** (user, 2026-12-25), after ordinary anatomy: from the breastbone to the tip of the shoulder in an S, the inner two thirds bowed forward and the
  outer third backward; a knob at the breastbone, the shaft narrow, the shoulder end flat; a hollow above, and a notch at the throat. The leaner, the clearer.
  Their shape and size "are perfect"; their inner points stand about 2 cm apart, so that the far ends lie on the shoulders (user, 2026-12-25).
  Since 2026-12-28 (user) they are lower: "more like subtle ridges and not so prominent".
  The skin has the same colour on them as beside them, also with a light from behind (user, 2026-12-28, of W8-F2b).
- **Their course** (user, 2026-12-25): their shape, length and lower ends beside the clavicles are right; above, they are "angled upwards" and "end closer to the ear", close below the lobe.
- **Neck muscles in front** (user, 2026-12-25): the sternocleidomastoids, "just one muscle for each side", "tapered at each end, and bulging in the middle", from behind
  the ear to the breastbone. They lie "beneath layers of skin" and the platysma, "so their appearance is hinted at with bulging on the neck"; no sharp creases "except at
  the point where the two clavicles meet". They pass behind the corner of the wide jaw. At the collar bones they "come to more of a point", "so that the muscles are distinct from them" (user, 2026-12-28). The leaner and more muscular, the clearer.
- **Trapezius** (user, 2026-12-25): "triangular in shape, and connected to the back behind the shoulders", they "make the neck look wider from the front": a soft slope
  that starts high, "closer to the ends of the side muscles behind the ears", and runs out onto the shoulder, behind the collar bones.
- **Hair:** full in volume and "**a distinctive aspect of their individuality**". See "Hair, lobes and age" below.
- **Baldness** is "extremely uncommon", "almost unheard of in the species even at an elderly age". It is a form of
  disability: see "Disability and care" below.
- **Dress:** tunic style with capri pants, **always barefoot**.
- **Neckline** (user, 2026-12-24; no longer a V): "half-almond-shaped, meaning shoulder to shoulder but sloping down in the front like the
  profile of a half-almond, covering the neck and back". It covers the nape behind.
- **Collar** (user, 2026-12-25): it does not lie flat on the skin but angles "away from the skin, almost upwards around the whole collar
  perimeter", and its upward direction flows "very easily to the upward angle of the neck".
- **Sash, tied tight** (user, 2026-12-26): not loose: it should "cinch and even wrinkle the garment a little where it makes contact". Folds differ in size: "some should be longer, every two or three", where "the material begins
  to wave further away from the sash, fed by the small and intermediate folds". No two docents have the same: "because of the way the sash was applied, and because of their own individual shape". The skirt below it (user, 2026-12-30): its folds were "too uniform", "they should build from the wrinkles in the sash, then form their own loose folds at the hem". So they gather unevenly at the sash; the larger ones run down, wander, meet and widen into 10 to 13 loose folds, some of the cloth's own, over a wavy hem. No two docents have the same. And it is "one continuous piece that follows the shape of their hips" (user, same day): one line from the sash over the hips to the hem, each large fold one and the same from top to bottom, the small wrinkles running into it, also in a walk.
- **Inside of the clothes** (user, 2026-12-30): what shows around the legs in a walk, and inside the collar from above, "should be a darker tone" than the outside.
- **Its ends wave** (user, 2026-12-27): "During the hop movement, the dangling sash tie should wave around". They swing by what the body
  does, in every movement, and hang still when it is still. Not too active: "it's more about inertia on the way down, as the material tries to stay in the
  same place", and slow, "indicating that there is stiffness in the cloth"; they sway to rest.
- **Sash** (user, 2026-12-25): it has "a tie-down on the right side, with ends of the sash hanging down". Read as the docent's own right:
  a knot at the front of the right hip and two ends of unequal length.
- **Jewellery is never worn.** (2026-12-23)
- **Gender ambiguous:** "some varieties of this character will have qualities of both or neither genders".
- **A population:** many unique individuals are to be built as variations of one archetype.

### Hair, lobes and age (user, 2026-12-23)

"The appearance and lore of the species are intertwined."

- **Self-governed length.** Docents evolved "the ability to **autonomically control the length of hair on
  their heads and eyebrows**", as human arm and leg hair stops at a short length: "not as a conscious
  effort, just a feature of the anatomy". It never needs to be cut.
- **Age shows in the mane.** Over a lifetime the hair "slowly becomes longer and more uniquely
  extravagant"; elders are known by "their extensive manes".
- **Never tied or styled by hand.** No "tie backs" or other ways of controlling hair. It "**juts out in many
  organic, but also stylistic ways, and never impedes the face**".
- **It moves.** Docents "appear to have the ability to move their hair one way or another, either
  consciously or when reacting in surprise". If hair begins to interfere with work or sight, it "**moves
  away on its own accord**", without a push of the hand or a sway of the head.
- **Elegance.** "Always based on an elegant aesthetic, never brutal or monster-like."
- **Ears and lobes are never covered.** Hair flows round the lobes and under the chin, which is also
  part of each docent's individuality.
- **No facial hair** besides eyebrows and "mane continuations under the chin".
- **Fur of the neck** (user, 2026-12-24): under the chin and round the neck it is "more extensive and visible"; behind, it is "always"
  tucked into the back of the garment, and "the back hair should be hidden, for reasons that will be clear later" (reasons not given yet).
  Read here as the fur of neck and back; the hair of the head still falls over the garment.
  **On hold** (user, 2026-12-25): the added neck hair is removed "until I can find a better way to describe it". Until then the neck is bare.
- **Lobes** "are a point of attraction between docents, and at a young age the descending points are
  less prominent".
- **An inventory of hairstyles** is to be developed independently, for the technical complexity and for
  creative control, "to assure that each member is unique". See [docents/hairstyles.json](docents/hairstyles.json).

### Hair and ears speak together (user, 2026-12-24)

"Hair and ears will often work in coordination."

| State of mind | Hair | Ears | Clip |
| --- | --- | --- | --- |
| Passivity or rejection | wraps tightly behind the head | wrap tightly behind the head | `withdraw` |
| Active confrontation | stands high, "and even curl towards the front" | "flare out and tremble slightly" | `confront` |
| Happy or laughing | rolls "as if water waves" | "flutter back and forth gently" | `delight` |

- **Under muscular control.** The hair moves by itself, "not because of head motion".
- **One language for the species.** The gestures are "defined identically across the set of characters, no matter what
  the hair length or other styling, for efficiency and ease of control". Defined once in
  [docents/gestures.json](docents/gestures.json).
- **Short hair says less, but still speaks:** "less telling or obvious with short hair, but still visible".
- **Never random.** Hair can "wave in various directions like grass in the wind, but never randomly, always connected
  to their mental or emotional state".

### How the hands are held (user, 2026-12-24)

- **Hands continue the line of the arms**, in every movement. They never hang from a raised arm.
- **Attending:** the hands go straight out from the arms and meet before the body, "thumb-to-thumb, tip-to-tip".

### Disability and care (user, 2026-12-24)

- Because hair is part of how a docent speaks and serves, baldness is "a form of disability, to the extent that one is
  unable to perform docent duties altogether".
- "However any form of disability, even the most serious or consequential, is always treated with **grace and
  acceptance** by the others."
- "**All docents protect each other.**"

### Training, tests and the shunned (user, 2026-12-24)

- "One of the more disturbing aspects of docent culture": all who serve the torch rooms "must endure a rigorous training
  and test regime".
- Those "unable or unwilling to perform the duties which the species has self-selected to perform, are **shunned from
  the torch rooms**", which are "only for serious practitioners and those being trained to perform the duties of the '**sacred arts**'".
- **No other separation.** "The achievers and non-achievers should normally comingle." Grace, acceptance and protection hold for all. The mingling
  goes one way only: see "It is meant as a critique" below (user, 2026-12-24).
- **Where they live.** Ordinary docents live out their lives in tenement-style encampments in the outer lands, attached to the slopes of the
  bulbs near the shore ([I-0023](../ideas/I-0023-the-outer-lands.md)).
- **How they live.** Farming, fishing, crafting, much art and music; no money, everything shared, with every world. Worker docents are the mechanics
  of the craft. They belong to the clan of their torch number ([I-0026](../ideas/I-0026-the-clans.md)).
- **How clans talk to each other** (outside; never aloud in a torch room, I-0028). In words, inflected by music: every world has the same structure on its own tonic, reckoned in fractions. The less two
  speakers' music agrees, the less coherent the words
  ([I-0027](../ideas/I-0027-harmonic-speech.md)).
- **How a torch room is entered.** A docent climbs to the top of the bulb and falls through, to land directly on the designated pedestal
  ([I-0025](../ideas/I-0025-the-sea.md)).
- **When the rule must bend.** Sometimes a torch room needs help that only one of them can give ([I-0024](../ideas/I-0024-when-the-rule-must-bend.md)).
- **Perfectly normal to them.** Outsiders "see this class-based system for what it is, while the docents themselves, even those who are
  shunned from torch rooms, all accept this reality of their culture".
- What the duties are for: the torch rooms catalog all possible expressions of reality ([I-0022](../ideas/I-0022-the-infinite-library.md)).
- A docent speaking of a shunned friend shows warmth and no embarrassment; hair and ears stay calm. (Claude, 2026-12-24; extends the gestures)
- The player is one of the recruits, which is not revealed at first: [I-0020](../ideas/I-0020-the-recruit.md).

## Role in play

- **Gate-keeper.** It is a docent who acts as gate-keeper to the room initially, and who
  may either invite or deny passage to side rooms or to the actual challenge of the room,
  based on the player's context.
- **Hyper-transit.** The remote docent grants or refuses passage through a video-like
  display on its emblem, and welcomes the player on arrival. (user, 2026-12-21; I-0011)
- **Waits at its own pedestal.** A room's docent waits for the player in real form where the
  room's own emblem would stand; in the torch ceremony every docent of the world
  materializes on its pedestal with its candle. (user, 2026-12-21; I-0015)
- **Guide to the lore.** Docents are usually willing and able to describe how their torch
  room fits into the lore of the given world, and how the other emblems represent the
  other torch rooms.
- **Language resonance applies.** Clear communication is possible only for torch rooms
  where there is some similarity of factors to the torches possessed by the player, or if
  the player is eligible for the given torch, "which should qualify as being able to see
  at 100% illumination in that World".

## How docents cross a torch room (user, 2026-12-22, a rule)

"As a new rule for the docents, they should only walk on the colored carpeting, and exactly in the
center of the ideal path to follow, and always taking the turns tightly when necessary to turn.
They are bound by honor to follow an exact set of rules when traversing one side of a torch room
to another, never choosing to 'cut' between the emblems as that would be an affront to the
sanctity of the space."

- **Made by docents for docents (user, 2026-12-30).** "The doorway should resemble the symbol for lowercase pi, and the proportions should be best for the docents, not average humans. The torch rooms were made by docents for docents, and not for the convenience or comfort of any other species." Their door is 1.65 m high: a taller visitor must stoop.
  "Never apologizing for the need for humans to stoop through the door is their type of micro-aggression" (user, 2026-12-30). Steps are 0.10 m, as high as a pedestal: "best for docents" (user).
- **The long way round (user, 2026-12-30).** The way to the door lies lower than the outer rings (I-0015), so their docents come to the centre by the west aisle:
  "Worst case is the docents would have extra carpet to walk down, but they wouldn't mind that, because correctness matters above all else, even if it requires going out of your way." They take no step or hop down into it, however near they stand.
  Changed 2027-01-01 (ADR-0042): the carpet of every tier now comes down to that way by proper steps, and where somebody stands on the west aisle they are the way to take.
- **Another's pedestal (user, 2027-01-01).** "It's because of correctness that one shouldn't step on or over or even around another pedestal. If one docent is positioned on the carpet because of its singular status, then the others are required out
  of respect to find another way around."
- **The longest walk is the youngest's** (Claude Opus 5.6, 2026-12-30; extends the long way round): the largest emblems stand nearest the door, and the youngest keep them.
  With every rank the walk grows shorter. To CCTV it is one more thing to mock, a whole room walked round to avoid one step; to a docent there is no other way to go.
- The carpet is the basin round the transport disk, the two aisles on the axis, and the walking
  path in front of each outer ring (I-0015; drawn in the plan layouts).
- A docent steps off the pedestal straight towards the centre onto the carpet, keeps to the
  middle of the path, and turns tightly where paths meet.
- Docents of the innermost ring, and of rooms with a single ring, step directly onto the basin.
- **The hop (user, 2026-12-22).** No carpet reaches the pedestals. "Docents should be able to hop
  across the bare stone floor of the torch room to the nearest carpet after materializing on the
  pedestal. It should be a bit comical to see them deliberately pounce to the center of the
  nearest walkway, which is not that far away, and also the way they avoid the uncarpeted floor
  as if it is lava should often be the source of mocking comments from CCTV." (C-0001)
  Before and during it they "tilt their heads down a bit and look at the carpet where they will land": part of the hop itself, "because
  hopping requires this extra precaution". A movement that is only "looking down at the carpet" may come later (user, 2026-12-27).

- **The drop is a homecoming (user, 2026-12-24).** "The drop movement is like coming home to the docents, arriving at their place of true need and purpose." A docent
  falls with the arms stretched up and the head tilted upwards, in delight, and lands hard, deep in the knees. The delight lingers while the elbows bend,
  the arms fold in front and return to the sides, and the beam of light fades away.
  They blink in it as they do in delight. Drop and delight are "movements ... combined ... but not promoted to the level of a script", as are the hop and the look at the carpet (user, 2026-12-27).
- **It is meant as a critique (user, 2026-12-24)** "on the role that work plays in their lives: it is the core of their identity. Comparatively, the outside world is
  like a pleasant decoration that adorns their stature, allowing them to assert the fallacy that there is no real exclusion, since the privileged few circulate
  freely with the masses (even though the reverse is never the case)."
- **The smile goes with the light.** When the beam is gone the face is composed again, and docents do not remark on what they saw in each other's
  faces. (Claude, 2026-12-24; extends the drop as a homecoming, and Voice and manner)
- **The friend below.** Asked about the shunned, a serving docent names a friend in the outer lands, warmly and at once. None can name a time the friend came up.
  (Claude, 2026-12-24; extends the critique above)

## Voice and manner

Pride and dignity; the room is sacred to them.

**No docent speaks in a torch room.** They sign, and sing without words, and deny that the song says anything; "very precise in every act and motion" (user, 2026-12-31; [I-0028](../ideas/I-0028-the-silent-rooms.md)).

**They communicate with their bodies and express themselves with song.** Hair and ears are the overlap and do both: `confront` is a sign, "Hey, what's up?", and during song hair and ears are very active. With humans they are curt and to the point; small talk repels them; they do not judge, and remember every interaction accurately (user, 2027-01-01; [I-0030](../ideas/I-0030-how-docents-talk-with-others.md)).

## Decided

- All of the above. (user, 2026-12-21)

- **Faces are kind, never mean** (user, 2026-12-23): rounded, not angular; no strong cheekbones or dark shadows on
  the cheeks. Room between nose and mouth.
- **Ears** keep their shape but are not large; they match the face in colour. One skin tone from head to toe.
- **Earlobes are expressive** (user, 2026-12-23): they fold back when shy and gesture toward a loved one when flirting. **They
  keep their form** (user, 2026-12-24): no deformation. Flirting is a slight curl up of the lobe as it is, with
  "more blinking, in groups of two or three blinks in quick succession" (user, 2026-12-27; in delight they blink slowly, "with the eyes partially closed
  between blinks", "not the same kind of rapid blinking"); folding back, the outside of the ear comes back until
  it reaches the head and the lobes lie against the neck.
- **Hands** (user, 2026-12-24): at rest the fingers lie together, slightly curled, in a relaxed cup, and the hands swivel back and forth ever so
  slightly. The little finger may be "a bit irregular", but lies beside the ring finger, not bent under it (user, 2026-12-26). Fingers are splayed only at the beginning of the drop, in the middle of the hop, of startle and of confront, in tense and in attend. Shy: arms close to
  the sides, hands relaxed. Withdraw: cupped hands behind the back.
- **Attend** (user, 2026-12-24): one slow sweep forward that eases at its end, brows raised, eyes squinting slightly to focus, "fully taking in what is directly in front", while the hair
  draws back so that no stray lock interferes with the focus.
- **Neck and eyebrow hair lies slicked back**; it looks scattered only when the docent is surprised or disturbed.

## Suggestions

- The docent is the natural one to say, since 2026-12-31 in signs, "You were not invited here" (torch-room step TR-0F).
  (game-design, 2026-12-21)

From building the species (docent-characters, 2026-12-23), none decided:

- The reference is for proportions only; the design is otherwise original (rounded ears, broad
  nose, brows, homespun clothes), so nothing depends on the film character.
- **World identity:** tunic, trim and sash take the world's hue. The clasp with one stud per unit of the
  world's number is withdrawn (no jewellery), so **a world is told by colour alone again** (I-0007).
  A woven mark in the sash or hem could carry the number instead.
- **What a world shares:** colour and cut of the clothes, and the swatch's colour. Everything else is the docent's own. (since 2026-12-24)
- **What the swatch does in each clip** (made in building, 2026-12-24): it lies along the locks beside it and does what they do, about a seventh of a second
  sooner; every eleven seconds or so a wave runs along it. It acts alone only to show the way (`point`), wipe the brow (`tense`) or lie over the ear (`shy`). It
  glows in `confront`, `startle` and `attend`; ripples and sparkles in `delight` and `flirt`. These are defaults until conversation sets them.
- **Twelve hairstyles** named for what they move like: heron, breaker, cascade, willow, windward, wings,
  plumage, flame, nautilus, fern, corona, eddy. Within a world they are dealt out, so no two of its first
  twelve docents share one; parting, lean, wave, curl, length and volume then vary by docent. The
  pale lock some had is no longer dealt out, so that nothing competes with the swatch (2026-12-24). The builder makes serving docents, so none is bald (2026-12-24).
- **Hair movements built in:** rising in surprise, withdrawing from the face, leaning left or right, wrapping, standing
  to confront, and a wave that travels through it.
  In the startle clip the hair rises before the face reacts and settles last.
- Hair and ears are the docents' second voice, as light is for the fireflies (C-0004): they may tell the attentive
  player what a dignified docent would not say. Reading them is observation, not knowledge (VISION), and could be
  learned from docent to docent, since the language is the same for all. Young, short-haired docents are harder to read.
- A docent who cannot serve still speaks with ears, brows and voice, and is met among friends outside the torch rooms: never
  pitied, never a puzzle to solve. (Claude, 2026-12-24, revised after the user's second round; stands unless the user objects)
- Two independent gender qualities (masculine 0 to 1, feminine 0 to 1) instead of one scale. They show in face, neck and shoulders; the trunk is the same for all (user, 2026-12-26).
- Rank could show in dress: a longer tunic or wider trim for presiding docents.
- `walk` and `run` (user, 2026-12-27: "walking and running", first "without traveling on the carpet"): on the spot, on the carpet and along it. The walk is upright and unhurried, one second for two steps; the run is light, three steps a second,
  leaning a little, the hair drawn back and the ears half folded. (How they carry themselves: Claude Opus 5.6, 2026-12-27; extends Pride and dignity)
- **Exertion excites the hair** (user, 2026-12-27): in walk and run it undulates "as in delight, both because of the wind in their hair and because the exertion excites a higher energy state for their body overall"; in the walk
  "less than delight, but more than would be caused by air flow". Taken from `delight` itself: the run has all of it, the walk 55 percent. The swatch ripples along but keeps its sparkle and glow for joy (Claude Opus 5.6, 2026-12-27; extends the language of the hair).
- **Built on what is there** (user, 2026-12-27; ADR-0036): "there should always be a way to systematically build on what has been done in the past".
- `greet` (user, 2026-12-27): "more like a 'power salute' in which the four fingers are pressed against the palm, not clenched but flat, and the thumb resting beside the group, straight up", "essentially the same position [t]he hand takes for **Since 2027-01-01 it is a sign, "I greet you", made of the letter A of fingerspelling (user); the movement is gone.**
  the fingerspelling of 'a', with the hand close to the shoulder, and a slight push forward for emphasis". With a nod and "a really broad smile" (2026-12-28). The push is "a very quick, snap-like movement, with a tiny reverberation following" (2026-12-28), some 3 cm; the recoil brings "the hand back to its original location"; "no movement from the upper arm at all, it should be all forearm and hand", the forearm steep, and last "the hand should be held higher now, closer to the ear", and the snap "the instant the hand is up there". Refined: fingers "side-by-side", the thumb "a little bent so that it doesn't stick up so much". Later the same can serve fingerspelling and musical instruments. Fist bumps are to follow.
- **All docents have the same hand** (user, 2026-12-28; ADR-0037), in their own size and a little broader or slimmer: the lengths of the fingers are those of a measured hand, for only so do a fist and the tips of thumb and finger close exactly. Hands of the young, for designs of the species outside the torch rooms, are possible but not made.
- `make_fist`, `pinch`, `point_up` (Claude Opus 5.6, 2026-12-29): a raised hand that takes one of the shapes, to look at them and to build on. **Deleted 2027-01-01 (user); the hands themselves, `fist`, `pinch` and `point`, are in the library of the tab "hands", for signs to use.**
- `contrapposto` (user, 2026-12-30): "A new stance should be added for the docents, called 'Contrapposto'. Research this classical type of pose". After the Spear-Bearer of Polykleitos: the weight on the straight right leg, its hip out and up,
  the left foot behind on its ball, the shoulders tilted and turned against the hips, the head toward the leg that carries; the left arm bent, the right one hanging. Every gesture can be laid over it; with the torch in the left hand it is the Spear-Bearer's own order. No hair comes nearer to the torch than 12.8 cm.
  (Which model, the measures and the slow sway of the weight: Claude Opus 5.6, 2026-12-30; extends Pride and dignity)
- `carry_torch` (user, 2026-12-29): the torch of the walls without its mount, scaled "to fit the docent's hand size", "held high, and away from the hair". Some 25 cm above the head and to the side; no hair of any docent comes nearer than 12 cm, standing, walking or running (11 cm as it goes up). 1.42 times larger since 2026-12-30, as large as the torches over the door, flame included (user); the grip stayed as thick as the hand closes around.
  In the left hand, so that the right one can greet or wave meanwhile; the flame has the colour of the docent's torch, like the swatch; the torch grows from the closing hand, and is out and gone before the hand opens (these three: Claude Opus 5.6, 2026-12-29).
- `raise_hand`: the first form of the greeting (user, 2026-12-27: "a hand raised in a friendly greeting"), the right hand open beside the face. The wave is built on it.
- `wave` (user, 2026-12-27): on `raise_hand`, "the fingers closer together", "the hand rock[s] gently side to side, like a metronome"; "the arm moves a little with the wave as well, but most of the motion is in the wrist". Since 2027-01-01 the sign for a hello from afar (user).
- `torso_left`, `torso_right`, `torso_across` (user, 2026-12-27): "the torso to turn at an angle relative to the hips", for "waving to a group of people on different sides of their standing position, or while walking or running, to wave at
  passers by". Any gesture of the arms goes with them, standing, walking or running. The head goes first and a little farther, then the shoulders, last the waist. (How they turn: Claude Opus 5.6, 2026-12-27; extends `greet` and `wave`)
- `drop`: a free fall of about 2 m in 0.6 seconds, then 1.7 seconds in which the arms fold and sink and the delight fades. `hop`: 0.975 m ahead and 0.10 m down, to the middle of the carpet of the plans.
- **Scripts** (user, 2026-12-25; ADR-0031): movements in a row, later with directions such as "walk the centerline of the carpet" and scripts within scripts,
  such as "promenade": off the podium and along the curved carpets to the centre disk. The first is `intro`: drop, hop, attend, which "might be a way to
  introduce each docent character before game play begins".
- First clips: idle, the hop to the carpet, startle, and attend (bending to work, fingertips joined, while the hair clears itself).

## Open questions

- Do the octaves (6, 12 in world 3) dress as their base world does?
- How do presiding docents differ in appearance?
- ~~Does age, seen in the mane, carry rank in the merit-based hierarchy?~~ Yes: rank follows age and experience (user, 2026-12-25).
- Who presides where an inline minibrot is not the smallest emblem? So it is in the rings 5 (`W5-I1`) and 6 (Q45, LORE).
- How should a world be told without colour (I-0007)? Swatch and tunic both say it by colour only. The way a swatch sparkles or moves could carry the number.
- A docent who served and no longer does: does the swatch stay (Q39, LORE)?

- Are docents among the advisors who may be misinformed or riddling (I-0002)?
- How a docent's form relates to its world's symbols (I-0003).
- What the advantages are of a world with no presiding docent.
- Background questions are kept together in [LORE.md](../LORE.md#to-discuss) (Q5, Q7, Q12 to Q15).

## Existing work

- **The archetype:** [docents/archetype.json](docents/archetype.json) (107 genes), built by
  `skills/character-archetype` (ADR-0026).
- **First population (2026-12-23):** one docent for each of the eight torch worlds, rigged (103 bones,
  52 ARKit expressions, Rigify controls) with idle, hop, startle, attend, shy, flirt, withdraw, confront and delight clips, in
  the asset library until 2026-12-29, then deleted: the docents in the app come from the shared kit.
- **Hairstyle designs:** the twelve styles are in [docents/hairstyles.json](docents/hairstyles.json); the busts that showed them were
  deleted with the first eight docents. See [docents/README.md](docents/README.md) for making
  new versions.

## History

- 2026-12-21: created from the design session.
- 2026-12-22: the rule for crossing a torch room: carpet only, middle of the path, tight turns,
  never between the emblems (user); the hop from pedestal to carpet, the bare floor "as if it is lava".
- 2026-12-23: the species described (user); archetype and first population built.
- 2026-12-23 (later): animal and abstract forms retracted; the species' calling and evolution; hair, forehead
  and upper body revised (user). All eight docents rebuilt.
- 2026-12-23 (third pass): self-governed, moving hair that grows with age; lobes; no ties, no jewellery, no
  facial hair (user). Hairstyle inventory made; ties, braids and the clasp removed.
- 2026-12-23 (fourth pass): the eight docents and twelve hairstyles imported into the asset library (user request).
- 2026-12-24: faces rounded, ears smaller, skin tone evened, earlobes rigged, neck and brow hair slicked, room above the mouth (user
  notes). All eight and the twelve hairstyles replaced in the asset library.
- 2026-12-24 (later): hair and ears as one language (withdraw, confront, delight); baldness as a disability; care among docents (user).
- 2026-12-24 (later still): hands follow the arms in every clip; joined fingertips when attending (user).
- 2026-12-24 (population): 158 docents, one per emblem, assembled in the app from a shared kit for review (ADR-0027, user request).
- 2026-12-24 (lore): the training and test regime; the shunned; the player as a recruit (user, I-0020).
- 2026-12-24 (second round): no separation outside the torch rooms; accepted as normal; the purpose of the torch rooms (user, I-0022).
- 2026-12-24 (third round): the outer lands; an ordinary docent needed in a torch room (user, I-0023, I-0024).
- 2026-12-24 (fourth round): slopes, the way in from the summit, the clans and their life (user, I-0023, I-0025, I-0026).
- 2026-12-24 (evening): no family likeness; the torch-coloured swatch; clips `point` and `tense` (user, ADR-0029).
- 2026-12-24 (night): the swatch is a thin ribbon, and is won; docents named by room code (user, ADR-0030).
- 2026-12-25 (afternoon): a strong neck from behind, with ridges of spine; collar bones (user).
- 2026-12-25 (later): scripts, first `intro` (user, ADR-0031).
- 2026-12-25: standing collar; neck fur on hold; the sash is tied on the right, its ends hang down (user).
- 2026-12-24 (last): half-almond neckline; fuller fur round the neck, tucked in behind (user).
- 2026-12-24 (night, later): the swatch begins at the hairline and flows with the hair; conversation is to drive it (user).
- 2026-12-31: signs and wordless song in the torch rooms; precision in every motion (user, I-0028).
- 2027-01-01: greeting, wave, startle and withdraw are signs; delight, shy and flirt say how a sign is meant (user, I-0029).
- 2027-01-01: how they talk with others, and part (user, I-0030); hair and ears both communicate and express (user, I-0031).
