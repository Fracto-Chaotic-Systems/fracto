import test from "node:test";
import assert from "node:assert/strict";
import {
  piano_sample,
  PIANO_SAMPLE_ROOT,
} from "@fracto/sdk/music/MidiPianoSamples.js";
import { registry_from_catalog } from "@fracto/sdk/music/MidiInstrumentCatalog.js";

test("GrandB defaults to the local asset route and retains a production API prefix", () => {
  const note = { channel: 0, program: 0, pitch: 60, velocity: 80 };
  assert.equal(PIANO_SAMPLE_ROOT, "/instruments/grandb/samples");
  const sample = piano_sample(note);
  assert.equal(
    sample.url,
    "/instruments/grandb/samples/mf/GrandB_mf_060_mono.mp3",
  );
  assert.equal(sample.credentials, "include");
  const registry = registry_from_catalog(
    {
      schema_version: 1,
      revision: "a".repeat(64),
      library_version: 1,
      instruments: [],
    },
    "https://fracto.example/api/asset/instruments",
  );
  assert.equal(
    registry.resolve(note, "original").url,
    "https://fracto.example/api/asset/instruments/grandb/samples/mf/GrandB_mf_060_mono.mp3",
  );
});
