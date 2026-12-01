# music

Shared MIDI parsing, validation, timelines, metadata, catalogs and transfer models. Import `@fracto/sdk/music/*.js`. Rendering remains in the UI and binary delivery in the asset service. `midi-parser-js` is an SDK dependency.

GrandB sample URLs default to `/instruments/grandb/samples` on the asset service,
with credentials included. Catalog registries resolve that root against the
catalog URL, preserving production prefixes such as `/api/asset`. UI consumers
without a loaded catalog supply the asset-service origin as `sample_root`.
Only the asset service imports missing samples from S3 into persistent storage.
