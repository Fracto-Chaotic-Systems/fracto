---
id: VISION
title: Vision
type: vision
state: in-progress
updated: 2026-12-20
---

# Vision

_Outline of the game as a whole agreed by the user as adequate on 2026-12-20 (tag
`milestone/game-design-outline-v1`). Filled from design sessions with the user.
"Stated" sections hold the user's words or a close paraphrase. Do not infer a
premise from the existing code._

## Why "Fracto" (stated 2026-12-24)

- "How the docents incorporate **the rational number system into their very existence** ... it's **the basic reason the game is called 'Fracto'**."
- Seen first in their music: every world has the same musical structure on its own tonic, and all relations are fractions ([I-0027](ideas/I-0027-harmonic-speech.md)).

## Theme (stated 2026-12-20)

- The main theme is the **recognition of, and interaction with, chaotic elements in
  various fantastical scenarios**.
- **"Chaos" follows the scientific meaning**, not the pop-science notion of chaos as
  craziness or unpredictability.
- Many things were once thought chaotic until tools were built to understand them.
  The user's example: the motion of the planets, understood once calculus existed.
- **"Dealing" with chaos** is what the TV set's rolling text advises the player.
- Related to dealing with chaos is **asynchronicity: the intersection of unrelated
  things or events**.
- The game uses these intersections to show that **unrelated phenomena are sometimes
  integral to our understanding of the world, if we are open to the clues around us**.

## Clarifications (stated 2026-12-20)

- **Chaos in the game:** a deterministic system will sometimes seem disorganized at
  first, until there is a more thorough examination of the clues.
- **What the experience emphasizes:** looking for and perceiving the important
  information, even when there appear to be contradictions or unrelated distractions.
- **Philosophical component:** strong. **Critical thinking and observation matter;
  actual knowledge does not.**
- **"Asynchronous" is meant in the computer-science sense:** operating on separate
  clocks, stacks or memory space, yet required to function within the same program,
  the way an input controller or network driver interrupts a CPU that is doing some
  unrelated activity.
- **The TV set's rolling text** (exact wording): "This is a test of the chaotic
  broadcast system. This is only a test. If this were an actual chaotic event, you
  would be advised to deal with it and carry on with your life."
- The TV set will also supply **comedic input** (to be described).

## Premise and lore (stated 2026-12-20)

- At the beginning the player is given the **first torch, the red one, standing for
  existence**.
- The goal from then on is to **"light" all the other torches**, after a multitude of
  challenges, **so that all the worlds can see their pure nature under the light of
  truth** ("or some similar mythology TBD").
- The torches are important to the lore of the overall story.
- Each **world** has an overriding theme, currently defined in the Wordnet
  associations table shown on the All Worlds page. The table is **open to revision at
  this early stage, but requires absolute definition before the game can be assembled**.

**Who the player is (stated 2026-12-24; not revealed to the player at first):** a **docent recruit**. The challenges of each world
are the endurance tests a candidate must pass to be accepted into the docent ranks. See
[I-0020](ideas/I-0020-the-recruit.md). Behind each challenge door the player takes on **another identity**, a fantastic avatar, for that
challenge only. See [I-0021](ideas/I-0021-avatars.md).

**What the torch rooms are for (stated 2026-12-24):** "to **catalog and document all possible expressions of reality throughout eternity**". The
Mandelbrot Set serves as the catalog system of this infinite library of experiences, like Dewey Decimal numbers, "because of its own infinitely
complex definition". See [I-0022](ideas/I-0022-the-infinite-library.md). **All of the pillars still apply.** The background story as a whole,
with its open questions, is in [LORE.md](LORE.md).

## Worlds, torches and numbers (stated 2026-12-20)

- **Each torch is associated with the world of the same number.**
- **Numbers divisible by 2 are not worlds (aside from 2 itself).** They are higher
  harmonics, "octaves", of their base cardinality: an extended aspect of the base,
  "like a parent", but part of the same world.
- **A world encompasses every harmonic of its base, even outside the pure octaves.
  That is how worlds intersect.**
- **Worlds are not only primes.** A composite forms its own entity, unlike any before
  it. Example: 9 is a harmonic of 3 but not an octave, so it is also a distinctly
  different world with its own torch and set of challenges.
- **Each number is associated with minibrots and circular nodes attached to the main
  cardioid.** The `free_bailiwicks` table holds the coordinates of these locations.
- **Bailiwick:** a self-contained entity, such as a minibrot, with an observable
  taxonomy bounded by the fractal structures emanating from it.
- There may be no other references to the torches than the example component built
  from regular 3D meshes (not from tiles).
- **The number 2, "relation", is a special aspect of existence.** It has no torch of
  its own; it shares torch 1. It exists in half of all numbers, so it is a crucial
  ingredient even without its own identity.
- **Harmonic doubling resembles family or kinship wherever it occurs**, and that
  metaphor "should not be understated".
- **A world is a collection of realms**, like a planet full of different countries,
  cities and geographies. Each world has a distinct character reflecting its theme.
