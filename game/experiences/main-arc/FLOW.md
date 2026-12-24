---
id: X-0002-FLOW
title: Main arc — flow
type: flow
state: outline
experiences: [main-arc]
links: [X-0002, VISION]
updated: 2026-12-20
---

# Main arc — flow

Steps marked `stated` come from the user (2026-12-20). Steps marked `placeholder`
were added to connect them and are open to change.

```mermaid
flowchart TD
  MA01[MA-01 Receive the red torch] --> MA02[MA-02 Flight over the complex plane]
  MA02 --> MA03{MA-03 Arrived at a destination?}
  MA03 -- no --> MA02
  MA03 -- yes --> MA04[MA-04 Torch room: learn the next challenge]
  MA04 --> MA05[MA-05 Enter a realm of this world]
  MA05 --> MA06[MA-06 Challenge]
  MA06 -- pass, fail or quit --> MA07[MA-07 Torch room: acknowledge the result]
  MA07 --> MA08{MA-08 Torch earned?}
  MA08 -- yes --> MA09[MA-09 Torch-lighting ceremony]
  MA08 -- no --> MA10{MA-10 Player's choice}
  MA09 --> MA11{MA-11 All torches lit?}
  MA11 -- no --> MA10
  MA11 -- yes --> MA13[MA-13 The 16 challenges: minibrot 16s]
  MA13 --> MA14[MA-14 Inline 16-node connected to 1]
  MA14 --> MA15[MA-15 Solemn promenade to the core]
  MA15 --> MA12([MA-12 Award; the worlds see their pure nature])
  MA10 -- try again --> MA05
  MA10 -- leave to fly --> MA02
```

## Steps

| Id | Step | Status | Today | To settle |
| --- | --- | --- | --- | --- |
| MA-01 | The player is given the first torch, red, for existence | stated | — | When and how it is given; relation to pre-play PP-06. |
| MA-02 | Fly around the complex plane at will, or by autopilot to a pre-defined destination | stated | Flight over tiles and autopilot built (ui Play); mesh flight in development | The outer lands below are inhabited (I-0023). Destinations are bailiwicks (minibrots and nodes on the main cardioid) from `free_bailiwicks`; The Concierge controls the flight plan; with autopilot off the player flies and The Concierge helps nervously (C-0002). |
| MA-03 | Arrival | placeholder | — | What counts as arriving in free flight. The Concierge states the location on arrival and gives official passage to the torch room (C-0002). |
| MA-04 | Scene changes to a torch room, which informs the player of the next challenge | stated | `torch_wall` component exists; no scene change; not publishable yet | One torch room per destination (stated). How the room informs; what the torches show. |
| MA-05 | Enter a realm of the world for that location | stated | no realm exists | The location's number gives the world (stated); which realm. |
| MA-06 | Challenge: encapsulated, exits are pass, fail or quit; the player is another being, an avatar, until it ends (I-0021) | stated | — | Everything; depends on the world's theme. A pass gives a skill, a more effective material or access to a new area (stated as progression). |
| MA-07 | Every ending returns to the torch room, which acknowledges the result | stated | — | How each result is acknowledged. |
| MA-08 | Has the player earned this world's torch? All candles on the emblem wall lit | stated ("I'm thinking") | — | Number of destinations per world. |
| MA-09 | Lighting a torch is a ceremonial occasion in the torch room | stated | — | The ceremony. |
| MA-10 | Try again, or leave to fly around some more | stated | — | Whether "try again" restarts the same challenge. |
| MA-11 | Are all torches lit? | placeholder | — | Eight torches (stated). After the last, the 16 challenges follow (MA-13). |
| MA-12 | Ending: the player is awarded at the core; all the worlds see their pure nature under the light of truth | stated (mythology TBD) | — | The award; the mythology. |
| MA-13 | The 16 challenges, like final bosses, using all the torches: the various minibrot 16s | stated | — | Which minibrots; each one's challenge. (I-0009) |
| MA-14 | The prominent inline 16-node connected directly to 1 is engaged and completed | stated | — | Its challenge. |
| MA-15 | A solemn promenade to the core of the home base | stated | — | Its form. |
