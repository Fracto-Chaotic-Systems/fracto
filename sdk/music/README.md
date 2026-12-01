# music

Shared MIDI parsing, validation, timelines, metadata, catalogs and transfer models. Import `@fracto/sdk/music/*.js`. Rendering remains in the UI and binary delivery in the asset service. `midi-parser-js` is an SDK dependency.

GrandB sample URLs default to `/instruments/grandb/samples` on the asset service,
with credentials included. Catalog registries resolve that root against the
catalog URL, preserving production prefixes such as `/api/asset`. UI consumers
without a loaded catalog supply the asset-service origin as `sample_root`.
Only the asset service imports missing samples from S3 into persistent storage.

## Channel mix on notes (2026-11-28)

`MidiTimeline.js` tracks each channel's volume (CC7, default 100), expression (CC11,
default 127; Reset All Controllers restores it) and pan (CC10, default 64). Every note
records them as it starts: `channel_gain` = (volume/100)² × (expression/127)² (GM's
40·log10 curve; the defaults give 1, so files without these controllers play as before) and
`channel_pan` from -1 to 1. The UI's `MidiVoice.js` multiplies the sample level by
`channel_gain` and offsets its pan by `channel_pan`; the mixer's route buses apply on top.
Changes during a held note take effect from the next note.

## Channel edits (2026-11-28)

`MidiChannelEdit.js` `rewrite_channel_events(input, visit, insert, channels)` walks a
file's channel events, lets `visit` rewrite their data bytes in place and inserts events at
time 0 at the start of the first track that plays a channel; everything else is copied
unchanged. `MidiProgramEdit.js` (instruments) and `MidiMixEdit.js` use it.
`set_channel_mix(input, { [channel]: { volume, pan } })` writes the player's mixer into a
file: volume (0–1) scales every CC7 event on the channel by √volume (CC7 is applied
squared), keeping the composer's own volume changes in proportion, or adds CC7 at time 0
from 100; pan (-1–1) moves every CC10 event by pan·63, or adds CC10 from 64.