- **Lighting a torch** is a ceremony in the torch room: once every challenge of the world's
  torch rooms is won (every candle lit), the docents combine the candles into the world's
  torch flame. Octaves repeat the ceremony and make the torch more capable. (2026-12-21)
- **Every ending of a challenge (pass, fail, quit) goes next to the torch room**, to
  acknowledge the result, try again, or leave to fly around some more.
- **Future versions:** leave openings for later versions of the game to start the
  torch progression where the previous game left off.
- **The theme associations may need more work**; the user is open to suggestions of
  better mappings.
- **Each destination has its own torch room and unique challenge**; a world has many
  destinations (nodes and minibrots with its orbital count).
- **Misdirection exists to make the player verify all sources**; outright lies are always
  made evident (see I-0002).
- **World 1 is the main cardioid.** It is like the home base, with a single challenge
  (to be described).
- **Worlds are attempted in numeric order.** World 2 is the first challenge to meet
  after clearing world 1, before world 3, "which is actually the second torch".
- **Harmonics unlock after the base.** Once the base torch is lit, access to its pure
  harmonic torch rooms becomes possible (the 10s after 5 is completed). Harmonic torch
  rooms give "even more and better versions of the basic entity".
- Skills available from a harmonic such as 10 would be more advanced or powerful than a
  novice should wield, so at first it **may be visitation only, to see what is in store
  later in the game**.
- **Numbers are won in order, even when no torch is given.** 4 follows 3; there is no
  4-torch trophy, just the ability to progress to world 5.
- **Resonance:** to see within a harmonic torch room the player needs the base torch.
  Resonating torches also work, dimly, in related environments. The arc over each
  challenge door shows all eight torches, some lit. See [I-0004](ideas/I-0004-torch-resonance.md).
- **Torch 1 is always available but of limited use**, like the wooden sword in the first Zelda.
- **Light and colour follow multiplication:** torches combine into a composite
  illumination, and mixed colours give the colour of the product, not a real-world blend.
- A harmonic's torch rooms can be visited once its base torch is lit (10 after 5), but the
  number itself is won only in its turn (10 after 9). (confirmed)
- **The sequence ends at 16.** Getting the final torch leads to the 16 challenges, "like the
  final bosses", where all the torches can be used in creative ways. See [I-0009](ideas/I-0009-the-sixteen-challenges.md).
- **The ending is at the home base.** After the various minibrot 16s are won, the prominent
  inline 16-node connected directly to 1 is engaged and completed, leading to a solemn
  promenade to the core, where the player is awarded for spending so much time with us.
- **Advanced torch rooms** may sometimes be unlocked. The player may be given a clue
  that an important item can be found in an advanced torch room of a given world,
  without being told which one.
- **Destinations are chosen by a magnitude cutoff per world**, always with their negative-i
  reflections; later versions might continue from 17 onward. Earlier worlds are simpler with
  fewer destinations, later ones harder with more. See [I-0012](ideas/I-0012-choosing-destinations.md)
  and the working [manifest](worlds/MANIFEST.md).
- **Configuration being defined (2026-12-21):** torches 1 to 8 were tested as a simpler
  alternative; the user then asked for a **hybrid** that keeps the odd-numbered torches 1 to
  15 and gives each world about 12 challenges, with every main-cardioid node and mirrored
  pairs built as one design. It will take iteration; the role of the even numbers is open. See
  [I-0013](ideas/I-0013-torches-one-to-eight.md).
- **Release (being reconsidered, 2026-12-21):** a modest first batch of worlds, then worlds
  added in sequence on a predictable schedule, instead of monolithic versions. See
  [I-0014](ideas/I-0014-segmented-rollout.md).
- **Scope: the eight torches.** The details of their acquisition will be the outcome of
  this game's development, "perhaps not evident until much later in this process".
- Torch rooms have side "practice rooms" and each world has its own colour, symbols and
  coat of arms: see [I-0002](ideas/I-0002-practice-rooms.md), [I-0003](ideas/I-0003-world-identity.md)
  and [experiences/torch-room/STATE.md](experiences/torch-room/STATE.md).

### 3. Trustworthy information (accepted 2026-12-20)

- **The ability to trust the information you are given** is a pillar. One cannot make
  sense of a "chaotic" world without complete and accurate information.
- **Collecting information about the environment and scrutinizing it** is key to
  adapting and gaining advantage, for basic survival as well as for our highest goals.
- **Misdirection exists to make the player verify all sources** (forms and limits in
  [I-0002](ideas/I-0002-practice-rooms.md)).
- A painful lesson: **our misconceptions may have been deliberately placed there by
  someone with a motive**. A challenge may be to find out what that motive is, and to
  correct the information in a way that can be shared.

### Accessibility (stated 2026-12-20)

- A colour-oriented theme is a real accessibility problem. **Alternate representations
  must be developed for those who do not see colour**, for example geometric shapes in
  the flames (triangles in a 3-flame, stars in a 5-flame). See [I-0007](ideas/I-0007-accessibility-beyond-colour.md).

### Assumed knowledge (stated 2026-12-20)

