# ADR-0043: What docents sign is a vocabulary of meanings, near to ASL, that everybody can read

- **Status:** Accepted
- **Date:** 2027-01-01
- **Decided by:** user
- **Contributors:** user (idea and rules); Claude Opus 5.6 (`claude-opus-5-6`: how an entry is kept, the editor)
- **Affects:** ui `games/pose/`, page "expressions"; asset server `environment/populations.js`, `populations/docent/poses/signs.json`; `game/ideas/I-0029`
- **Extends:** [ADR-0041](0041-poses-are-made-in-the-app.md)
- **Sources:** user, 2027-01-01: "a set of gestural communication motions, not literal word-for-word translations to English"; "the torch rooms aren't places to eat"; "None of their sign language is intended to be secretive to the outside world"

## Context

With all letters drafted, docents can spell but not talk. Signs of a human language carry the habits of its people, and some of them make no sense among docents.

## Decision

- **Entries are meanings**, not English words. The English is only what the meaning is called in our lists.
- **ASL is where one begins.** An entry is ASL as it is, a variant, borrowed from another signing culture, or the docents' own, and says which and from where.
- **Always readable.** Every entry says how somebody who has not learned it can read it. Nothing is secret.
- **Hair and ears belong to signs.** A sign can name a movement of the species: alone, as "hey, what's up?" is `confront`, or with hands laid over it. It is named, never copied.
- **Signs define, movements are what they are made of** (user: "some of the motions should be defined by the signs and not the other way around"). A movement that is a sign, whole, is chosen, listed and named in scripts by its sign: `confront` is "hey, what's up?", `attend` is "to attend". Its file stays, as the material of the sign.
- **Signs say what, manners say how** (user: "the motions serve as adjectives or adverbs"). `delight`, `shy` and `flirt` stay motions and qualify any sign when it is signed (`manners` in `movements/index.json`; `{ "sign": "hello-afar", "manner": "flirt" }` in a script). A manner is never stored in a sign.
- **Layers of meaning:** an entry also says what else it can mean, and when.
- **Two weights:** everyday signs are brief; signs for what matters to docents may be intricate.
- **Drafts until judged:** an idea, a draft, judged by the user, checked by a signer. Only what is ASL as it is can be shown to players as ASL, and only once it is checked (ADR-0041).

## Options considered

- **ASL as it is:** no variants to explain, but "serve" would speak of plates.
- **A language of the docents' own:** nobody could read it, and it would be a large work of its own.

## Consequences

- A sign is kept by spots of the body (heart, chin, brow, belly, the other palm), so that it fits docents of every size.
- Hands use the shapes of the tab "hands"; a shape that is improved there is improved in every sign.
- Signing whole sentences, and the game using signs, are not decided here.
