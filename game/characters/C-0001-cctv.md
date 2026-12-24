---
id: C-0001
title: CCTV
type: character
state: concept
experiences: [pre-play, main-arc, torch-room]
layers: [design, content, presentation]
links: [C-0002, VISION, X-0001]
updated: 2026-12-22
---

# CCTV

## In one line

A traditional tube TV mounted in the upper left corner of the frame, present for almost all game play.

## Who they are

The user, 2026-12-21: one of two characters "present for almost all game play to one
extent or the other", known as CCTV and The Concierge. Notes on how CCTV factors into
play within every world, realm, torch room and challenge are to follow.

Earlier statements (2026-12-20, see `VISION.md`):

- The TV set's rolling text: "This is a test of the chaotic broadcast system. This is
  only a test. If this were an actual chaotic event, you would be advised to deal with
  it and carry on with your life."
- The TV set will supply comedic input.

## Personality (stated 2026-12-21)

- **The pair:** the two characters will sometimes act mutually antagonistic, but always
  represent two different views of the world, complementary and rarely overlapping.
  Superficially, CCTV represents the Freudian id and The Concierge the classical ego.
- CCTV is **like a raw, unfiltered impulse engine that communicates in abstract ways**.
- The closest literary analogy is the **Orwellian "telescreen", which both informs and
  observes you**.

## Appearance and place on screen

- Looks like a traditional tube TV. (user)
- Mounted in the **upper left corner of the frame**. (user)
- **No camera is present.** The TV hardware is like the character's head, which can
  swivel and move front to back in expressive ways. (user)
- **The screen occasionally displays a cartoonish face**, with dots for eyes and a simple
  curve for the mouth. (user, 2026-12-21)
- **During game play the screen follows the motion of the mouse**, as if observing the
  player's every motion. (user, 2026-12-21)
- Some graphical work rendering the character already exists. (user)

## The name

- "CCTV" is preferred because **"closed circuit" is one way to describe an orbital
  pattern**, and the patterns of orbital points will be incorporated into the art design
  and logic of the game soon. (user, 2026-12-21)

## Role in play

- Communicates **by showing images or short video clips that seem unrelated to the
  current game play, but which turn out to be significant clues to the best (or worst)
  course to follow**. (user, 2026-12-21)
- Supplies comedic input; shows the rolling "chaotic broadcast system" text. (user, 2026-12-20)
- **Flight:** enjoys free-flight "road trips" with a devil-may-care attitude. (user, 2026-12-21)
- **Refused entry:** when the player is turned away from a forbidden torch room, CCTV is
  usually dismayed and may hurl invectives at the gate-keeping policy. (user, 2026-12-21)
- **Channels:** CCTV operates in a world-specific way through the channels available on
  its screen, which unlock as numbers are won and are listed in a "TV-Guide" style display; the player
  changes channel with a TV knob or a controller button. See [I-0010](../ideas/I-0010-cctv-channels.md). (user, 2026-12-21)
- **Toward the docents:** CCTV is an observer of the docents' actions, "and will
  occasionally mock their seriousness and challenge their lack of personal expression in
  increasingly harsh ways". (user, 2026-12-22)
- **The carpet.** Docents walk only on the coloured carpet and hop from their pedestals to it,
  avoiding the bare stone "as if it is lava"; this "should often be the source of mocking
  comments from CCTV." (user, 2026-12-22; C-0003)
- **An outsider's eye.** CCTV sees the docents' class-based system "for what it is", while the docents find it normal. (user,
  2026-12-24; I-0020) It says so rudely and too often, so that the player may miss that it is right. (Claude, 2026-12-24)
- Side rooms, challenges: placeholder.

## Bias and awareness (stated 2026-12-21)

- **Any form of information may be biased in ways consistent with each character's
  outlook on life.** CCTV is more likely to take risks; The Concierge is more likely to
  favour the established plan without any changes.
- **It is for the player to decide which form of bias is in their favour and which could
  be harmful**, whether through recklessness or lack of adaptability.
- **In all situations both characters are clearly aware of everything about the player
  and each other**, but choose to filter that information in ways that reinforce their
  narrow belief systems.

## Voice and manner

- Abstract, impulsive, unfiltered; images and clips more than instructions.

## Decided

- Name: CCTV. Present for almost all game play. Upper left corner. (user, 2026-12-21)

## Suggestions

- CCTV's clips are the asynchronous interrupt of the theme made into a character: unrelated
  material that breaks in and turns out to matter (pillar 2). (game-design, 2026-12-21)
- "Aware of everything about the player" should mean the player's state inside the game. The
  project's personal-information rule keeps account details in their owning service, and the AI
  service sees only an anonymous session (ADR-0009). (game-design, 2026-12-21)

## Open questions

- With a game controller and no mouse, what does the screen follow?
- Is CCTV subject to resonant language (I-0006)?

## Existing work

- ui `src/pages/games/Crt*.js` (casing, armature, cables, vents, screen, effects, motion,
  playlist), `GamesPlayTv.jsx`, `GamesCrt.jsx`, `CRT_SCREEN_CONTENT.md`: a CRT TV that
  swivels and plays the `tv-screens` media feed on the Play page.
- The rolling text was not found in those modules by a quick search (2026-12-20).

## History

- 2026-12-21: created from the design session.
- 2026-12-22: mocks the docents' carpet-only walking and their hop from the pedestals (user).
- 2026-12-24: sees the docents' order from outside (user).
