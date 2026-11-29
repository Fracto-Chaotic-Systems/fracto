import { validate_midi, MidiFileError } from "./MidiValidation.js";

// Sets the instrument (GM program, 0–127) of MIDI channels in a file's bytes.
// Existing program changes on those channels are rewritten in place; a channel
// with none gets one inserted at time 0 at the start of the first track that
// plays it. Everything else (events, timing, other chunks, trailing bytes) is
// copied unchanged. Percussion (channel 10, index 9) has no programs to set.
export function set_channel_programs(input, programs) {
  const bytes =
    validate_midi(input) &&
    (input instanceof ArrayBuffer ? new Uint8Array(input) : input);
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
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header_length = 8 + view.getUint32(4);
  const chunks = [];
  let cursor = header_length;
  while (cursor + 8 <= bytes.length) {
    const tag = String.fromCharCode(...bytes.subarray(cursor, cursor + 4));
    const length = view.getUint32(cursor + 4);
    if (cursor + 8 + length > bytes.length) break;
    chunks.push({ tag, data: bytes.slice(cursor + 8, cursor + 8 + length) });
    cursor += 8 + length;
  }
  const trailing = bytes.subarray(cursor);
  const programmed = new Set(),
    first_track_for = new Map();
  let changed = 0;
  chunks.forEach((chunk, chunk_index) => {
    if (chunk.tag !== "MTrk") return;
    const data = chunk.data;
    let at = 0,
      running = 0;
    const vlq = () => {
      let value = 0;
      for (let i = 0; i < 4; i++) {
        const next = data[at++];
        value = value * 128 + (next & 127);
        if (next < 128) return value;
      }
      throw new MidiFileError("Invalid variable-length value.");
    };
    while (at < data.length) {
      vlq();
      let status = data[at];
      if (status >= 0x80) at++;
      else status = running;
      if (status === 0xff) {
        at++;
        {
          const length = vlq();
          at += length;
        }
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        {
          const length = vlq();
          at += length;
        }
        continue;
      }
      if (status < 0x80) throw new MidiFileError("Missing MIDI status byte.");
      running = status;
      const type = status & 0xf0,
        channel = status & 0x0f;
      if (type === 0xc0) {
        programmed.add(channel);
        if (targets.has(channel) && data[at] !== targets.get(channel)) {
          data[at] = targets.get(channel);
          changed++;
        }
      }
      if (type === 0x90 && !first_track_for.has(channel))
        first_track_for.set(channel, chunk_index);
      at += type === 0xc0 || type === 0xd0 ? 1 : 2;
    }
  });
  const inserted = [...targets.keys()]
    .filter((channel) => !programmed.has(channel))
    .sort((a, b) => a - b);
  const first_track = chunks.findIndex((chunk) => chunk.tag === "MTrk");
  for (const channel of inserted) {
    const index = first_track_for.get(channel) ?? first_track;
    if (index < 0) throw new MidiFileError("MIDI file has no tracks.");
    const chunk = chunks[index];
    const event = Uint8Array.of(0x00, 0xc0 | channel, targets.get(channel));
    const merged = new Uint8Array(event.length + chunk.data.length);
    merged.set(event);
    merged.set(chunk.data, event.length);
    chunk.data = merged;
  }
  const total =
    header_length +
    chunks.reduce((sum, chunk) => sum + 8 + chunk.data.length, 0) +
    trailing.length;
  const output = new Uint8Array(total);
  const out = new DataView(output.buffer);
  output.set(bytes.subarray(0, header_length));
  let write = header_length;
  for (const chunk of chunks) {
    for (let i = 0; i < 4; i++) output[write + i] = chunk.tag.charCodeAt(i);
    out.setUint32(write + 4, chunk.data.length);
    output.set(chunk.data, write + 8);
    write += 8 + chunk.data.length;
  }
  output.set(trailing, write);
  return { bytes: output, changed, inserted };
}
