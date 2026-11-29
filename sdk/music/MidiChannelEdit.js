import { validate_midi, MidiFileError } from "./MidiValidation.js";

/**
 * Rewrites channel events in a MIDI file's bytes without changing anything
 * else (events, timing, other chunks, trailing bytes are copied unchanged).
 *
 * `visit(event)` is called for every channel voice event with
 * `{ type, channel, data }`, where `type` is the status high nibble (0x80–0xe0)
 * and `data` the event's data bytes (a writable view into the copy): change
 * `data[i]` to rewrite the event in place.
 *
 * `insert(channel)` is then called for every channel the file uses, and for
 * any in `channels`; it returns data events (arrays of bytes with status, e.g.
 * `[0xb0 | channel, 7, 100]`) to insert at time 0 at the start of the first
 * track that plays that channel (the first track if none does), or nothing.
 * Returns the new bytes.
 */
export function rewrite_channel_events(
  input,
  visit,
  insert = () => null,
  channels = [],
) {
  const bytes =
    validate_midi(input) &&
    (input instanceof ArrayBuffer ? new Uint8Array(input) : input);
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
  const first_track_for = new Map();
  const seen = new Set();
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
        const length = vlq();
        at += length;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        const length = vlq();
        at += length;
        continue;
      }
      if (status < 0x80) throw new MidiFileError("Missing MIDI status byte.");
      running = status;
      const type = status & 0xf0,
        channel = status & 0x0f;
      const size = type === 0xc0 || type === 0xd0 ? 1 : 2;
      seen.add(channel);
      if (type === 0x90 && !first_track_for.has(channel))
        first_track_for.set(channel, chunk_index);
      visit({ type, channel, data: data.subarray(at, at + size) });
      at += size;
    }
  });
  const first_track = chunks.findIndex((chunk) => chunk.tag === "MTrk");
  for (const channel of [...new Set([...seen, ...channels])].sort(
    (a, b) => a - b,
  )) {
    const events = insert(channel) ?? [];
    if (!events.length) continue;
    const index = first_track_for.get(channel) ?? first_track;
    if (index < 0) throw new MidiFileError("MIDI file has no tracks.");
    const chunk = chunks[index];
    const prefix = events.flatMap((event) => [0x00, ...event]);
    const merged = new Uint8Array(prefix.length + chunk.data.length);
    merged.set(prefix);
    merged.set(chunk.data, prefix.length);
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
  return output;
}
