# ADR-0001: Record significant decisions as ADRs in `docs/decisions/`

- **Status:** Accepted
- **Date:** 2026-12-09
- **Decided by:** user
- **Affects:** root repository, `CLAUDE.md`, memory protocol
- **Supersedes:** none
- **Sources:** user request in the 2026-12-09 chat on memory banks; LOG 2026-12-09 [decisions]

## Context

Work is split across several Claude chats and other agents that share context only
through files. Decisions were recorded inside `memory/LOG.md` entries, mixed with
activity (for example a dozen "user chose …" lines in one 2026-12-07 entry), so a
new session had to read the history to find the ruling that applies today.
`memory/` is not tracked by git (ADR-0003), so it is not available through a pull.

## Decision

Keep one short record per significant decision in `docs/decisions/`, tracked in the
root repository, indexed by `INDEX.md`, following the rules in this folder's
README. LOG keeps the activity and links the record; `PROJECT_GUIDELINES.md` keeps
standing rules.

## Options considered

- **Keep decisions in LOG only** — the current ruling is hard to find and LOG is
  read only partially at startup.
- **Put decisions in `memory/`** — not version-controlled and not distributed by git.

## Consequences

- Agents read `INDEX.md` at startup (it is included from `CLAUDE.md`) and the relevant
  records before changing an area.
- Records 0002–0011 were drafted retroactively from LOG on 2026-12-09; where LOG
  did not state a reason or alternative, the record says "Not recorded".
