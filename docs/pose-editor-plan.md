# Pose and motion editor: plan

Agreed with the user on December 31, 2026 ([ADR-0041](decisions/0041-poses-are-made-in-the-app.md)). Step 0, the trial, was tried by the user ("M and R work well"); step 1 has begun. Idea and applications: Mike Hall. Plan: Claude Opus 5.6 (`claude-opus-5-6`).

## What is wanted

> "a general way to edit rigging in the Fracto UI. This means superimposing the rigging structure on top of a model and responding to clicks and drags so that precise poses and motions can be entered into the UI."

Three uses, in the user's words: "the positioning of the arm or angle of the leg in a dramatic pose like contrapposto"; "the fingerspelling alphabet; if the UI is easy enough to use, I could move finger digits around precisely the way the hand should be positioned for each gesture"; and "a working AMESLAN vocabulary if the facility is extended to the upper torso". Best place: probably the "expressions" page; the design is left open.

## Recommendation in short

1. **Start with one hand.** It is the smallest complete case, and the user can judge the feel of the dragging early. The first step is a trial, to be kept or thrown away.
2. **Build it on the docents**, with a small adapter so that other rigged models can follow.
3. **Drag the end, not the joints.** Pulling a fingertip or a wrist bends everything behind it naturally; a ring on each joint is there for the last degree.
4. **Save the pose, not its result.** The app keeps an editable source and makes the movement file from it. Everything that plays movements today keeps working.
5. **Fingerspelling comes before signs.** Signs need two hands, places on the body and the face, and they need a fluent signer's judgement.

It is not a second Blender. Skeletons, skin weights, meshes, hair and cloth stay where they are made now.

## What is there already

| Piece                                                           | Where                                                                     | Use here                                                                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Joint angles over a playing clip, preview only                  | ui `InventoryRig.js`, `InventoryRigControls.jsx`                          | The start for models other than docents. Sliders, no dragging, nothing saved                                              |
| Expressions page: records, variants, thumbnails, revision check | ui `InventoryExpression*`, asset server, `sdk/FractoExpressionCatalog.js` | The way of saving. Its records hold face shapes only (`arkit52`)                                                          |
| Docents from a shared kit, 103 joints, three to each finger     | ui `population/`                                                          | The first subject                                                                                                         |
| One measured hand for all docents (ADR-0037)                    | `kit.json` `hands`                                                        | A hand shape entered once fits all 158, in their own size                                                                 |
| Named hand shapes: `fist`, `pinch`, `point`, `a`, `grip`        | `kit.json` `hands.shapes`, rule `hand`                                    | The new letters join this list. `a` is the first of them                                                                  |
| Layers, postures, scripts, rules (ADR-0031, ADR-0036)           | ui `KitMovement.js`, `KitLayers.js`, `KitScript.js`                       | A sign is a layer; a spelled word is a script                                                                             |
| Feet on the floor, a leg bent to reach                          | rules `soles_on_floor`, `foot_on_floor`                                   | The same calculation, driven by the mouse                                                                                 |
| Drag, ring and chain tools of three.js                          | `TransformControls`, `CCDIKSolver`                                        | `TransformControls` for the rings. For the chains our own small solver, because a knee and a finger may bend only one way |

**Missing:** showing and picking joints on the model, dragging, limits of the joints, undo, an editable pose format, a timeline, and any way to save a movement from the app (movements are files that the asset server only reads out).

## How it would feel to use

**Page.** "Expressions" gets four tabs: **face** (as today), **hands**, **poses**, **motions**. All four are ways of expressing something, and they are used together in signs.

**On the model**

- The skeleton lies over the figure, visible through skin and cloth; a switch shows it for the hand, the upper body or everything. Joints that can be moved grow under the pointer.
- **Drag a tip** (fingertip, wrist, ankle, head): the chain behind it follows and respects how far joints can bend.
- **Click a joint**: rings appear, one for each way it can really turn. A knuckle has bend and spread; a middle finger joint only bend. Shift is fine movement, the number can be typed.
- **Pins** hold what must not move. Both feet are pinned at first, so moving the hips of a contrapposto bends the legs by itself.
- **Touch:** a fingertip near the thumb, the palm or another finger snaps onto the skin and stays in contact.

