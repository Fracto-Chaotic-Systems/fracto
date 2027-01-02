# ADR-0045: What is open is said while it is easy to change, and nothing open is published unseen

- **Status:** Accepted
- **Date:** 2027-01-01
- **Decided by:** user
- **Contributors:** user (principle); Claude Opus 5.6 (`claude-opus-5-6`: how it is done)
- **Affects:** ui `games/pose/`; asset server `environment/populations.js`, `scripts/open_items.js`; `docs/CLEANUPS.md`; all threads
- **Extends:** [ADR-0044](0044-made-from-one-another.md)
- **Sources:** user, 2027-01-01: "at some regular publishing events, such draft closures should require my acknowledgement, or automatic resolution, if so directed"; "open issues that are related to details being worked on should be brought to my attention while the
  changes are still easy to make"; "I'm often concentrating on the road map, so remember to track the potential clean-ups for either now or later so that all details are eventually covered"

## Decision

1. **What was judged and then changed is a draft again.** With a judgement is kept what the sign was made of: its own pose, the signs it varies, letters, movements and what lies beneath them, the expression. If any of it changes, the sign is open again and says what has changed.
2. **One is asked at the time of editing.** With the first change of a sign that has variants: "Share these changes with the variants?" Yes: they follow. No: they stay as they were, and follow in everything else. Until it is answered they follow.
3. **Nothing open is published unseen.** Before a milestone tag and before `npm run push:repos`: `npm run open:items` in the asset server. Every draft is judged, or the user acknowledges it in words, which are kept with the date. An acknowledgement goes for exactly the state it was given for.
4. **Automatic resolution only if the user says so** (`--resolve`): what was judged, and has only followed signs that are judged as they are now, counts as judged again. A changed letter or movement is never resolved this way.
5. **Clean-ups are tracked** in [docs/CLEANUPS.md](../CLEANUPS.md): now, before publishing, or later with the moment at which it is best done. An agent says at the end of a piece of work what it has added there, in a line or two, and brings up what has come due.

## Options considered

- **Holding back `push:repos` by itself:** certain, but it is shared by all threads, and lab releases would stop for a hand in the wrong place. The check is a step of the one who publishes; it can be built in later.
- **Variants stay as they are unless one says otherwise:** nothing changes unseen, but then every change has to be made many times, which ADR-0044 is there to avoid.

## Consequences

- Acknowledgements are in `populations/docent/poses/acknowledged.json` and are committed with the signs.
- Ideas that nobody has made are told, and hold nothing up.
