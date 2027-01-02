# ADR-0046: Docents move without a jerk, and what they touch gives way

- **Status:** Accepted
- **Date:** 2027-01-01
- **Decided by:** user
- **Contributors:** user (both principles); Claude Opus 5.6 (`claude-opus-5-6`: how it is done)
- **Affects:** ui `games/pose/`, `games/population/`, `games/torchroom/`; all threads that make motions
- **Extends:** [ADR-0044](0044-made-from-one-another.md)
- **Sources:** user, 2027-01-01: "Always remember to avoid sudden or jarring movements during these interactions"; "The dimple in the fabric will be a dramatic visual effect when combined with the spotlight during conversation"

## Decision

1. **Every movement in an interaction eases in and out**: speed, and how it changes, begin and end at nothing (`smooth` in `HandMotion.js`). Hands take 0.8 seconds to come up and to go down (`LEAD`), not 0.4.
2. **No effect is switched on or off.** It follows from something that moves softly, or eases by itself.
3. **Clothes give way to a finger** of a hand that signs. The dimple follows from where the finger is, so nothing about it is kept in a sign, and it works for every sign.
4. **A sign says which finger touches** (`touch`), and each docent's wrist is tipped as its own body needs, for they are of different sizes.

## Consequences

- A sign takes 0.8 seconds longer than before.
- A movement that is meant to be sudden, such as "that was unexpected!" (`startle`), is a matter for the user.
