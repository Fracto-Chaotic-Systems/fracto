import { stable_json, valid_source_generation } from "./Identity.js";
import {
  TERRAIN_MESH_PROFILE_V2,
  TERRAIN_MESH_PROFILE_V3,
  inventory_profile,
} from "./Profile.js";
import { terrain_samples } from "./Geometry.js";

const encoder = new TextEncoder();
const webDigest = (bytes) => globalThis.crypto.subtle.digest("SHA-256", bytes);
async function hash(string, digest) {
  const bytes = new Uint8Array(await digest(encoder.encode(string)));
  if (bytes.length !== 32) throw Error("Expected SHA-256");
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Arithmetic stays exact through level 34. The first digit selects the northern half.
function layout(code, radius) {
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
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      if (!dx && !dy) continue;
      const col = x + dx,
        mirror_y = y + dy >= width / 2,
        row = mirror_y ? width - 1 - (y + dy) : y + dy;
      if (col < 0 || col >= width || row < 0 || row >= width / 2) {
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

export function window_layout(code) {
  return layout(code, 1);
}

// Geometry still uses window_layout. The second ring is for color only.
export function tone_layout_v3(code) {
  return layout(code, 2);
}

async function hashes(
  profile,
  { short_code, source_sha256, slots, source_generation },
  digest = webDigest,
) {
  const namespace = await hash(
    stable_json({
      source_identity: { source_generation },
      profile,
    }),
    digest,
  );
  const window_sha256 = await hash(
    stable_json({ short_code, source_sha256, slots }),
    digest,
  );
  return { namespace: namespace.slice(0, 32), window_sha256 };
}

function require_profile(options, expected) {
  if (
    (Object.hasOwn(options, "profile") ||
      Object.hasOwn(options, "terrain_profile")) &&
    inventory_profile(options) !== expected
  )
    throw Error("Wrong terrain window profile");
}

export function window_hashes(identity, digest) {
  require_profile(identity, TERRAIN_MESH_PROFILE_V2);
  return hashes(TERRAIN_MESH_PROFILE_V2, identity, digest);
}

export function window_hashes_v3(identity, digest) {
  require_profile(identity, TERRAIN_MESH_PROFILE_V3);
  return hashes(TERRAIN_MESH_PROFILE_V3, identity, digest);
}

/** Bind a complete, immutable index snapshot to one generation and one bounded cache.
 * has(code) is synchronous and must distinguish absence from unknown coverage.
 * read_tile(code,generation) returns a numerical tile or rejects. */
function create_reader(
  layoutFor,
  identify,
  {
    source_generation,
    has,
    read_tile,
    digest = webDigest,
    concurrency = 3,
    capacity = 16,
    on_cache,
    cache_bytes = 64 * 1024 * 1024,
    expected_digest,
    shared = false,
    retain_json = false,
    verified_samples,
  },
) {
  if (
    !valid_source_generation(source_generation) ||
    typeof has !== "function" ||
    typeof read_tile !== "function" ||
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    !Number.isSafeInteger(cache_bytes) ||
    cache_bytes < 1
  )
    throw Error("Invalid terrain window reader");
  let used = 0;
  const weight = (v) =>
    v.patterns.byteLength +
    v.iterations.byteLength +
    2 * (v.json?.length ?? 0) +
    512;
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
      on_cache?.("source_reads", code);
      // Carry only the indexed code and a bounded diagnosis across the
      // worker boundary. Transport and capacity errors keep their retry policy.
      let tile, samples;
      const problem = (error, diagnostic) =>
        Object.assign(error, {
          sourceFailure: { source_code: code, diagnostic },
        });
      try {
        tile = await read_tile(code, source_generation);
      } catch (error) {
        if (error.code === "ENOENT" || error.kind === "missing")
          throw problem(error, "source_missing");
        if (
          ["invalid_json", "invalid_gzip"].includes(error.kind) ||
          error instanceof SyntaxError
        )
          throw problem(error, "source_malformed");
        throw error;
      }
      if (tile == null)
        throw problem(
          Error("Indexed terrain source unavailable: " + code),
          "source_missing",
        );
      try {
        samples = terrain_samples(tile, shared);
      } catch (error) {
        throw problem(error, "source_malformed");
      }
      // JSON.stringify canonicalizes -0 to 0. Match the exact samples a
      // browser can recover from the hashed source payload.
      for (let i = 0; i < samples.iterations.length; i++)
        if (Object.is(samples.iterations[i], -0)) samples.iterations[i] = 0;
      const json = JSON.stringify(tile);
      const sha = await hash(json, digest);
      if (expected_digest && (await expected_digest(code, sha)) !== sha)
        throw problem(Error("Snapshot mismatch"), "source_changed");
      if (known.has(code) && known.get(code) !== sha) {
        // Keep the conflict quarantined even if the next read switches back.
        known.set(code, null);
        throw Error("Contradictory terrain source: " + code);
      }
      if (!expected_digest) known.set(code, sha);
      const value = { ...samples, source_sha256: sha };
      // Do not duplicate the transport string in structured clones to compute workers.
      if (retain_json) Object.defineProperty(value, "json", { value: json });
      cache.set(code, value);
      used += weight(value);
      while (cache.size > capacity || used > cache_bytes) {
        const oldest = cache.keys().next().value;
        used -= weight(cache.get(oldest));
        cache.delete(oldest);
      }
      return value;
    } finally {
      if (waiting.length) waiting.shift()();
      else active--;
    }
  }
  function get(code) {
    if (verified_samples?.has(code)) return verified_samples.get(code);
    if (known.get(code) === null)
      throw Error("Quarantined terrain source: " + code);
    if (cache.has(code)) {
      on_cache?.("source_hits", code);
      const value = cache.get(code);
      cache.delete(code);
      cache.set(code, value);
      return value;
    }
    if (pending.has(code)) on_cache?.("source_shared", code);
    else
      pending.set(
        code,
        load(code).finally(() => pending.delete(code)),
      );
    return pending.get(code);
  }
  function outline(short_code) {
    const { slots, bounds } = layoutFor(short_code);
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
    return { slots, bounds, codes, neighbor_mask };
  }
  async function identity_of(short_code, { slots, bounds, neighbor_mask }, sha) {
    for (const slot of slots)
      if (slot) slot.source_sha256 = sha(slot.short_code);
    const identity = {
      short_code,
      source_generation,
      source_sha256: sha(short_code),
      slots,
      neighbor_mask,
      bounds,
    };
    if (identify) Object.assign(identity, await identify(identity, digest));
    return identity;
  }
  async function read_window(short_code) {
    const window = outline(short_code);
    const { codes } = window;
    const tiles = new Map(
      await Promise.all(
        [...codes].map(async (code) => [code, await get(code)]),
      ),
    );
    return {
      tiles,
      metadata: await identity_of(
        short_code,
        window,
        (code) => tiles.get(code).source_sha256,
      ),
    };
  }
  // The same identity from digests recorded earlier, without reading a tile.
  // Null unless every source of the window has one. Whoever computes from the
  // bytes must compare them with these digests, as read_work_window does.
  read_window.describe = async (short_code, recorded) => {
    const window = outline(short_code);
    const known = new Map();
    for (const code of window.codes) {
      const sha = recorded(code);
      if (!sha) return null;
      known.set(code, sha);
    }
    return identity_of(short_code, window, (code) => known.get(code));
  };
  // The indexed receiver needs local digests for previously unseen sources.
  // Share the normal bounded loader and in-flight work with full validation.
  read_window.sample = (code) => get(code);
  read_window.resolve = async (code) => {
    await get(code);
  };
  return read_window;
}

export function create_window_reader(options) {
  require_profile(options, TERRAIN_MESH_PROFILE_V2);
  return create_reader(window_layout, window_hashes, options);
}

// Numerical inputs only. Do not attach v2 namespace or window hashes.
export function create_tone_window_reader_v3(options) {
  require_profile(options, TERRAIN_MESH_PROFILE_V3);
  return create_reader(tone_layout_v3, null, {
    ...options,
    capacity: options.capacity ?? 64,
  });
}

export function create_window_reader_v3(options) {
  require_profile(options, TERRAIN_MESH_PROFILE_V3);
  const read = create_reader(tone_layout_v3, window_hashes_v3, {
    ...options,
    capacity: options.capacity ?? 64,
  });
  async function read_window_v3(code) {
    const window = await read(code);
    window.metadata.profile = TERRAIN_MESH_PROFILE_V3;
    return window;
  }
  read_window_v3.sample = read.sample;
  read_window_v3.resolve = read.resolve;
  read_window_v3.describe = async (...args) => {
    const metadata = await read.describe(...args);
    if (metadata) metadata.profile = TERRAIN_MESH_PROFILE_V3;
    return metadata;
  };
  return read_window_v3;
}
