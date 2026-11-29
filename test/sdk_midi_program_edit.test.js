import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { events_from_midi } from "@fracto/sdk/music/MidiEvents.js";
import { set_channel_programs } from "@fracto/sdk/music/MidiProgramEdit.js";

const file = (name) =>
  new Uint8Array(
    readFileSync(
      new URL(`../servers/fracto-asset-server/midi/${name}`, import.meta.url),
    ),
  );
const timing = (song) =>
  song.notes.map((n) => [
    n.track,
    n.channel,
    n.pitch,
    n.start_tick,
    n.end_tick,
  ]);

test("existing program changes are rewritten in place; timing is unchanged", () => {
  const source = file("theRobotSong.mid");
  const before = events_from_midi(source);
  const result = set_channel_programs(source, { 0: 6 });
  assert.equal(result.changed, 1);
  assert.deepEqual(result.inserted, []);
  assert.equal(result.bytes.length, source.length);
  const after = events_from_midi(result.bytes);
  assert.deepEqual(timing(after), timing(before));
  assert.deepEqual([...new Set(after.notes.map((n) => n.program))], [6]);
  assert.deepEqual(
    events_from_midi(source).notes[0].program,
    0,
    "input untouched",
  );
});

test("a channel without a program change gets one at time 0", () => {
  // Format 0, one track: note on/off on channel 1 (index 0), no program change.
  const track = [0x00, 0x90, 60, 64, 0x60, 0x80, 60, 0, 0x00, 0xff, 0x2f, 0x00];
  const source = Uint8Array.of(
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96],
    ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length],
    ...track,
  );
  const result = set_channel_programs(source, { 0: 6 });
  assert.deepEqual(result.inserted, [0]);
  const song = events_from_midi(result.bytes);
  assert.equal(song.notes[0].program, 6);
  assert.equal(song.notes[0].start_tick, 0);
  assert.equal(song.notes[0].end_tick, 96);
});

test("multi-channel files keep their trailing bytes and other channels", () => {
  const source = file("scherzo-and-trio-production.mid");
  const before = events_from_midi(source);
  const channels = [...new Set(before.notes.map((n) => n.channel))].filter(
    (c) => c !== 9,
  );
  const result = set_channel_programs(source, { [channels[0]]: 19 });
  const after = events_from_midi(result.bytes);
  assert.deepEqual(timing(after), timing(before));
  for (const note of after.notes)
    if (note.channel === channels[0]) assert.equal(note.program, 19);
  assert.throws(
    () => set_channel_programs(source, { 9: 1 }),
    /Invalid channel program/,
  );
  assert.throws(
    () => set_channel_programs(source, { 0: 128 }),
    /Invalid channel program/,
  );
});
