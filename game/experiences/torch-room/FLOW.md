---
id: X-0003-FLOW
title: Torch room complex — flow
type: flow
state: placeholder
experiences: [torch-room]
links: [X-0003, X-0002-FLOW, I-0002]
updated: 2026-12-20
---

# Torch room complex — flow

Expands steps MA-04 and MA-07 to MA-10 of the [main arc](../main-arc/FLOW.md).

```mermaid
flowchart TD
  TR01[TR-01 Arrive from flight] --> TR02[TR-02 Torch room: learn the challenge]
  TR02 --> TR03{TR-03 Player's choice}
  TR03 -- side room --> TR04[TR-04 Practice room: lighter task or information]
  TR04 --> TR05[TR-05 Gain life energy, practice or a clue]
  TR05 --> TR03
  TR03 -- take the challenge --> TR06([TR-06 To the realm and challenge])
  TR03 -- leave --> TR07([TR-07 Back to flight])
  TR08[TR-08 Return from a challenge: pass, fail or quit] --> TR09[TR-09 Acknowledge the result]
  TR09 --> TR10{TR-10 Torch earned?}
  TR10 -- yes --> TR11[TR-11 Torch-lighting ceremony]
  TR10 -- no --> TR03
  TR11 --> TR03
```

## Steps

| Id | Step | Status | Today | To settle |
| --- | --- | --- | --- | --- |
| TR-01 | Arrive from flight; scene changes to the torch room | stated | no scene change built | The transition. |
| TR-02 | The room informs the player of the next challenge | stated | `torch_wall` component (arc of eight torches over a doorway) | How it informs; which torches are lit and glowing (I-0004). |
| TR-03 | Choose: a side room, the challenge, or leave | stated | — | Side rooms may be visited before an attempt; some need other accomplishments first. |
| TR-04 | Practice room: a lighter task, or information (documents, advisors, artifacts, puzzles, crystal balls) | stated | — | Rooms differ per torch room; information may guide or misdirect. |
| TR-05 | Gain life energy, practice or a clue | stated (life energy), placeholder (rest) | — | A challenge may be futile without enough energy, but is never blocked; a room may also be pure diversion with no effect on play. |
| TR-06 | Go to the realm and the challenge | stated | — | — |
| TR-07 | Leave to fly around some more | stated | — | — |
| TR-08 | Every challenge ending returns here | stated | — | — |
| TR-09 | Acknowledge the result | stated | — | How each result is acknowledged. |
| TR-10 | Has the torch been earned? | placeholder | — | Acquisition is to emerge from development. |
| TR-11 | Ceremony of lighting the torch | stated | — | The ceremony. |
