// Explicit staging API. This module has no production reader or writer registration.
import { TERRAIN_MESH_PROFILE_V2 as profile } from "./Profile.js";
import { pack_mesh_attributes } from "./Pack.js";
import { decode_mesh_attributes, decompress_terrain_gzip } from "./Decode.js";
import {
  build_terrain_geometry_v2,
  terrain_triangles,
  valid_sample,
  valid_vertex,
} from "./GeometryV2.js";
import { window_layout, window_hashes } from "./Window.js";
import { stable_json, valid_source_generation } from "./Identity.js";

const types = {
  heights: Float32Array,
  validity: Uint8Array,
  patterns: Int32Array,
  iterations: Float64Array,
  tones: Uint8Array,
};
const lengths = {
  heights: 66049,
  validity: 8257,
  patterns: 65536,
  iterations: 65536,
  tones: 65536,
};
const sha = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
function check(ok) {
  if (!ok) throw Error("Invalid v2 terrain mesh");
}

export function pack_terrain_mesh_v2(window) {
  return pack_geometry_v2(build_terrain_geometry_v2(window), window.metadata);
}

export function pack_geometry_v2(mesh, metadata) {
  return pack_mesh_attributes(
    mesh,
    { ...metadata, minimum_height: mesh.minimum_height },
    profile,
    types,
  );
}

async function validate_header(m, digest) {
  const { slots, bounds } = window_layout(m.short_code);
  check(
    valid_source_generation(m.source_generation) &&
      sha(m.source_sha256) &&
      stable_json(bounds) === stable_json(m.bounds) &&
      Array.isArray(m.slots) &&
      m.slots.length === 8,
  );
  const sources = new Map([[m.short_code, m.source_sha256]]);
  let mask = 0;
  for (const [i, slot] of m.slots.entries()) {
    if (slot === null) continue;
    const expected = slots[i];
    check(
      expected &&
        Object.keys(slot).sort().join() ===
          "mirror_y,short_code,source_sha256" &&
        slot.short_code === expected.short_code &&
        slot.mirror_y === expected.mirror_y &&
        sha(slot.source_sha256),
    );
    if (sources.has(slot.short_code))
      check(sources.get(slot.short_code) === slot.source_sha256);
    sources.set(slot.short_code, slot.source_sha256);
    mask |= 1 << i;
  }
  for (const [i, slot] of slots.entries())
    if (slot && sources.has(slot.short_code)) check(m.slots[i]);
  const hashes = await window_hashes(m, digest);
  check(
    mask === m.neighbor_mask &&
      hashes.namespace === m.namespace &&
      hashes.window_sha256 === m.window_sha256,
  );
}

/** Structural checks and self-consistency only. Supply a trusted window to validate content. */
export async function decode_terrain_bytes_v2(raw, digest) {
  const mesh = decode_mesh_attributes(raw, profile, types);
  const { metadata: m, heights, validity, patterns, iterations, tones } = mesh;
  check(Object.keys(m.attributes).length === 5 && m.vertex_count === 66049);
  for (const [key, length] of Object.entries(lengths))
    check(mesh[key].length === length);
  check(
    !(validity[8256] & 254) &&
      m.triangle_count > 0 &&
      terrain_triangles(validity) === m.triangle_count,
  );
  await validate_header(m, digest);
  let min = 1,
    max = 0;
  const words = new Uint32Array(iterations.buffer);
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i],
      valid = valid_vertex(validity, i);
    if (valid) {
      check(h >= 0 && h <= 1);
      min = Math.min(min, h);
      max = Math.max(max, h);
    } else check(Object.is(h, 0));
    const x = i % 257,
      y = Math.floor(i / 257);
    if (x === 256 || y === 256) continue;
    const j = y * 256 + x;
    if (patterns[j] === -2147483648)
      check(
        words[2 * j] === 0 && words[2 * j + 1] === 0x7ff80000 && tones[j] === 0,
      );
    else check(Number.isFinite(iterations[j]));
    check(valid === valid_sample(patterns[j], iterations[j]));
  }
  check(m.minimum_height === min && m.maximum_height === max);
  return mesh;
}

export async function decode_terrain_gzip_v2(bytes, digest) {
  return decode_terrain_bytes_v2(await decompress_terrain_gzip(bytes), digest);
}

export async function validate_mesh_source_v2(raw, window, digest) {
  const decoded = await decode_terrain_bytes_v2(raw, digest);
  const expected = pack_terrain_mesh_v2(window);
  if (
    raw.length !== expected.length ||
    !expected.every((value, i) => value === raw[i])
  )
    throw Error("Terrain window or content mismatch");
  return decoded;
}
