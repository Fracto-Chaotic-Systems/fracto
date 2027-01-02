# ADR-0044: What docents do is made from one another, by name; a variant keeps only what is different

- **Status:** Accepted
- **Date:** 2027-01-01
- **Decided by:** user
- **Contributors:** user (principle); Claude Opus 5.6 (`claude-opus-5-6`: how it is kept and shown)
- **Affects:** ui `games/pose/`, `games/population/`; asset server `environment/populations.js`, `populations/docent/`
- **Extends:** [ADR-0036](0036-movements-are-built-from-one-another.md), [ADR-0043](0043-what-docents-sign.md)
- **Sources:** user, 2027-01-01: "variants of any sign could exist, and ... changes that occur at any part of a 'cascade' of motions, signs, letters, and so on should be well organized, because it's getting complicated very fast"; "a simple change to the
  polite gesture should propagate to the hostile form if the change is unrelated to the qualifiers"

## Decision

**Everything names what it is made of. Nothing is copied.** From the bottom up:

| What                                              | Is made of                                        | Is kept in                         | A change reaches                                          |
| ------------------------------------------------- | ------------------------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| Shape of the hand: a letter, or one the kit knows | nothing                                           | `poses/hands.json`, `kit/kit.json` | every sign with that hand                                 |
| Expression of the face                            | other expressions                                 | `movements/expressions.json`       | movements and signs that wear it                          |
| Movement                                          | nothing, or another movement that it is laid over | `movements/*.json`                 | what is laid over it, and signs that are it or go with it |
| Sign                                              | hands, an expression, a movement                  | `poses/signs.json`                 | its variants, scripts                                     |
| Variant of a sign                                 | the sign (`of`), and what is different            | `poses/signs.json`                 | its own variants, scripts                                 |
| Script                                            | movements, signs, other scripts                   | `scripts/*.json`                   | scripts that call it                                      |

What a docent signs at a moment is a sign, **in a manner** (delight, shy, flirt) and **in a stance** (standing, walking). These two are chosen when it is signed and are never part of a sign.

- **A variant keeps only what is different**, as small as it can be: one wrist at one moment, or that it turns its back. All else follows the sign it varies, also later. "Excluding you, with the back turned" keeps `{ "turned": 180 }` and nothing more.
- **Its words are its own.** Meaning, reading and context of a variant are what makes it another sign.
- **What hangs together is shown** where one works: what a sign is made of, what a change of it reaches, and each thing that a variant does differently, with a way back. The tab "hands" says in which signs a letter is.
- **What others vary cannot be taken out**, and nothing can be a variant of itself.

## Rules for whoever works on this, people and agents

1. Before something new is made, look for what it can be a variant of, or be made of.
2. Change a thing where it is made, at the lowest place where the change is meant, and look at what it reaches.
3. Never copy angles from one file to another. If two things must agree, one names the other.
4. Something that is named nowhere any more is deleted (user).

Tests watch over it: ui `test/cascade.test.js`, asset server `test/populations.test.js` (every name that a sign uses must be there).

## Options considered

- **Two full signs, kept alike by hand:** simple, and wrong after the first change.
- **Only whole parts can differ** (all hands or none): easier to keep, but a variant that moves one wrist would lose the connection of everything else.

## Consequences

- Where a variant leaves out positions of the other sign, its positions are all its own; it says so ("all positions").
- A variant that was judged good and changes with the other sign is a draft again (user; [ADR-0045](0045-open-things-are-said-while-they-are-easy.md)).
