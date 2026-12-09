# Decision records

This folder records **why** Fracto is built the way it is: significant decisions,
the context they were made in, the options that were rejected, and what follows
from them. Humans and agents read the relevant record before changing the area it
covers, so earlier reasoning carries forward instead of being re-derived.

It is tracked in the root repository (unlike `memory/`, see ADR-0003), so every
machine and agent gets it with a normal pull.

## Files

| File | Purpose |
| --- | --- |
| `INDEX.md` | One row per decision: number, title, status, date, what it affects. Read this first. |
| `0000-template.md` | Copy this to start a new record. |
| `NNNN-kebab-title.md` | One decision per file. |

## How these fit with the other project documents

- `PROJECT_GUIDELINES.md` holds **standing rules** ("always / never"). A decision
  record explains where a rule came from and links to it rather than restating it.
- `memory/LOG.md` holds **what happened** in each session. When a session makes a
  significant decision, its LOG entry links the record.
- `memory/STATUS.md` and `memory/BACKLOG.md` hold the **current state** and open work.

## When to write one

Record a decision when it affects architecture, repository or branch layout, data
or personal-information boundaries, security, release practice, a cross-repo
contract, a shared format (catalog categories, asset records), or long-term
maintainability; or when the user chooses between real alternatives that a later
session could otherwise reopen. Small implementation choices stay in the LOG.

## Rules

1. **Numbering:** next free four-digit number; never reuse a number.
2. **Short:** a record states the ruling and its reasons, not the whole discussion.
3. **Immutable once accepted:** to change a decision, write a new record with
   `Supersedes: ADR-NNNN`, and change only the old record's `Status` line to
   `Superseded by ADR-MMMM (date)`. Then update `INDEX.md`.
4. **Sources:** cite the LOG entries, commits or user statements the record rests on.
   Do not invent rationale; if the reason was never stated, write "Not recorded".
5. **Rejected options:** list the alternatives that were actually considered, with
   the reason each lost. Leave the section as "Not recorded" rather than guessing.
6. **Status values:** `Proposed` (awaiting the user), `Accepted`, `Superseded by …`,
   `Retired` (no longer relevant, nothing replaces it).

## For agents

- At the start of work in an area, check `INDEX.md` for records that affect it and
  read them before changing that area.
- If a task conflicts with an accepted record, **stop and raise it with the user**:
  say which record, what conflicts, and whether you think the task or the record
  should change. Records can become stale; questioning one is expected, silently
  working around it is not.
- Draft new records as `Proposed` when the user has not explicitly made the call;
  the user accepts them.
