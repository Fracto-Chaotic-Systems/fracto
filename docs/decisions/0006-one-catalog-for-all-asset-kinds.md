# ADR-0006: One shared catalog for every asset kind

- **Status:** Accepted
- **Date:** 2026-11-28 (media and MIDI); extended 2026-12-06 and 2026-12-07
- **Decided by:** user
- **Affects:** SDK `FractoEnvironmentCatalog.js` category list; asset-server
  environment catalog; ui Games "assets" pages
- **Supersedes:** none
- **Sources:** LOG 2026-11-28 [materials-ui] "Media catalog: a fourth category…",
  "MIDI catalog: fifth category…", "All Music page removed"; LOG 2026-12-06 [ai-persona]
  "`character` catalog category"; LOG 2026-12-07 [ai-persona] expression catalog

## Context

Materials and components already had a catalog with folders, details tabs and
history. The TV's images and videos, music, characters and facial expressions each
needed somewhere to live.

## Decision

Every asset kind is a category of one shared catalog, sharing basic properties and
reusable code interfaces (the user's stated aim). Categories so far (SDK
`MODEL_CATEGORY_DIRECTORIES`): material, component, area and character (kind `model`),
media, midi, expression. Each gets a page
under the sidebar group "assets" and a tree root "<type> root".

- Media (2026-11-28): catalogue the TV's images and videos and expand to other media.
  The TV model itself stays code (procedural, interactive).
- MIDI (2026-11-28): the MIDI catalog manages all musical assets going forward and
  adopts the All Music player; files are imported as catalogued assets.

## Options considered

- **Keep the separate All Music page** — retired: first kept running alongside the MIDI
  page, then removed at the user's request on 2026-11-28.

## Consequences

- A new category is an SDK change; asset and data services must restart to load it, and
  every branch must list the same categories (an unlisted category fails validation).
- `model_category` is `VARCHAR(16)`, which limits category names.
- Follow-ups for MIDI and media are tracked in BACKLOG.
