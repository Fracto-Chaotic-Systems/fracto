# game — design workspace

Everything about what the Fracto game *is* lives here: ideas, the state of each
game experience, specifications, implementation prompts and playtest notes.
Decided in [ADR-0024](../docs/decisions/0024-game-design-in-root-game-folder.md);
the overall process is in [docs/game-development-plan.md](../docs/game-development-plan.md).

Files are Markdown, written for agents first and kept readable for people: a small
YAML header for the facts an agent filters on, then short sections under fixed
headings. Game code does not live here (a small script that generates one of these documents may).
Executable rules go in `sdk/game/` and are tested from `test/game/` (`npm run test:game`).

## Read order for an agent

1. This file.
2. [REGISTER.md](REGISTER.md) — the index of every item. Find things here, not by searching.
3. [VISION.md](VISION.md) — premise and pillars (empty until the first design session).
4. [LORE.md](LORE.md) — the background story, what is hidden from the player, and the questions still to discuss. For any
   story, character or challenge work.
5. Only the items the request touches. For an experience, start with its `STATE.md`.

## Folders

| Path | Purpose | One file is |
| --- | --- | --- |
| [INBOX.md](INBOX.md) | Fast capture of raw ideas, unsorted | (single file, append at top) |
| [ideas/](ideas/README.md) | Ideas worth keeping, from rough to accepted | one idea, `I-0001-slug.md` |
| [characters/](characters/README.md) | Recurring characters and their part in play | one character, `C-0001-slug.md` |
| [experiences/](experiences/README.md) | Player-facing parts of the game and their current state | one folder per experience, with `STATE.md` and `FLOW.md` |
| [worlds/](worlds/README.md) | The worlds and their destinations; the generated destination manifest | working documents |
| [specs/](specs/README.md) | Exact rules, numbers and test cases | one specification, `S-0001-slug.md` |
| [briefs/](briefs/README.md) | Self-contained implementation prompts | one work package, `B-0001-slug.md` |
| [playtests/](playtests/README.md) | What happened when something was played | one session, `P-YYYY-MM-DD-slug.md` |
| [templates/](templates/README.md) | Starting files for all of the above | — |
| [LORE.md](LORE.md) | The background story in one place: facts, whose idea each is, who knows it, open questions | (single file) |
| [CONTRIBUTORS.md](CONTRIBUTORS.md) | Who made what, people and agents alike; add your own row (ADR-0035) | (single file) |
| [VISION.md](VISION.md), [GLOSSARY.md](GLOSSARY.md) | Premise; game terms and the mathematics behind them | — |

## What to do with a request

| The user says | Do this |
| --- | --- |
| A rough idea, in passing | Add an entry at the top of `INBOX.md` in the user's words. Do not interrupt other work to develop it. |
| "Sort the inbox" (or the inbox passes about ten entries) | For each entry: make an idea card, merge it into an existing card, or drop it with a reason. Remove it from the inbox and add or update the register row. |
| An idea to develop now | Create or open its card in `ideas/`, fill what is known, list what is not under Open questions. |
| "Where does X stand?" | Read `experiences/<key>/STATE.md` and the items it links. Answer from those. If the answer needed anything not in STATE, fix STATE. |
| A completely new direction | Make an idea card with `direction: true`. Do not change existing experiences. If it is explored further, give it its own experience folder in state `exploring`. |
| "Specify X" | Write `specs/S-….md` from the idea card. Set the idea to `specified`. |
| "Build X" | Write one brief per work package from the specification, then implement or hand it to another thread. |
| The user played something | File a playtest note; update the STATE files and ideas it affects. |

## Header fields

```yaml
---
id: I-0001            # I idea, X experience, C character, S spec, B brief, P playtest. Never reused.
title: Short name
type: idea            # idea | experience | flow | character | spec | brief | playtest | plan
state: seed           # see States
experiences: [pre-play]   # experience keys this belongs to; may be several or none
layers: [design]      # design | rules | content | state | direction | presentation
links: [I-0003, ADR-0005] # related items and decision records
updated: 2026-12-20
---
```

Optional: `direction: true` (a new direction for the whole game), `supersedes`,
`revision` (specifications).

## States

| State | Meaning |
| --- | --- |
| `seed` | captured, one or two lines |
| `concept` | what the player does, the mathematics behind it and the open questions are written |
| `specified` | a specification exists and works on paper |
| `prototyped` | rules are tested and it can be played on the feature tests page |
| `playtested` | the user has played it |
| `accepted` | the user accepts it; briefs are written |
| `shipped` | on the Play page |
| `parked` / `retired` | set aside for now / not wanted; the reason stays in the card |

Experiences use `exploring`, `active`, `parked`, `shipped`. Flow steps use
`built`, `partial`, `placeholder`.

## Rules

- **Every item has a register row.** Add or update the row in the same edit as the item.
- **One fact, one place.** Link by id instead of repeating. An idea that serves several
  experiences lists them all in `experiences:`; it is not copied.
- **Nothing is deleted.** Park or retire it and say why. Rejected ideas stop being re-proposed that way.
- **Record the user's words separately from suggestions.** In a card, "Decided" holds
  only what the user decided; an agent's proposals go under "Suggestions" until accepted.
- **Lore suggestions are adopted unless the user objects** (user, 2026-12-24: "If I disagree with any of your suggestions, I'll point them out,
  otherwise go ahead and incorporate them into the lore, with citations"). Put them under "Extensions", never under "Decided", cited as
  `(Claude, <date>; extends <what>)`, and tell the user about each one, so that there is something to object to. This holds for
  lore; rules of play, scope and code still need the user's decision. Suggestions made before that day stay suggestions.
- **Unanswered lore questions go to "To discuss" in LORE.md** with a number, and come back in a later session.
- **Mark placeholders.** Anything invented to fill a gap is labelled `placeholder`.
- **Keep STATE.md current and short.** It is what lets a chat switch context quickly.
- **Use precise terms.** Check `GLOSSARY.md` before using a term; avoid words that already
  mean something else in Fracto, and record any new term there.
- **Mathematics goes in the card.** Name the SDK module or document that defines it.
- Significant, hard-to-reverse choices also get an ADR in `docs/decisions/`. Reserve the
  number in this thread's row of `memory/THREADS.md` before writing the record.
- **Stay inside `game/`.** Other agents share the root working tree. Index new game documents
  here and in `REGISTER.md`, not in `docs/README.md`. Touch shared root files
  (`docs/decisions/INDEX.md`, `docs/README.md`, `CLAUDE.md`, `package.json`) only when a
  decision record or a test script requires it, and say so in the LOG entry.
- **Never disturb files outside this effort:** no `git stash`, `git add -A`, `git checkout .`,
  `git reset --hard` or `git clean`. Commit only this effort's files by explicit path, soon
  after each session, so they are not left uncommitted.
- Project rules still apply: see `PROJECT_GUIDELINES.md` and section 8 of the plan.
