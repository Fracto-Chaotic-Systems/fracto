import { MidiFileError } from "./MidiValidation.js";
import { rewrite_channel_events } from "./MidiChannelEdit.js";

const VOLUME = 7,
  PAN = 10;
const clamp = (value) => Math.max(0, Math.min(127, Math.round(value)));

/**
 * Writes a mixer setting into MIDI channels: `mix` maps a channel index (0–15,
 * percussion included) to `{ volume, pan }`, where `volume` is the mixer's
 * amplitude (0–1) and `pan` its position (-1 left to 1 right); either may be
 * left out.
 *
 * Volume scales every channel volume (CC7) event on the channel by √volume
 * (players apply CC7 squared), so the composer's own volume changes keep their
 * proportions; a channel without one gets CC7 at time 0 from the GM default
 * (100). Pan moves every pan (CC10) event by `pan`·63, or adds CC10 at time 0
 * from the centre (64). Everything else is copied unchanged.
 */
export function set_channel_mix(input, mix) {
  const targets = new Map();
  for (const [key, setting] of Object.entries(mix ?? {})) {
    const channel = Number(key);
    const { volume, pan } = setting ?? {};
    if (
      !Number.isInteger(channel) ||
      channel < 0 ||
      channel > 15 ||
      !setting ||
      typeof setting !== "object" ||
      Object.keys(setting).some((name) => !["volume", "pan"].includes(name)) ||
      (volume === undefined && pan === undefined) ||
      (volume !== undefined &&
        (!Number.isFinite(volume) || volume < 0 || volume > 1)) ||
      (pan !== undefined && (!Number.isFinite(pan) || pan < -1 || pan > 1))
    )
      throw new MidiFileError("Invalid channel mix.");
    targets.set(channel, { volume, pan });
  }
  const found = { [VOLUME]: new Set(), [PAN]: new Set() };
  let changed = 0;
  const inserted = [];
  const bytes = rewrite_channel_events(
    input,
    ({ type, channel, data }) => {
      const target = targets.get(channel);
      if (type !== 0xb0 || !target || ![VOLUME, PAN].includes(data[0])) return;
      found[data[0]].add(channel);
      const value =
        data[0] === VOLUME
          ? target.volume === undefined
            ? data[1]
            : clamp(data[1] * Math.sqrt(target.volume))
          : target.pan === undefined
            ? data[1]
            : clamp(data[1] + target.pan * 63);
      if (value !== data[1]) {
        data[1] = value;
        changed++;
      }
    },
    (channel) => {
      const target = targets.get(channel);
      if (!target) return null;
      const events = [];
      if (target.volume !== undefined && !found[VOLUME].has(channel))
        events.push([
          0xb0 | channel,
          VOLUME,
          clamp(100 * Math.sqrt(target.volume)),
        ]);
      if (target.pan !== undefined && !found[PAN].has(channel))
        events.push([0xb0 | channel, PAN, clamp(64 + target.pan * 63)]);
      if (events.length) inserted.push(channel);
      return events;
    },
    [...targets.keys()],
  );
  return { bytes, changed, inserted };
}
