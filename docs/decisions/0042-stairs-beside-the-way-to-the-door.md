# ADR-0042: The walking paths of the torch rooms come down to the way to the door

- **Status:** Accepted
- **Date:** 2027-01-01
- **Decided by:** user
- **Contributors:** user (idea and rules); Claude Opus 5.6 (`claude-opus-5-6`: measures, geometry, ways)
- **Affects:** `game/worlds/build_manifest.py`, `sdk/game/WorldLayouts.js`, `sdk/game/TorchRoomShell.js`, asset server `models/environments/torch-room-01`, `-03`, `-05`, `-07`, ui `games/torchroom/`, `games/layouts/`
- **Supersedes:** in the area plan of the torch rooms "Each riser is one step. No staircase is on the layouts", and that the paths of the tiers end at stone at the door
- **Sources:** user, 2027-01-01: "allow the player to step down if it's only one level, and introduce stairs for multi-level step downs. The carpeting should flow up the stairs and the riser transition points"; "the optimal path to a selected
  docent should be calculated with these extra 'short-cuts' available"; "Inline docents who are positioned in carped areas should now block travel"

## Context

The way to the door lies on the level of the centre floor, cut through the tiers. The path of every tier ended above it, so who came from there had to go round by the west aisle, past docents who stand on it in torch rooms 1, 3 and 7.

## Decision

- **Every path comes down to the way to the door**, on both sides, and the carpet with it: one step from the first tier; from each further one by stairs, cut into the tier, as wide as the path, every step 0.10 m high (`riser_m`) and 0.25 m deep (`stair_tread_m`).
- **One goes up or down one riser at a time**, wherever carpet joins carpet.
- **A docent who stands on the carpet closes it**, for docents and player alike. It is a matter of correctness and respect, not of room: "one shouldn't step on or over or even around another pedestal" (user). In torch rooms 1, 3 and 7 the tiers are reached beside the way to the door only.

## Options considered

- **Stairs standing out into the way to the door:** would narrow it. Cut into the tier, they leave it at its full 1.20 m.
- **Deeper steps (0.30 m):** more room, but the docents' steps are short, and 0.25 m is ample for their feet.

## Consequences

- Side rooms (I-0015) will have downward staircases of their own; these are not them.
- Docents follow the same rule as the player, and take the steps where one of them stands on the west aisle. Package 8 of the area plan (docents on the carpet) uses the same ways (ui `torchroom/RoomPaths.js`).
