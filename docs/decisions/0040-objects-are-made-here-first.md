# ADR-0040: Objects are made here before any is bought

- **Status:** Accepted
- **Date:** 2026-12-29
- **Decided by:** user
- **Contributors:** user (decision); Claude Opus 5.6 (`claude-opus-5-6`: reading of the licence, the torch)
- **Affects:** asset-server `models/`, all threads that need an object
- **Supersedes:** nothing; adds to ADR-0012 (licences) and ADR-0035 (attribution)
- **Sources:** user, 2026-12-29: "model our own torch, and remove the bought resource from the repo. For future objects, I'll ask if creating from scratch is an option rather than make other purchases"

## Context

The torch of the walls was a model bought from TurboSquid. Its licence forbids passing on the files (ours lay in a public repository) and allows WebGL games only from certain engines, or with approval given beforehand.

## Decision

- **When an object is needed, making it here is looked at first.** An agent asked about an object says whether that is possible, and what it would lack.
- **Bought models are not put into the repositories.** What comes from outside needs a licence that allows an open repository and an open file format in a WebGL game (CC0 and CC BY do), read before the import.
- The torch is Fracto's own: `scripts/generate_torch.py` (asset server) makes `fire-torch` and `hand-torch`. The bought files, and the published packages that held copies, are deleted.

## Consequences

- The id `fire-torch` stays, so that what refers to it still works; its revision is new and must be pinned again (`torch_wall`).
- The deleted files are still in the history of the public asset repository. Removing them there means rewriting its history, which is not decided.
