import { stable_json, valid_source_generation } from "./Identity.js";
import { TERRAIN_MESH_PROFILE_V2 } from "./Profile.js";
import { terrain_samples } from "./Geometry.js";

const encoder = new TextEncoder();
const webDigest = (bytes) => globalThis.crypto.subtle.digest("SHA-256", bytes);
async function hash(string, digest) {
  const bytes = new Uint8Array(await digest(encoder.encode(string)));
  if (bytes.length !== 32) throw Error("Expected SHA-256");
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Arithmetic stays exact through level 34. The first digit selects the northern half.
export function window_layout(code) {
  if (typeof code !== "string" || !/^[01][0-3]{1,33}$/.test(code))
    throw Error("Invalid northern mesh code");
  let x = 0,
    y = 0;
  for (const digit of code) {
    x = 2 * x + (digit % 2);
    y = 2 * y + Math.floor(digit / 2);
  }
  const width = 2 ** code.length;
  const slots = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const col = x + dx,
        mirror_y = y + dy === width / 2,
        row = mirror_y ? y : y + dy;
      if (col < 0 || col >= width || row < 0) {
        slots.push(null);
        continue;
      }
      let short_code = "";
      for (let place = width / 2; place >= 1; place /= 2)
        short_code +=
          (Math.floor(col / place) % 2) + 2 * (Math.floor(row / place) % 2);
      slots.push({ short_code, mirror_y });
    }
  const size = 4 / width,
    left = -2 + x * size,
    top = 2 - y * size;
  return {
    slots,
    axis: y === width / 2 - 1,
    bounds: { left, right: left + size, top, bottom: top - size },
  };
}

export async function window_hashes(
  { short_code, source_sha256, slots, source_generation },
  digest = webDigest,
) {
  const namespace = await hash(
    stable_json({
      source_identity: { source_generation },
      profile: TERRAIN_MESH_PROFILE_V2,
    }),
    digest,
  );
  const window_sha256 = await hash(
    stable_json({ short_code, source_sha256, slots }),
    digest,
  );
  return { namespace: namespace.slice(0, 32), window_sha256 };
}

/** Bind a complete, immutable index snapshot to one generation and one bounded cache.
 * has(code) is synchronous and must distinguish absence from unknown coverage.
 * read_tile(code,generation) returns a numerical tile or rejects. */
export function create_window_reader({
  source_generation,
  has,
  read_tile,
  digest = webDigest,
  concurrency = 3,
  capacity = 16,
  retain_json = false,
}) {
  if (
    !valid_source_generation(source_generation) ||
    typeof has !== "function" ||
    typeof read_tile !== "function" ||
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    !Number.isSafeInteger(capacity) ||
    capacity < 1
  )
    throw Error("Invalid terrain window reader");
  const cache = new Map(),
    pending = new Map(),
    known = new Map(),
    waiting = [];
  let active = 0;
  async function load(code) {
    if (active >= concurrency)
      await new Promise((resolve) => waiting.push(resolve));
    else active++;
    try {
      const tile = await read_tile(code, source_generation);
      if (!tile) throw Error("Indexed terrain source unavailable: " + code);
      const samples = terrain_samples(tile);
      // JSON.stringify canonicalizes -0 to 0. Match the exact samples a
      // browser can recover from the hashed source payload.
      for (let i = 0; i < samples.iterations.length; i++)
        if (Object.is(samples.iterations[i], -0)) samples.iterations[i] = 0;
      const json = JSON.stringify(tile);
      const sha = await hash(json, digest);
      if (known.has(code) && known.get(code) !== sha) {
        // Keep the conflict quarantined even if the next read switches back.
        known.set(code, null);
        throw Error("Contradictory terrain source: " + code);
      }
      known.set(code, sha);
      const value = { ...samples, source_sha256: sha };
      // Do not duplicate the transport string in structured clones to compute workers.
      if (retain_json) Object.defineProperty(value, "json", { value: json });
      cache.set(code, value);
      if (cache.size > capacity) cache.delete(cache.keys().next().value);
      return value;
    } finally {
      if (waiting.length) waiting.shift()();
      else active--;
    }
  }
  function get(code) {
    if (known.get(code) === null)
      throw Error("Quarantined terrain source: " + code);
    if (cache.has(code)) {
      const value = cache.get(code);
      cache.delete(code);
      cache.set(code, value);
      return value;
    }
    if (!pending.has(code))
      pending.set(
        code,
        load(code).finally(() => pending.delete(code)),
      );
    return pending.get(code);
  }
  return async function read_window(short_code) {
    const { slots, bounds } = window_layout(short_code);
    if (has(short_code) !== true)
      throw Error("Centre missing from numerical index");
    const codes = new Set([short_code]);
    let neighbor_mask = 0;
    slots.forEach((slot, i) => {
      if (!slot) return;
      const present = has(slot.short_code);
      if (typeof present !== "boolean")
        throw Error("Unknown numerical coverage");
      if (!present) slots[i] = null;
      else {
        codes.add(slot.short_code);
        neighbor_mask |= 1 << i;
      }
    });
    const tiles = new Map(
      await Promise.all(
        [...codes].map(async (code) => [code, await get(code)]),
      ),
    );
    for (const slot of slots)
      if (slot) slot.source_sha256 = tiles.get(slot.short_code).source_sha256;
    const identity = {
      short_code,
      source_generation,
      source_sha256: tiles.get(short_code).source_sha256,
      slots,
      neighbor_mask,
      bounds,
    };
    return {
      tiles,
      metadata: { ...identity, ...(await window_hashes(identity, digest)) },
    };
  };
}
