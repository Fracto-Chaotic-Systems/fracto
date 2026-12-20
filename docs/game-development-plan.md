# Game development plan

_Status: section 2 **accepted** by the user 2026-12-20 (ADR-0024); `game/` created the same
day. Section 9 questions 2 to 5 are answered during development. The layout as built
is defined in `game/README.md`, which wins over section 3 if they differ._

This plan gives game design a single home and a repeatable path from a rough idea
to a shipped feature. It deliberately leaves out mesh generation and server
management, which are separate efforts.

## 1. Where things stand

Game material already exists, spread over four repositories:

| What exists | Where |
| --- | --- |
| Play page: prelude with the Twelve Note Fugue and FRACTO title, confirmation, flight over tiles, autopilot, parchment map, dashboard, CRT TV, grass strip | ui `src/pages/games/GamesPlay*`, `flight/`, `README.md` |
| Feature tests page for work not ready for Play | ui `GamesTest.jsx` |
| First-person walk mode (button hidden until "areas") | ui `ComponentStageWalk.js` |
| Worlds mapping table (placements 1 to 256, primes and compounds) and wordnet | ui `Worlds*`, `GamesWordnet.jsx`; its role in play is not written down |
| Published, immutable component packages that Play consumes | asset `components/`, ADR-0005 |
| Component blueprints: grass strip, torch wall | data `components/blueprints/` |
| Flame colour chosen by orbital cardinality | root `sdk/FractoMaterialEffects.js` |
| Concierge persona, destinations, `transit` plans, growing dialog tree | ADR-0009, 0010, 0011; BACKLOG |
| AI game director (world state, events, versioned actions) | ai `ROADMAP.md` stage 5, planned |
| Soundtrack material | asset `midi/arrangements/`, MIDI catalog |
| Orbital mathematics (cardinality, rays, catalog) | root `sdk/orbitals/`, `sdk/FractoCardinality.*`, data `ORBITAL_DATA.md` |
| `composites/` and `environments/` model folders | asset `models/`, READMEs only |

What is missing:

- No document says what the player does, why, or what success and failure are.
  There is no core loop, goal structure, progression or player state model.
- Ideas are recorded only where they were built (page READMEs, ADRs, the LOG), so
  there is no register to build on from one chat to the next.
- Play logic sits inside UI page modules. The UI README already expects a future
  "engine package"; nothing shared can be tested or reused by the AI service today.

## 2. Recommended home: the root repository

**Recommendation: a new top-level `game/` folder in the root repository for design,
with executable rules in `sdk/game/`.** Not the asset server, not the AI server, and
not a new repository yet.

| Option | For | Against |
| --- | --- | --- |
| **Root `game/` + `sdk/game/`** | Design spans every service, and root already owns cross-repo plans, ADRs and the SDK. Rules must be in the SDK anyway: it is the only code the UI, AI and data services may all import. Root `npm test` and `npm run check` already gate it. | Root is the busiest repository. Handled by giving the thread its own folders and committing by explicit path (ADR-0013). |
| Asset server | Already version-controlled; quiet repository. | It owns files and their provenance, not behaviour. Design would sit apart from the SDK that implements it, and rules could not be shared from there (ADR-0002). Content that design produces still belongs here. |
| AI server | Will direct play eventually. | It is a consumer. Its subject-provider contract already reads documents from any repository by logical ID (`main`), so it can ingest `game/` without owning it. Design must stay valid when no model is running. |
| New eighth repository | Clean history and isolation. | Adds a repository to startup fast-forward, update and push scripts before there is anything to isolate. Revisit when the engine package is extracted. |

Each repository keeps one job:

| Layer | Owner | Holds |
| --- | --- | --- |
| Design | root `game/` | vision, concepts, specifications, briefs, playtests |
| Rules | root `sdk/game/` | pure, deterministic game rules and state transitions, with tests |
| Content | asset server | areas, components, characters, music, published packages |
| Player state | data server | progress and saves, migrations, personal-information rule |
| Direction | AI server | persona and director; proposes actions that `sdk/game` validates |
| Presentation | ui | feature tests page first, Play page when accepted |

## 3. Layout

```text
game/
  README.md          conventions, read order, what to do with each kind of request
  REGISTER.md        index: one row per item
  VISION.md          premise, pillars, core loop (placeholder)
  GLOSSARY.md        game terms and the mathematics each one stands for
  INBOX.md           raw ideas, unsorted
  ideas/             one card per idea, I-NNNN
  experiences/<key>/ STATE.md (current state) and FLOW.md (flow chart) per experience
  specs/             one specification per accepted idea, S-NNNN
  briefs/            implementation prompts, B-NNNN
  playtests/         dated session notes
  templates/         starting files
sdk/game/            rule modules, README (created with the first rule)
test/game/           rule and simulation tests (`npm run test:game`)
```

