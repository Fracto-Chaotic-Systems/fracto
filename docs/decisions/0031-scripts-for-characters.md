# ADR-0031: Scripts tell characters what to do, step by step

- **Status:** Accepted
- **Date:** 2026-12-25
- **Decided by:** user; the file format and the rule of carrying on from where a step ended by the docent-characters thread
- **Affects:** asset-server `populations/<species>/scripts/`, ui `games/population/KitScript.js`, later the torch rooms and `sdk/game/WorldLayouts.js`
- **Supersedes:** nothing; builds on ADR-0027
- **Sources:** user, 2026-12-25: "A script should begin as a simple list of movements, but in the future should be capable of more complicated directions,
  such as 'walk the centerline of the carpet'. Also, potentially, a script should be able to contain other scripts, such as 'promenade' ... each part of
  the composite script in that example would be a simple movement or set of movements designed like a function in code."

## Decision

- **A script is data** (`fracto-script/1`): a name and a list of steps. A step names exactly one direction and what it is given.
- **Two directions exist now:** `movement` and `script`. (Since 2027-01-01 also `sign`, ADR-0043; `intro` ends with the sign `to-attend`.) A script that calls another plays all of its steps in place; calling itself is refused.
- **Each step begins where the one before it ended**, in place and direction. So a script can be used from any starting point without knowing it, as a
  function can. The one exception is `drop`, which always comes down on the docent's pedestal.
- **Movements begin and end in the same neutral stance.** Where one does not, its first fifth of a second is blended with the pose before.
- **An unknown direction refuses the script** instead of being skipped: a promenade with a missing part would leave the carpet.
- **First script:** `intro` = `drop`, `hop`, `attend`; "might be a way to introduce each docent character before game play begins" (user).

## Not built yet, and how it fits

- **Directions in a place**, such as walking the centre line of a carpet: a new entry in `DIRECTIONS`. It takes its path from the room's plan
  (`WorldLayouts.js`), never from numbers written into a script, and turns it into parts (steps of a walk, turns). It needs a walk movement first.
- **Values given to a script**, such as the starting point of a promenade: a step's direction can be given an object instead of a name.
- **`promenade`:** hop off the podium, then along the curved carpets to the centre disk, each part a script of its own.

## Options considered

- **Scripts as code:** more powerful, but not reviewable or editable as content, and each new one would need a release of the UI.
- **Exporting each sequence from Blender as one long movement:** exact, but every combination would be a new file, and nothing could depend on the room.

## Consequences

- A script is added or changed without Blender, a build or a code change.
- Movements must keep ending in the neutral stance; a movement meant to end elsewhere (sitting, say) needs its counterpart that begins there.