**Beside it**

- For each finger a few plain sliders: curl, spread, and for the thumb where it lies. Most letters are quicker to rough in with these and to finish by dragging.
- Undo and redo without limit, left to right mirroring, copy and paste of a finger, a hand or an arm, "back to rest" for a part.
- Fixed views for hands: palm, back, thumb side, and **as the other person sees it**, which matters for signs.
- A photograph or chart of one's own beside the model as a reference. It stays in the browser and is not uploaded.
- Try it on another docent with one click: slim, broad, small, old.

**Motion** (later step): key poses on a line, each with a time and how softly it is reached. The poses before and after show as ghosts. A tip's path through the air is drawn and can be pulled into shape, for the letters J and Z.

## How it would be built

```
 subject (docent, later any rigged model)      joints, limits, where they are now
        │
 overlay ── pointer ──► solver (pure numbers)  "this tip there, those pins fixed" → turns of joints
        │
 pose document  ── undo, mirror, save          what the user meant; editable
        │
 compiler ──► fracto-movement/1                what the game already plays
```

- **Subject adapter.** The editor asks for joints, rest turns and limits, and gives back turns. One adapter for the docents' kit, one for models of the library (`InventoryRig.js`).
- **Solver.** No three.js and no page, so it is tested by itself, as `RoomWalk.js` is: two bones (arm, leg), a finger, the spine, limits and pins.
- **Joint limits** are a new table for the species. None was found in the kit. To begin with, usual human ranges, widened wherever an existing movement goes further.
- **Two kinds of pose document:**
  - _Hand shape_: turns of the 15 finger joints of one hand, mirrored for the other. Because all docents share the hand, it transfers exactly.
  - _Body pose_: turns, plus what is **held to a place**: feet to the floor, a hand to the chin or the chest. This is what must be stored as an intention, since arms and heads differ from docent to docent. Turns alone would put a slim docent's hand in the air and a broad one's into the cheek.
- **Motions** are poses in time, with the hand shape, the place of the hand and the face each on a track of its own.
- **Saving** through the asset server like reviews and expressions are: signed in, with a revision check, written to a temporary file first, each with its author (ADR-0035). Sources in a folder of their own, `populations/docent/poses/`; the movement beside the others, marked as made in the app. `motion.py` leaves those alone, and the test that compares fingerprints covers them too (ADR-0036).
- **Editing a movement that a script makes**, such as contrapposto: the app does not change that file. It keeps the user's corrections as a layer on top. Once they are good, they can be put into the maker.

## Fingerspelling and signs

The language is called American Sign Language, ASL, today; "Ameslan" is an older name for it. The plan uses ASL.

**The alphabet**