`docs/` keeps cross-cutting engineering plans; `docs/decisions/` keeps the rulings.
A game decision that closes off real alternatives still gets an ADR, linked from
its specification.

## 4. Life of an idea

Every idea has one row in `REGISTER.md` and moves through these states. An idea
may be parked or retired at any point, with the reason kept.

| State | Artifact | Leaves the state when |
| --- | --- | --- |
| Seed | register row, one or two lines | someone wants to explore it |
| Concept | `concepts/<id>.md` | the player's action, the mathematics behind it and the open questions are written |
| Specified | `specs/<id>.md` | rules, numbers and worked examples are complete enough to test on paper |
| Prototyped | `sdk/game` rules + feature tests page | rule tests pass and it can be played |
| Playtested | `playtests/<date>-<id>.md` | the user has played it and accepts it or asks for changes |
| Accepted | ADR if significant; briefs written | all briefs are implemented |
| Shipped | on the Play page | — |

Refinement is a loop from Playtested back to Specified: the specification is
edited, its revision number rises, and the playtest note records why.

## 5. How an idea is tested

| Level | Check | Where |
| --- | --- | --- |
| 0 Paper | worked examples in the specification give the intended result | `game/specs/` |
| 1 Rules | unit tests of the pure rule module | `test/game/`, `npm run test:game` |
| 2 Simulation | scripted headless runs over many seeds, for balance and dead ends | `test/game/` |
| 3 Prototype | playable on the feature tests page, Play page untouched | ui `GamesTest.jsx` |
| 4 Playtest | the user plays; notes filed | `game/playtests/` |
| 5 Release | published packages on the Play page; provenance and deployment gates | ADR-0005, ADR-0012, `deploy/` |

Rules are written so levels 1 and 2 need no browser, no model and no database.
The same modules then validate anything the AI director proposes.

## 6. Working in chats

- A chat that develops ideas reads `game/README.md`, `VISION.md` and `REGISTER.md`
  after the usual memory files, then the cards it will touch.
- Sketching happens in the chat; the result is written to a concept card before
  the chat ends, so the next chat builds on it.
- A **brief** is a self-contained prompt for one work package: goal, repositories
  and files in scope, the specification section it implements, the ADRs that apply,
  acceptance tests, and what to leave alone. Any thread can execute it without
  this conversation's context.
- Each brief names one owning repository where possible, since a commit cannot
  span repositories.

## 7. Phases

| Phase | Outcome |
| --- | --- |
| 0 Foundation | Home decided (ADR). `game/` skeleton and templates. Existing material from section 1 entered as register rows and concept cards, each linked to its current code. |
| 1 Vision | `VISION.md`: premise, pillars, core loop. A table mapping fractal properties (cardinality, period, iteration depth, rays, position in the set) to things the player sees and does. |
| 2 First loop | One complete loop, start to finish, specified, prototyped on the feature tests page and playtested. Small on purpose. |
| 3 Systems | Player state and progression (data server), destinations and flight plans, persona dialogue, audio cues. Each as its own specification and briefs. |
| 4 Engine | Play logic moved out of UI pages into `sdk/game` and an engine package, so Play and the feature tests page share it. |
| 5 Content | Areas and environments built to specification through the existing blueprint and publish-to-game workflow. |
| 6 Direction | AI director stage 5: world state, event history and versioned actions defined from the specifications; the director proposes, rules decide. |
| 7 Release | Tuning from playtests, credits screen, provenance report clean, deployment checklist complete. |

Phases 0 to 2 are sequential. Later phases overlap and are pulled in by what the
first loop needs.

## 8. Rules carried in from existing decisions

- Play consumes only published component packages (ADR-0005).
- The Play page does not change until a feature is accepted on the feature tests page.
- No personal information crosses an API; player progress stays in its owning
  service and the AI service sees an anonymous session (guidelines, ADR-0009).
- Asset provenance gaps do not block prototypes but block final publication (ADR-0012).
- No imports between services; shared code only through `@fracto/sdk` (ADR-0002).
- All repositories on `main`; commit only this effort's files by explicit path (ADR-0013).

## 9. Open questions for the user

1. Accept root `game/` + `sdk/game/` as the home (section 2)?
2. What is the premise in a sentence or two: who is the player, and what are they
   trying to do in the set?
3. What part do the Worlds table and wordnet play in the game?
4. Is the first loop built on flight (destination, transit, arrival), on walking
   an area, or on something else?
5. Single player only for now?

## 10. First steps once section 2 is accepted

1. Record the decision as an ADR and add it to `docs/decisions/INDEX.md`.
2. Create `game/` with README, templates and an empty register.
3. Fill the register from section 1.
4. Draft `VISION.md` in a chat from the answers to section 9.
5. Add `sdk/game/README.md`, `test/game/` and the `test:game` script with the first rule module.
