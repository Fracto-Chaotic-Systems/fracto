# Register

The index of every item in `game/`. One row per item; update the row in the same
edit as the item. Sorted by id within each table.

## Experiences

| Id | Key | Title | State | Updated |
| --- | --- | --- | --- | --- |
| X-0001 | [pre-play](experiences/pre-play/STATE.md) | Before active play | active | 2026-12-20 |

## Ideas

| Id | Title | State | Experiences | Updated |
| --- | --- | --- | --- | --- |
| _none yet_ | | | | |

## Specifications

| Id | Title | Revision | State | Experiences | Updated |
| --- | --- | --- | --- | --- | --- |
| _none yet_ | | | | | |

## Briefs

| Id | Title | Implements | Repository | State | Updated |
| --- | --- | --- | --- | --- | --- |
| _none yet_ | | | | | |

## Playtests

| Id | What was played | Outcome | Date |
| --- | --- | --- | --- |
| _none yet_ | | | |

## Existing material not yet carded

Built or planned before this folder existed. Each becomes an idea card (state
`shipped`, `prototyped` or `seed`) when it is first discussed; then delete its row here.

| Material | Where | Status |
| --- | --- | --- |
| Prelude (WELCOME to CHAOS, Twelve Note Fugue), confirmation prompt | ui `GamesPlayPrelude.jsx`, `GamesPlayConfirmation.jsx` | built; see pre-play flow |
| Flight over tiles, controls, dashboard, night flight | ui `GamesPlayInteractive.jsx`, `flight/`, `controllers/` | built |
| Autopilot, figure-eight circuit, replaceable flight plans | ui autopilot modules | built |
| Parchment map | ui `GamesPlayMap*`, `Parchment*` | built |
| CRT TV playing the `tv-screens` feed | ui `Crt*`, `GamesPlayTv.jsx` | built |
| Grass strip with ladybugs behind the flight scene | ui `GamesPlayGrass*`; data `components/blueprints/grass-strip/` | built |
| Torch wall; flame colour by orbital cardinality | data `components/blueprints/torch-wall/`; root `sdk/FractoMaterialEffects.js` | built, not publishable for play yet |
| First-person walk mode; "areas" | ui `ComponentStageWalk.js` | walk built, hidden; areas not started |
| Worlds mapping table (1 to 256) and wordnet | ui `Worlds*`, `GamesWordnet.jsx` | built; role in play not recorded |
| Concierge persona, destinations, `transit` plans, dialog tree | ADR-0009, 0010, 0011 | character built; rest planned |
| AI game director | ai `ROADMAP.md` stage 5 | planned |
| Soundtrack arrangements | asset `midi/arrangements/` | one arrangement |
