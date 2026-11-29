// Facts about a MIDI catalog record, measured from its file by the SDK's MIDI
// parser (music/MidiEvents.js). Shared by the asset service (import) and the UI.
const fail = () => {
  throw Object.assign(new Error("invalid_midi_metadata"), { status: 400 });
};
const KEYS = [
  "schema_version",
  "format",
  "ppq",
  "tracks",
  "notes",
  "duration_s",
  "tempo_bpm",
  "time_signature",
  "channels",
  "programs",
  "percussion",
  "track_names",
  "title",
];
const PERCUSSION_CHANNEL = 9;
const round = (value, places) =>
  Math.round(value * 10 ** places) / 10 ** places;
const label = (value, max) =>
  typeof value === "string" &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);

/** Facts for a parsed song (the result of `events_from_midi`). */
export function midi_facts(song) {
  const first_tempo =
    song.tempos.find((tempo) => tempo.tick === 0) ?? song.tempos[0];
  const signature = song.time_signatures[0];
  const melodic = song.notes.filter(
    (note) => note.channel !== PERCUSSION_CHANNEL,
  );
  const names = song.track_names
    .map((event) => event.name.trim())
    .filter(Boolean)
    .map((name) => name.slice(0, 120));
  const text = song.text_events.map((event) => event.text.trim()).find(Boolean);
  return validate_midi_facts({
    schema_version: 1,
    format: song.format,
    ppq: song.ppq,
    tracks: song.tracks.length,
    notes: song.notes.length,
    duration_s: round(song.duration_seconds, 3),
    tempo_bpm: first_tempo
      ? round(60_000_000 / first_tempo.microseconds_per_quarter, 2)
      : null,
    time_signature: signature
      ? `${signature.numerator}/${signature.denominator}`
      : null,
    channels: [...new Set(song.notes.map((note) => note.channel))].sort(
      (a, b) => a - b,
    ),
    programs: [...new Set(melodic.map((note) => note.program))].sort(
      (a, b) => a - b,
    ),
    percussion: song.notes.some((note) => note.channel === PERCUSSION_CHANNEL),
    track_names: [...new Set(names)].slice(0, 64),
    title: text
      ? text.slice(0, 200).replace(/[\u0000-\u001f\u007f]/g, " ")
      : null,
  });
}

export function validate_midi_facts(value) {
  const integers = (list, min, max, limit) =>
    Array.isArray(list) &&
    list.length <= limit &&
    list.every((item) => Number.isInteger(item) && item >= min && item <= max);
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== KEYS.length ||
    KEYS.some((key) => !Object.hasOwn(value, key)) ||
    value.schema_version !== 1 ||
    ![0, 1, 2].includes(value.format) ||
    !Number.isInteger(value.ppq) ||
    value.ppq < 1 ||
    !Number.isInteger(value.tracks) ||
    value.tracks < 1 ||
    value.tracks > 256 ||
    !Number.isInteger(value.notes) ||
    value.notes < 0 ||
    typeof value.duration_s !== "number" ||
    !(value.duration_s >= 0) ||
    !(
      value.tempo_bpm === null ||
      (typeof value.tempo_bpm === "number" && value.tempo_bpm > 0)
    ) ||
    !(
      value.time_signature === null ||
      /^\d{1,2}\/\d{1,3}$/.test(value.time_signature)
    ) ||
    !integers(value.channels, 0, 15, 16) ||
    !integers(value.programs, 0, 127, 128) ||
    typeof value.percussion !== "boolean" ||
    !Array.isArray(value.track_names) ||
    value.track_names.length > 64 ||
    !value.track_names.every((name) => label(name, 120)) ||
    !(value.title === null || label(value.title, 200))
  )
    fail();
  return value;
}

// The midi section of a record, or null for other catalog categories.
export const midi_facts_or_null = (record) =>
  record?.model_category === "midi" ? validate_midi_facts(record.midi) : null;

// Text found in a MIDI file, kept with its record: copyright notices, text,
// markers and cue points, and track and instrument names. Attribution can
// sometimes be derived from it. Repeats of the same kind and text are dropped.
export const MIDI_TEXT_KINDS = Object.freeze([
  "copyright",
  "text",
  "marker",
  "cue",
  "track_name",
  "instrument_name",
]);
const META_KINDS = { 1: "text", 2: "copyright", 6: "marker", 7: "cue" };
const TEXT_LIMIT = 500;
const clean = (value) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, 1000);

/** Text entries for a parsed song: `[{ kind, track, seconds, text }]`, at most 500. */
export function midi_text(song) {
  const entries = [
    ...song.text_events.map((event) => ({
      kind: META_KINDS[event.meta_type] ?? "text",
      event,
      text: event.text,
    })),
    ...song.track_names.map((event) => ({
      kind: "track_name",
      event,
      text: event.name,
    })),
    ...song.instrument_names.map((event) => ({
      kind: "instrument_name",
      event,
      text: event.name,
    })),
  ];
  const seen = new Set(),
    result = [];
  for (const { kind, event, text } of entries) {
    const value = clean(text);
    const key = `${kind}\u0000${value}`;
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push({
      kind,
      track: Number.isInteger(event.track) ? event.track : null,
      seconds: Number.isFinite(event.seconds) ? round(event.seconds, 3) : null,
      text: value,
    });
    if (result.length >= TEXT_LIMIT) break;
  }
  const order = (kind) => MIDI_TEXT_KINDS.indexOf(kind);
  return validate_midi_text(
    result.sort(
      (a, b) =>
        order(a.kind) - order(b.kind) ||
        (a.seconds ?? 0) - (b.seconds ?? 0) ||
        (a.track ?? 0) - (b.track ?? 0),
    ),
  );
}

export function validate_midi_text(value) {
  if (
    !Array.isArray(value) ||
    value.length > TEXT_LIMIT ||
    !value.every(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        Object.keys(entry).length === 4 &&
        MIDI_TEXT_KINDS.includes(entry.kind) &&
        (entry.track === null ||
          (Number.isInteger(entry.track) &&
            entry.track >= 0 &&
            entry.track < 256)) &&
        (entry.seconds === null ||
          (typeof entry.seconds === "number" && entry.seconds >= 0)) &&
        typeof entry.text === "string" &&
        entry.text.length > 0 &&
        entry.text.length <= 1000 &&
        !/[\u0000-\u001f\u007f]/.test(entry.text),
    )
  )
    fail();
  return value;
}

// The text kept with a MIDI record ([] when none was recorded), or null otherwise.
export const midi_text_or_null = (record) =>
  record?.model_category === "midi"
    ? validate_midi_text(record.midi_text ?? [])
    : null;

// Parser findings about the file itself (for example trailing bytes or
// unmatched note releases), as `[{ code, count }]`. Playback adds its own
// findings, which depend on the assigned instruments and are not stored.
export function midi_warnings(song) {
  return validate_midi_warnings(
    song.warnings.map(({ code, count }) => ({ code, count })),
  );
}
export function validate_midi_warnings(value) {
  if (
    !Array.isArray(value) ||
    value.length > 32 ||
    !value.every(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        Object.keys(entry).length === 2 &&
        typeof entry.code === "string" &&
        /^[a-z][a-z0-9_]{0,63}$/.test(entry.code) &&
        Number.isInteger(entry.count) &&
        entry.count >= 1,
    )
  )
    fail();
  return value;
}
export const midi_warnings_or_null = (record) =>
  record?.model_category === "midi"
    ? validate_midi_warnings(record.midi_warnings ?? [])
    : null;
