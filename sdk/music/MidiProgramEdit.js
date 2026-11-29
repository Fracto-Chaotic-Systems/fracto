import { MidiFileError } from "./MidiValidation.js";
import { rewrite_channel_events } from "./MidiChannelEdit.js";

// Sets the instrument (GM program, 0–127) of MIDI channels in a file's bytes.
// Existing program changes on those channels are rewritten in place; a channel
// with none gets one inserted at time 0 at the start of the first track that
// plays it. Everything else (events, timing, other chunks, trailing bytes) is
// copied unchanged. Percussion (channel 10, index 9) has no programs to set.
export function set_channel_programs(input, programs) {
  const targets = new Map();
  for (const [key, program] of Object.entries(programs ?? {})) {
    const channel = Number(key);
    if (
      !Number.isInteger(channel) ||
      channel < 0 ||
      channel > 15 ||
      channel === 9 ||
      !Number.isInteger(program) ||
      program < 0 ||
      program > 127
    )
      throw new MidiFileError("Invalid channel program.");
    targets.set(channel, program);
  }
  const programmed = new Set();
  let changed = 0;
  const inserted = [];
  const bytes = rewrite_channel_events(
    input,
    ({ type, channel, data }) => {
      if (type !== 0xc0) return;
      programmed.add(channel);
      if (targets.has(channel) && data[0] !== targets.get(channel)) {
        data[0] = targets.get(channel);
        changed++;
      }
    },
    (channel) => {
      if (!targets.has(channel) || programmed.has(channel)) return null;
      inserted.push(channel);
      return [[0xc0 | channel, targets.get(channel)]];
    },
    [...targets.keys()],
  );
  return { bytes, changed, inserted };
}
