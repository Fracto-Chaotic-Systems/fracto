import { createHash } from "node:crypto";
import { stable_json, valid_source_generation } from "./Identity.js";
import { tone_layout_v3 } from "./Window.js";

const snapshots = new WeakSet();
// One immutable generation of numerical JSON digests. Never expose a mutable map.
export function source_snapshot(generation, entries) {
  if (!valid_source_generation(generation) || !entries?.[Symbol.iterator])
    throw Error("Missing v3 source snapshot");
  const sources = new Map();
  for (const [code, sha] of entries) {
    if (
      typeof code !== "string" ||
      !/^[01][0-3]{1,33}$/.test(code) ||
      typeof sha !== "string" ||
      !/^[a-f0-9]{64}$/.test(sha) ||
      sources.has(code)
    )
      throw Error("Invalid v3 source digest");
    sources.set(code, sha);
  }
  return snapshotOf(generation, sources);
}

// Operator coverage comes from the numerical index. The first validated
// read fixes each digest durably, subsequent reads must match it.
export function indexed_snapshot(base, coverage) {
  if (!snapshots.has(base)) throw Error("Expected a v3 numerical digest snapshot");
  return snapshotOf(base.source_generation, {
    *keys() { yield* base.codes(); yield* coverage.codes(); },
    has: code => base.has(code) || coverage.has(code),
    get: code => base.digest(code) ?? coverage.digest(code),
    indexed: code => coverage.indexed(code),
    observe: (code, sha) => base.digest(code) ?? coverage.observe(code, sha),
    ...(coverage.bulk && { bulk: (code, sha) => base.digest(code) ?? coverage.bulk(code, sha) }),
  });
}

function snapshotOf(generation, sources) {
  const snapshot = Object.freeze({
    ...(sources.bulk && { bulk: sources.bulk }),
    ...(sources.observe && { observe: sources.observe, indexed: sources.indexed }),
    source_generation: generation,
    codes: () => sources.keys(),
    has: (code) => sources.has(code),
    digest: (code) => sources.get(code),
    *[Symbol.iterator]() {
      yield* sources.keys();
    },
    changes(previous) {
      const changed = new Set();
      for (const code of previous.codes())
        if (previous.digest(code) !== sources.get(code)) changed.add(code);
      for (const code of sources.keys())
        if (!previous.has(code)) changed.add(code);
      return changed;
    },
    // Digests in `offered` stand in for sources that have none yet.
    matches(short_code, record, offered) {
      const digest = (code) => sources.get(code) ?? offered?.get(code);
      if (!record || !sources.has(short_code) || !digest(short_code)) return false;
      let mask = 0;
      let complete = true;
      const slots = tone_layout_v3(short_code).slots.map((slot, i) => {
        if (!slot || !sources.has(slot.short_code)) return null;
        mask |= 1 << i;
        const source_sha256 = digest(slot.short_code);
        if (!source_sha256) complete = false;
        return { ...slot, source_sha256 };
      });
      const identity = {
        short_code,
        source_sha256: digest(short_code),
        slots,
      };
      return (
        complete && mask === record.neighbor_mask &&
        createHash("sha256").update(stable_json(identity)).digest("hex") ===
          record.window_sha256
      );
    },
  });
  snapshots.add(snapshot);
  return snapshot;
}
export function capture_snapshot(generation, index) {
  if (index instanceof Map) return source_snapshot(generation, index);
  if (index?.source_generation !== generation || !snapshots.has(index))
    throw Error("Expected a v3 numerical digest snapshot");
  return index;
}