- 26 letters need fewer hand shapes than letters: some share a shape and differ in how the hand is turned. [ASL University](https://lifeprint.com/asl101/pages-layout/fingerspelling.htm) lists G and Q, K and P, I and J, H and U. So shape and direction of the hand are stored apart.
- Only J and Z are drawn in the air. The other 24 are still, and can all be made in the first step.
- Spelling a word is more than a row of letters. The hand stays near the shoulder, does not bounce, and [a double letter gets a small slide, bounce or repeat](https://en.wikipedia.org/wiki/American_manual_alphabet). That becomes a small speller: type a word, see it spelled.
- Hard ones to try first, since they show whether the hand is good enough: **R** (crossed fingers), **M, N, T** (thumb under fingers), **E**, **O**.

**Signs.** Linguists describe a sign by [five things](https://open.maricopa.edu/essentialsoflinguistics/?p=60), and each has its place in the editor:

| Part of a sign                | In the editor                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| Hand shape                    | the saved shapes                                                                       |
| Direction of palm and fingers | wrist and forearm                                                                      |
| Place                         | a named spot on the docent's own body: chin, temple, chest, the other hand, free space |
| Movement                      | the path between key poses                                                             |
| Face, head, shoulders         | the "face" tab and head joints. This is grammar, not decoration                        |

**What to be careful about**

- Deaf communities have often met signing avatars [with scepticism or rejection](https://www.frontiersin.org/articles/10.3389/fcomm.2022.798644), and one main reason is that signers were not involved. So every letter and sign has a state: _draft_, or _checked by a fluent signer_, with name or role as they wish. Nothing unchecked is shown to players as ASL.
- A vocabulary is a list of single signs. ASL has its own grammar, so signing English word by word is not ASL. Translating sentences is not part of this plan.
- A docent is no human: large head, short arms, ears in the way. Some signs near the head may need adapting, which is again a signer's decision.
- Reference pictures and videos are looked at, not copied into the project, unless their licence allows it.

## Steps

One at a time, each useful by itself. Sizes are relative to one another.

|     | Step                                                                                                               | Size | Done when                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------ | ---- | --------------------------------------------------------------------------------------------------- |
| 0   | **Trial:** the right hand of one docent, large; skeleton over it, drag a fingertip, rings on a joint. No saving    | S    | The user has made an R and an M, and says whether it feels right                                    |
| 1   | **Hand shapes:** limits, touch, sliders, undo, mirror, views, saving; tab "hands"                                  | L    | 24 still letters are saved by the user and look right on the slimmest, broadest and smallest docent |
| 2   | **Body poses:** arms, legs, trunk, head; pins for feet and hands; corrections over existing movements; tab "poses" | L    | The user has finished contrapposto in the app, and gestures still lie over it                       |
| 3   | **Motions:** key poses in time, paths, ghosts; the speller; tab "motions"                                          | L    | J and Z work, and a typed name is spelled at a natural pace                                         |
| 4   | **Signs:** places on the body, two hands that touch, face track, word list with its state of checking              | L    | Ten signs chosen by the user, checked by a fluent signer                                            |
| 5   | **Other models:** the concierge and imported characters                                                            | M    | A pose is saved and played on a character that is no docent                                         |

Steps 2 and 3 can change places. If fingerspelling matters most: 0, 1, 3, then 2.

## Risks

- **Feel.** Precise dragging in 3D on a flat screen is the hardest part. That is why step 0 exists and why sliders stand beside it.
- **Skin that passes through skin.** Crossed fingers, a thumb under fingers and a hand on the face can cut into one another. The touch calculation exists for the present shapes; whether it is quick enough while dragging must be measured in step 0.
- **The hand's own limits.** Each finger has three joints and the palm has none, so it cannot cup. The little finger may not reach the thumb well. If a letter fails for that reason, the kit needs a joint more, which means a new kit from Blender.
- **Two makers of movements**, scripts and the app. The rule above (the app only adds, never overwrites) must be tested from the start.
- **Other chats** work on the same files, `KitMovement.js` and `GamesInventory.jsx` above all. New code goes into a folder of its own.

## Agreed (user, December 31, 2026)

1. **Letters first** after the trial: "if that can be mastered, then other delicate movements like moving chess pieces should be possible".
2. **One average docent** by default, the extremes one click away.
3. **Tabs** face, hands, poses, motions; the page stays "expressions".
4. **Mouse first**, touch allowed for.
5. **Right hand first**, the left is its mirror.
6. **The user judges the first round**: "I'm not a fluent signer but I can judge the initial round of results". A fluent signer is still needed before players are told that it is ASL.
7. **What signs are for:** in the torch rooms docents never speak; signing is how they talk ([I-0028](../game/ideas/I-0028-the-silent-rooms.md)).

## Step 0: what the trial has

Page "expressions", tab "hands"; code in ui `src/pages/games/pose/`. Pulling a fingertip or joint, rings, sliders, undo, five views, stop at touch, four docents, both hands, a draft for every letter in the browser.

**Found out while building it**

- The angles say what the game's own shapes are to within 0.002 mm, so `fist`, `pinch`, `point`, `a` and `grip` can be starting points.
- Working out a pull takes about 1 ms and the touch 1 to 4 ms: quick enough while dragging. Touch is reckoned with rounded rods for the fingers, not with the skin itself.
- Fingers can be crossed. A finger under the thumb does not come out until the thumb is lifted, as on a real hand.
- Not in it yet: snapping onto skin, saving for the game, copying a finger, a picture of one's own beside the model.

## Step 1: so far

- **The user's verdict on the trial:** "M and R work well, usually the "stop at touch" had to be disabled to hide the thumb in M". He made A, B, C, D, E, M and R; they are the first drafts in the project (`populations/docent/poses/hands.json`); F and the beginning of J followed.
- **Touch:** in none of them but E and R is a finger noticeably in another by the editor's reckoning, so the thumb did fit in M; only the way there was barred. Now a finger that is pulled goes to where there is room for it. From the palm side, one pull of the thumb ends within 3 mm of the user's own M on the smallest, the average and the largest hand.
- **Saving** by itself after every change, with the browser as a safety net. A fingertip let go close to something lies down on it.
- **Wrist, arm and movement** (user, December 31): letters need the wrist "angled down, such as p and q, or to the side like g and h", the forearm turned for G, H, C and O "so that they are facing the reader"; "the forearm should be vertically plumb to the floor"; J "based on i", Z "loosely based on d, or the existing point gesture"; double letters "a quick forward shake". All of it is in the editor. The forearm had leaned 18 to 19 degrees; now it is plumb on all 158. This took the first part of step 3 forward: J and Z have positions in time.
- **Found out:** docents have large heads and short arms. A G straight across would have its finger in the face, so it points halfway to the reader. In J the hand passes about 3 cm from the head.
- **Changed the same day** (user): the forearm "should be angled in such a way as to allow the signing hand to appear in front of the shoulder, slightly in front of the body", and "the angle of the wrist will change so that the signs themselves are all upright, even if the forearm isn't". So a letter says how the hand stands, and the arm follows. The forearm leans about 40 degrees; G can point straight across now, 84 mm or more from the face.
- **All 26 letters drafted** by the user (January 1, 2027), with copy and paste between letters.
- **Next:** the letters side by side and on small, large and old docents; a fluent signer's eye; the speller, and the game using the shapes.

## Step 4: begun (user, January 1, 2027)

- **Tab "signs":** the whole upper body, and a vocabulary of meanings in groups, each with its weight, origin, reason and how one reads it ([ADR-0043](decisions/0043-what-docents-sign.md), [I-0029](../game/ideas/I-0029-what-docents-sign.md)).
- A hand is placed from a spot of the body, or in the other palm, and stays there on docents of every size. The left hand hangs, mirrors the right one, or has a place of its own. Head, trunk and face go along. Positions in time as in a letter.
- **Found out:** where fingers point and where the palm faces is easier to say than three angles, so these are chosen first.
- **Fourteen made**, judged by nobody yet, among them greeting, distant hello, "that was unexpected!", two forms of excluding; to attend (the movement `attend`), yes, I, you, "thank you; our talk is done" "our talk is done" and "hey, what's up?", which is the movement `confront`; and "I have nothing to offer".
- **Hair, ears and bearing** come from a movement, if the sign names one; hands are laid over it, and what changes there changes here.
- **Later (user):** singing, its motions and the songs, possibly in a tab of their own (I-0031).
- **The rig of the upper body** (user, January 1, 2027): new gestures begin with what he tells Claude, then he sets the angles by eye. Trunk, neck, shoulder blade, shoulder, elbow and wrist have circles that stop where the joint does; fingers are left out.
- **The tab "hands" is the library of fingers** (user): beside the letters, the plain hands, those of the game, and any new one by name, for every sign to use.
- **Variants** of a sign keep only what is different ([ADR-0044](decisions/0044-made-from-one-another.md)); "what hangs together" shows what a sign is made of and what a change reaches.
- **Manners:** any sign can be tried and played as `delight`, `shy` or `flirt` would say it; a docent can turn its back for a sign.
- **On the page "docents"**, tab "motion", the signs that are made can be played by any docent or team, and a script can name them.
- **Not in it yet:** hands that stop at the body and at each other, a path in between that one can draw, legs, a speller.
