import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { events_from_midi } from "@fracto/sdk/music/MidiEvents.js";
import { catalog_category_kind } from "@fracto/sdk/FractoEnvironmentCatalog.js";
import {
  midi_facts,
  midi_facts_or_null,
  midi_text,
  midi_text_or_null,
  midi_warnings,
  midi_warnings_or_null,
  validate_midi_facts,
  validate_midi_text,
} from "@fracto/sdk/FractoMidiCatalog.js";

const song = events_from_midi(
  new Uint8Array(
    readFileSync(
      new URL(
        "../servers/fracto-asset-server/midi/theRobotSong.mid",
        import.meta.url,
      ),
    ),
  ),
);

test("MIDI is a catalog category of its own kind", () => {
  assert.equal(catalog_category_kind("midi"), "midi");
});

test("facts are measured from the parsed song", () => {
  const facts = midi_facts(song);
  assert.deepEqual(
    {
      format: facts.format,
      ppq: facts.ppq,
      tracks: facts.tracks,
      notes: facts.notes,
      time_signature: facts.time_signature,
      channels: facts.channels,
      programs: facts.programs,
      percussion: facts.percussion,
      track_names: facts.track_names,
    },
    {
      format: 1,
      ppq: 1024,
      tracks: 2,
      notes: 477,
      time_signature: "4/4",
      channels: [0],
      programs: [0],
      percussion: false,
      track_names: ["Piano"],
    },
  );
  assert.ok(Math.abs(facts.duration_s - 287.328) < 0.001);
  assert.ok(facts.tempo_bpm > 100 && facts.tempo_bpm < 130);
  assert.equal(
    midi_facts_or_null({ model_category: "midi", midi: facts }),
    facts,
  );
  assert.equal(midi_facts_or_null({ model_category: "media" }), null);
  for (const bad of [
    { ...facts, format: 3 },
    { ...facts, channels: [16] },
    { ...facts, extra: 1 },
    { ...facts, title: "a\nb" },
  ])
    assert.throws(() => validate_midi_facts(bad), /invalid_midi_metadata/);
});

test("text found in the file is kept by kind, copyright first, without repeats", () => {
  const point = (track, seconds) => ({ track, seconds });
  const text = midi_text({
    text_events: [
      { ...point(1, 2), meta_type: 1, text: "Arranged\u0000by Ann" },
      { ...point(0, 0), meta_type: 2, text: "(c) 1998 Example" },
      { ...point(0, 5), meta_type: 6, text: "Verse" },
      { ...point(0, 9), meta_type: 6, text: "Verse" },
    ],
    track_names: [
      { ...point(1, 0), name: "Piano" },
      { ...point(2, 0), name: "  " },
    ],
    instrument_names: [{ ...point(1, 0), name: "Steinway" }],
  });
  assert.deepEqual(
    text.map((entry) => [entry.kind, entry.text]),
    [
      ["copyright", "(c) 1998 Example"],
      ["text", "Arranged by Ann"],
      ["marker", "Verse"],
      ["track_name", "Piano"],
      ["instrument_name", "Steinway"],
    ],
  );
  assert.deepEqual(midi_text_or_null({ model_category: "midi" }), []);
  assert.equal(midi_text_or_null({ model_category: "media" }), null);
  assert.throws(() =>
    validate_midi_text([{ kind: "lyric", track: 0, seconds: 0, text: "x" }]),
  );
});

test("parser findings about the file are kept as codes and counts", () => {
  assert.deepEqual(
    midi_warnings({
      warnings: [{ code: "trailing_bytes_ignored", count: 12 }],
    }),
    [{ code: "trailing_bytes_ignored", count: 12 }],
  );
  assert.deepEqual(midi_warnings(song), []);
  assert.deepEqual(midi_warnings_or_null({ model_category: "midi" }), []);
  assert.throws(() =>
    midi_warnings({ warnings: [{ code: "Bad Code", count: 1 }] }),
  );
});
