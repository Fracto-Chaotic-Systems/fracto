# ADR-0041: Poses and motions are shaped by hand in the app, beginning with the hand

- **Status:** Accepted
- **Date:** 2026-12-31
- **Decided by:** user
- **Contributors:** user (idea, choices, judgement of the results); Claude Opus 5.6 (`claude-opus-5-6`: design)
- **Affects:** ui `src/pages/games/pose/`, page "expressions"; later asset-server `populations/<species>/`
- **Supersedes:** nothing; builds on ADR-0036 (movements from one another), ADR-0037 (one measured hand), ADR-0035 (attribution)
- **Sources:** user, 2026-12-30: "there should be a general way to edit rigging in the Fracto UI"; 2026-12-31: "Answers to questions 1-5 are accepted"; "I'm not a fluent signer but I can judge the initial round of results"; "this
  exercise is like sculpting, where I can apply my critical eye to the task of refining their movements convincingly"; "The first attempt should be fingerspelling"

## Context

Poses were numbers in scripts, tried and corrected in turns between user and agent. Docents are to be "very precise in every act and motion", and in the torch rooms their hands are how they talk (I-0028).

## Decision

- **The rig is laid over the model and taken hold of there.** The user shapes; agents build the tool and what plays the result.
- **Order:** a trial with one hand, then the letters of fingerspelling, then motion and body poses, then signs, then other models (`docs/pose-editor-plan.md`).
- **Where:** page "expressions", with tabs face, hands, poses, motions. One average docent by default, the extremes a click away. Mouse first, handles large enough for touch. Right hand first, the left one is its mirror.
- **A shape is kept as angles of joints** from the hand at rest: bend, aside, roll. That is what one can read and change; turns are worked out from it.
- **Two judgements.** Form and conviction: the user. Whether it is right ASL: somebody fluent, before the game tells players that it is ASL. Until then letters and signs count as drafts.

## Options considered

- **Blender for the poses:** exact, but far from the game, and not where the docents of the population are.
- **Capture by camera:** quick, but without the sculptor's choice, and it needs a signer.
- **Body poses first:** the hand is smaller and complete in itself.

## Consequences

- The app will write files that scripts write today; it may only add to them, never overwrite (to be settled with saving, step 1).
- What the hand cannot do, such as cupping its palm, shows early. A joint more would mean a new kit.
