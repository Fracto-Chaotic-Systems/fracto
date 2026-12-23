import { TERRAIN_MESH_PROFILE_V3, resolve_terrain_profile } from "./Profile.js";
// Staged numerical color calculation only. No mesh format or active profile.
import FractoColors, { GREY_BASE, GREY_RANGE } from "../FractoColors.js";
import { tone_layout_v3 } from "./Window.js";

const MISSING = -2147483648;
const category = (p) => (p === 0 ? 0 : p < 0 ? 1 : 2);

function histogram({ patterns, iterations }) {
  if (
    !(patterns instanceof Int32Array) ||
    patterns.length !== 65536 ||
    !(iterations instanceof Float64Array) ||
    iterations.length !== 65536
  )
    throw Error("Invalid tone sample arrays");
  const bins = [new Map(), new Map(), new Map()];
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    // Surface validity is deliberately irrelevant here, including pattern -1.
    if (p === MISSING) continue;
    const n = Math.abs(iterations[i]);
    if (!Number.isFinite(n)) throw Error("Non-finite tone iteration");
    const bin = bins[category(p)];
    bin.set(n, (bin.get(n) ?? 0) + 1);
  }
  return bins;
}

// Starting positions in the row-major 5x5 grid are 0, 1, 5 and 6.
// Repeated reflected placements contribute once per occurrence.
function corner(grid, start) {
  const bins = [{}, {}, {}],
    counts = [0, 0, 0];
  for (let dy = 0; dy < 4; dy++)
    for (let dx = 0; dx < 4; dx++) {
      const tile = grid[start + dy * 5 + dx];
      if (!tile) continue;
      for (let c = 0; c < 3; c++) {
        for (const [iteration, count] of tile[c]) {
          const key = "_" + iteration;
          bins[c][key] = (bins[c][key] ?? 0) + count;
          counts[c] += count;
        }
      }
    }
  return bins.map((bin, c) =>
    FractoColors.get_greys_map(
      { length: counts[c] },
      bin,
      c === 0 ? GREY_BASE : 15,
      c === 0 ? GREY_RANGE : 40,
    ),
  );
}

/** Interpolate mapped tones at integer sample coordinates, rounding only once. */
export function blend_tone_v3(x, y, nw, ne, sw, se) {
  const north = (255 - x) * nw + x * ne;
  const south = (255 - x) * sw + x * se;
  return Math.round(((255 - y) * north + y * south) / (255 * 255));
}

// Approximate JS map/object storage conservatively. Skip an oversized entry
// instead of retaining it or evicting all the smaller hot entries.
function bounded(limit) {
  const values = new Map();
  let bytes = 0;
  return {
    get bytes() {
      return bytes;
    },
    get(key, make, weight) {
      const cached = values.get(key);
      if (cached) {
        values.delete(key);
        values.set(key, cached);
        return cached.value;
      }
      const value = make(),
        size = 512 + 2 * key.length + weight(value);
      if (size <= limit) {
        while (bytes + size > limit) {
          const oldest = values.keys().next().value;
          bytes -= values.get(oldest).size;
          values.delete(oldest);
        }
        values.set(key, { value, size });
        bytes += size;
      }
      return value;
    },
  };
}

// Digest keys survive worker structured cloning. Corner identities retain
// placement order, including absent and reflected contributors.
export function create_tone_builder_v3({ cacheBytes = 32 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(cacheBytes) || cacheBytes < 0)
    throw Error("Invalid tone cache limit");
  const hist = bounded(cacheBytes / 2),
    palettes = bounded(cacheBytes / 2);
  function build({ metadata, tiles }, timing) {
    const { short_code, slots } = metadata;
    const profile = resolve_terrain_profile(
      metadata.profile ?? TERRAIN_MESH_PROFILE_V3,
    );
    if (profile !== TERRAIN_MESH_PROFILE_V3) throw Error("Expected v3 tones");
    const started = timing && performance.now();
    let computed = 0,
      misses = 0;
    const unique = new Map();
    const layout = tone_layout_v3(short_code);
    if (slots.length !== layout.slots.length)
      throw Error("Invalid tone window size");
    function resolve(code, sha) {
      const tile = tiles.get(code);
      if (!tile || tile.source_sha256 !== sha)
        throw Error("Missing or inconsistent tone source: " + code);
      if (!unique.has(sha))
        unique.set(
          sha,
          hist.get(
            sha,
            () => {
              computed++;
              return histogram(tile);
            },
            (bins) => bins.reduce((n, m) => n + m.size * 112, 0),
          ),
        );
      return unique.get(sha);
    }
    const grid = layout.slots.map((expected, i) => {
      const slot = slots[i];
      if (slot === null) {
        if (expected && tiles.has(expected.short_code))
          throw Error("Conflicting tone coverage");
        return null;
      }
      if (
        !expected ||
        slot?.short_code !== expected.short_code ||
        slot.mirror_y !== expected.mirror_y
      )
        throw Error("Invalid tone placement");
      return resolve(slot.short_code, slot.source_sha256);
    });
    grid.splice(12, 0, resolve(short_code, metadata.source_sha256));
    const mapped = timing && performance.now();
    const ids = slots.map(
      (s) => s && [s.short_code, s.mirror_y, s.source_sha256],
    );
    ids.splice(12, 0, [short_code, false, metadata.source_sha256]);
    const { left, top } = layout.bounds,
      width = 2 ** short_code.length;
    const x = ((left + 2) * width) / 4,
      y = ((2 - top) * width) / 4;
    const [nw, ne, sw, se] = [0, 1, 5, 6].map((start) => {
      const parts = [];
      for (let j = 0; j < 4; j++)
        parts.push(...ids.slice(start + j * 5, start + j * 5 + 4));
      const key = JSON.stringify([
        profile,
        metadata.source_generation,
        short_code.length,
        x + (start % 5),
        y + Math.floor(start / 5),
        parts,
      ]);
      return palettes.get(
        key,
        () => {
          misses++;
          return corner(grid, start);
        },
        (maps) => maps.reduce((n, m) => n + Object.keys(m).length * 160, 0),
      );
    });
    if (timing)
      Object.assign(timing, {
        histogram_ms: mapped - started,
        palette_ms: performance.now() - mapped,
        histogram_hits: unique.size - computed,
        histogram_misses: computed,
        corner_hits: 4 - misses,
        corner_misses: misses,
      });
    const { patterns, iterations } = tiles.get(short_code);
    const tones = new Uint8Array(patterns.length);
    for (let i = 0; i < patterns.length; i++) {
      if (patterns[i] === MISSING) continue;
      const c = category(patterns[i]),
        key = "_" + Math.abs(iterations[i]);
      const tone = blend_tone_v3(
        i % 256,
        i >> 8,
        nw[c][key],
        ne[c][key],
        sw[c][key],
        se[c][key],
      );
      if (!Number.isFinite(tone)) throw Error("Missing tone lookup");
      tones[i] = tone;
    }
    return tones;
  }
  build.cacheBytes = () => hist.bytes + palettes.bytes;
  return build;
}
