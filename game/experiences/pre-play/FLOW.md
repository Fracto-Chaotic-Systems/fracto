---
id: X-0001-FLOW
title: Before active play — flow
type: flow
state: placeholder
experiences: [pre-play]
links: [X-0001, ADR-0004, ADR-0005, ADR-0009]
updated: 2026-12-20
---

# Before active play — flow

First draft. Steps marked `placeholder` were invented to complete the chart and
are open to change; steps marked `built` describe what the code does today
(read from the ui README and `GamesPlayFlow.js`, not re-verified in a browser).

```mermaid
flowchart TD
  PP01[PP-01 Open Fracto] --> PP02[PP-02 Sign in]
  PP02 --> PP03{PP-03 Services ready?}
  PP03 -- no --> PP03F[PP-03F Explain and retry]
  PP03F --> PP03
  PP03 -- yes --> PP04[PP-04 Load settings]
  PP04 --> PP05{PP-05 Returning player?}
  PP05 -- no --> PP06[PP-06 Introduce the premise]
  PP05 -- yes --> PP07[PP-07 Restore progress]
  PP06 --> PP08[PP-08 Choose what to play]
  PP07 --> PP08
  PP08 --> PP09[PP-09 Load content]
  PP09 --> PP09C{PP-09C Content loaded?}
  PP09C -- no --> PP09F[PP-09F Show failure and retry]
  PP09F --> PP09
  PP09C -- yes --> PP10[PP-10 Prelude]
  PP10 --> PP11[PP-11 Confirmation]
  PP11 --> PP12[PP-12 Check controls]
  PP12 --> PP13([PP-13 Active play])
```

## Steps

| Id | Step | Status | Today | To settle |
| --- | --- | --- | --- | --- |
| PP-01 | Open Fracto, reach the Games play page | built | ui `Games.jsx`, sidebar "play" | Does the game get its own entry point? |
| PP-02 | Sign in | built | ui `WelcomeOIDC.jsx`; root auth | Is anonymous play allowed? Known personal-information gap in `AUTHENTICATION.md`. |
| PP-03 | Check services are reachable | built | admin `GET /ports`, health checks | — |
| PP-03F | Explain an outage and retry | partial | errors surface per feature | One player-facing message. |
| PP-04 | Load display and control settings | built | Play settings drawer; kept across resets | Which settings follow the account rather than the browser? |
| PP-05 | New or returning player | placeholder | — | Needs a player state model. |
| PP-06 | Introduce the premise to a new player | placeholder | — | Depends on VISION. Concierge could deliver it (ADR-0009). |
| PP-07 | Restore progress | placeholder | — | What is saved; owned by the data server. |
| PP-08 | Choose what to play (destination, experience) | placeholder | — | Destinations catalog and `transit` plans are planned (ADR-0009). |
| PP-09 | Load content: published packages and variant, root tiles, audio, TV feed | built | ui `GamesPlayGrassRelease.js`, flight tile cache (ADR-0004), `GamesPlayPreludeAudio.js`, `useCrtMediaFeed.js` | What else must be ready before play. |
| PP-09C | Decide whether everything loaded | built | publication log and audio errors are detected | — |
| PP-09F | Show a load failure and retry | partial | missing publication log fails visibly; audio offers retry | One consistent failure screen. |
| PP-10 | Prelude: WELCOME, to, CHAOS over the music; skippable | built | ui `GamesPlayPrelude.jsx`, `GamesPlayPreludeTimeline.js` | When it runs (see STATE). |
| PP-11 | Confirmation: "confirm at will / confirm your will" button | built | ui `GamesPlayConfirmation.jsx` | — |
| PP-12 | Check a controller or keyboard mapping is usable | placeholder | mappings exist in `controllers/`; no gate | Is a check needed, or a hint during play? |
| PP-13 | Active play begins | built | ui `GamesPlayInteractive.jsx` | Hand-off to the first play experience. |

## Notes

- 2026-12-20: world 1, the main cardioid, is the home base with a single challenge; it is the
  likely place where play begins after PP-13.

- 2026-12-20: per the main arc, choosing a destination happens during flight (MA-02), which
  is active play, so PP-08 may be retired; the first torch (MA-01) is a candidate for PP-06.

- Development startup currently enters at PP-13 directly; Reset game enters at PP-10.
- Ids are stable. A removed step keeps its id with status `retired`.
