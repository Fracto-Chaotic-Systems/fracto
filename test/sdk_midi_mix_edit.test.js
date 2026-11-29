import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { events_from_midi } from "@fracto/sdk/music/MidiEvents.js";
import { set_channel_mix } from "@fracto/sdk/music/MidiMixEdit.js";

const file = (path) =>
  new Uint8Array(
    readFileSync(
      new URL(`../servers/fracto-asset-server/${path}`, import.meta.url),
    ),
  );
const fugue = () =>
  file("midi/arrangements/twelve-note-fugue/TwelveNoteFugue.arranged.mid");
const timing = (song) =>
  song.notes.map((n) => [
    n.track,
    n.channel,
    n.pitch,
    n.velocity,
    n.start_tick,
    n.end_tick,
  ]);
const close = (actual, expected, tolerance = 0.03) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} ≈ ${expected}`,
  );

test("a mixer volume scales the channel's volume events, keeping the composer's proportions", () => {
  const source = fugue();
  const before = events_from_midi(source);
  const { bytes, changed, inserted } = set_channel_mix(source, {
    1: { volume: 0.5 },
  });
  const after = events_from_midi(bytes);
  assert.deepEqual(timing(after), timing(before));
  assert.deepEqual(inserted, []);
  assert.ok(changed > 1);
  assert.equal(bytes.length, source.length, "rewritten in place");
  after.notes.forEach((note, index) => {
    const ratio = note.channel_gain / before.notes[index].channel_gain;
    if (note.channel === 1) close(ratio, 0.5);
    else assert.equal(ratio, 1);
  });
});

test("pan moves the channel's pan events; other channels are untouched", () => {
  const source = fugue();
  const before = events_from_midi(source);
  const after = events_from_midi(
    set_channel_mix(source, { 0: { pan: -0.5 }, 9: { pan: 1 } }).bytes,
  );
  for (const [index, note] of after.notes.entries()) {
    const was = before.notes[index].channel_pan;
    if (note.channel === 0) close(note.channel_pan, was - 0.5, 0.02);
    else if (note.channel === 9) assert.equal(note.channel_pan, 1);
    else assert.equal(note.channel_pan, was);
    assert.equal(note.channel_gain, before.notes[index].channel_gain);
  }
});

test("a channel without volume or pan events gets them at time 0", () => {
  const track = [0x00, 0x90, 60, 64, 0x60, 0x80, 60, 0, 0x00, 0xff, 0x2f, 0x00];
  const source = Uint8Array.of(
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96],
    ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length],
    ...track,
  );
  const result = set_channel_mix(source, { 0: { volume: 0.25, pan: 0.5 } });
  assert.deepEqual(result.inserted, [0]);
  const [note] = events_from_midi(result.bytes).notes;
  close(note.channel_gain, 0.25, 0.01);
  close(note.channel_pan, 0.5, 0.02);
  assert.deepEqual(
    [note.start_tick, note.end_tick, note.velocity],
    [0, 96, 64],
  );
});

test("invalid mixes are refused", () => {
  const source = fugue();
  for (const mix of [
    { 16: { volume: 1 } },
    { 0: {} },
    { 0: { volume: 1.5 } },
    { 0: { pan: -2 } },
    { 0: { volume: Number.NaN } },
    { 0: { mute: true } },
    { 0: null },
  ])
    assert.throws(() => set_channel_mix(source, mix), /Invalid channel mix/);
});