- The one thing players are taken to know is the **basic multiplication table**, and it
  can be tutored in a conveniently located torch side room. This is how numerals are
  worked into the story (a chest marked "35" opens to a 5-torch and a 7-torch together).

### Latitude for disruption (stated 2026-12-22)

- Some players will test the boundaries or act in bad faith to see what happens. The game
  honours "the spirit of disruption": it provides for game states that grow increasingly
  absurd and pursues "the logical outcome of those oddball player decisions, no matter how
  ridiculous", where most games allow little beyond the scripted path to victory. See
  [I-0019](ideas/I-0019-latitude-for-absurdity.md).
- **Every world provides for subversion unrelated to its goals**, at least one example
  each: breaking out of a side room to walk a beach, or secret passages that reward
  disruptive patterns of choice like cheat codes.
- **Any win earns the torch, however absurd**, and **refusing to win is never punished**:
  "we should be grateful for the time and not cast the shame of defeat".

### Fair play (stated 2026-12-20)

- The game is full of **lessons learned: about whom to trust, and whether a particular
  risk is worthwhile**.
- **No cruel traps or set-ups for failure. Surprises in good faith are allowed.**

## Suggestions (not decided)

- None open. The four candidate pillars proposed on 2026-12-20 were accepted as pillars 1 and 2.

## Open questions

- What observable quality changes with each octave (24 must look different from 3)?

## Pillars

### 1. Observation, not knowledge (accepted 2026-12-20)

- Critical thinking and observation decide how well a player does; knowledge brought
  from outside the game does not.
- **Equal playing field:** proficiency in any particular subject must not
  automatically give a player an advantage.
- **Knowledge gained through gameplay counts.** It is an important avenue of personal
  growth for the player and should be factored in.

- A proposed check for this pillar, pending worked examples: [I-0001](ideas/I-0001-two-player-test.md).

### 2. Every situation has multiple dimensions (accepted 2026-12-20)

The central idea, in the user's words: there are multiple dimensions to every
situation, and while those different aspects seem unrelated at first, they start to
make sense on closer examination. Three facets, confirmed by the user as a correct
reading of the theme:

- **Apparent disorder always has an examinable cause.** What looks chaotic is
  deterministic underneath, and the game provides the means to examine it. The player
  never has to deal with true randomness.
- **Distractions and seeming contradictions belong to the scene.** They are placed
  deliberately; sorting what matters from what does not is the play.
- **Unrelated events interrupt and turn out to matter.** Something on its own clock
  breaks into what the player is doing (the asynchronous model), and handling it is
  necessary to the whole.

## Characters (stated 2026-12-21)

- Two characters are present for almost all game play, to one extent or another:
  **[CCTV](characters/C-0001-cctv.md)**, a tube TV in the upper left corner of the frame, and
  **[The Concierge](characters/C-0002-the-concierge.md)**, a human figure in the lower right
  corner when present.
- They sometimes act mutually antagonistic but always represent two different views of the
  world, complementary and rarely overlapping: CCTV a raw, unfiltered impulse engine that
  communicates through seemingly unrelated images and clips (superficially the id), The
  Concierge a self-controlled, hyper-organized planner giving deliberate, non-chaotic
  instructions (superficially the ego).
- **Their information is biased by their outlook**: CCTV toward risk, The Concierge toward
  the established plan. Both know everything about the player and each other and filter
  it to fit their narrow belief systems. The player decides which bias helps and which
  harms, through recklessness or lack of adaptability.

## Challenges and progression (stated 2026-12-20)

_"Challenge" is the game's word for a gameplay level (user, 2026-12-20); the notes below
were given using "level"._

- The game is made of **levels**. Each presents a **unique scenario** with its own
  mysteries or challenges.
- **Satisfaction comes from understanding the scenario** and from successfully
  unlocking each mystery or challenge it poses.
- **Every level builds in some way on the previous one**: acquiring skills, more
  effective materials, or access to new areas.
- The purpose of that build-up is that **the player gains confidence based on
  accomplishments**.

## Audience and purpose (stated 2026-12-20)

- The game has a **strong STEM aspect**.
- **For players intimidated by the mere mention of math or numbers:** make it fun to
  learn how important math is to our daily lives.
- **For players who already understand that importance:** a fun excursion into a realm
  they already relate to and feel comfortable in.

## Core loop (stated 2026-12-20)

The main parts follow this basic format:

1. **Flight.** Using the flight simulator and tile meshes, fly around the complex plane
   at will, or by autopilot to a pre-defined destination.
2. **Torch room.** On arrival the scene changes to within a "torch room", which informs
   the player of the next **challenge**.
3. **Realm.** The player enters the realm dedicated to that location, which is an
   aspect of the "worlds" organization (still in progress).

Flow chart with placeholders: [experiences/main-arc/FLOW.md](experiences/main-arc/FLOW.md).

## Mathematics to play

placeholder — table: fractal property → what the player sees → what the player does.

## What the game is not

placeholder.

## How play has evolved

placeholder — dated notes when the premise or loop changes, newest first.
