import { pack_mesh_attributes } from "./Pack.js";
import { decode_mesh_attributes, decompress_terrain_gzip } from "./Decode.js";
import { terrain_triangles, valid_sample, valid_vertex } from "./GeometryV2.js";

import { stable_json, valid_source_generation } from "./Identity.js";

const windowKeys = [
  "short_code",
  "source_generation",
  "source_sha256",
  "slots",
  "neighbor_mask",
  "bounds",
  "namespace",
  "window_sha256",
  "profile",
];
const headerKeys = [
  ...windowKeys,
  "minimum_height",
  "maximum_height",
  "magic",
  "vertex_count",
  "triangle_count",
  "byte_length",
  "attributes",
];
const exactKeys = (obj, keys) =>
  Object.keys(obj).length === keys.length &&
  keys.every((key) => Object.hasOwn(obj, key));
const MAX_HEADER = 65536;
export const MAX_COMPACT_BYTES = 16 + MAX_HEADER + 1124432;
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
// Bind these functions to the caller's requested format, never a disk-selected version.
export function compact_codec(profile, layout, hashes, build) {
  function check(ok) {
    if (!ok) throw Error("Invalid v" + profile.version + " terrain mesh");
  }

  function pack(window) {
    return packGeometry(build(window), window.metadata);
  }

  function packGeometry(mesh, metadata) {
    if (profile.version === 3) {
      check(exactKeys(metadata, windowKeys));
      for (const [key, length] of Object.entries(lengths))
        check(mesh[key]?.length === length);
      validate_placements(metadata);
      check(
        stable_json(metadata.profile) === stable_json(profile) &&
          mesh.source_sha256 === metadata.source_sha256 &&
          typeof metadata.namespace === "string" &&
          /^[a-f0-9]{32}$/.test(metadata.namespace) &&
          sha(metadata.window_sha256),
      );
    }
    return pack_mesh_attributes(
      mesh,
      { ...metadata, minimum_height: mesh.minimum_height },
      profile,
      types,
    );
  }

  function validate_placements(m) {
    const { slots, bounds } = layout(m.short_code);
    check(
      valid_source_generation(m.source_generation) &&
        sha(m.source_sha256) &&
        stable_json(bounds) === stable_json(m.bounds) &&
        Array.isArray(m.slots) &&
        m.slots.length === slots.length,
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
    check(mask === m.neighbor_mask);
  }
  async function validate_header(m, digest) {
    validate_placements(m);
    const expected = await hashes(m, digest);
    check(
      expected.namespace === m.namespace &&
        expected.window_sha256 === m.window_sha256,
    );
  }

  /** The metadata at the start of a mesh, for bytes whose checksum a trusted
   * peer vouches for. Accepts any beginning of the unpacked bytes; null when it
   * ends within the header. Checks identity and placements, not the geometry. */
  async function header(raw, digest) {
    if (raw.length < 16) return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const length = view.getUint32(8, true);
    check(new TextDecoder().decode(raw.subarray(0, 8)) === "FTMESH01");
    check(length >= 2 && length <= MAX_HEADER);
    if (raw.length < 16 + length) return null;
    const m = JSON.parse(new TextDecoder().decode(raw.subarray(16, 16 + length)));
    check(
      stable_json(m.profile) === stable_json(profile) && exactKeys(m, headerKeys),
    );
    await validate_header(m, digest);
    return { metadata: m, raw_bytes: 16 + Math.ceil(length / 8) * 8 + m.byte_length };
  }

  /** Structural checks and self-consistency only. Supply a trusted window to validate content. */
  async function decode(raw, digest) {
    if (profile.version === 3) {
      check(
        raw instanceof Uint8Array &&
          raw.length >= 16 &&
          raw.length <= MAX_COMPACT_BYTES,
      );
      check(
        new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(
          8,
          true,
        ) <= MAX_HEADER,
      );
    }
    const mesh = decode_mesh_attributes(raw, profile, types);
    const {
      metadata: m,
      heights,
      validity,
      patterns,
      iterations,
      tones,
    } = mesh;
    if (profile.version === 3) {
      check(exactKeys(m, headerKeys));
      const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const end = 16 + view.getUint32(8, true);
      const start = raw.length - m.byte_length;
      check(
        view.getUint32(12, true) === 0 &&
          raw.subarray(end, start).every((b) => b === 0),
      );
      for (const attr of Object.values(m.attributes)) {
        check(exactKeys(attr, ["offset", "bytes", "length"]));
        const tail = start + attr.offset + attr.bytes;
        check(
          raw.subarray(tail, Math.ceil(tail / 8) * 8).every((b) => b === 0),
        );
      }
    }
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
          words[2 * j] === 0 &&
            words[2 * j + 1] === 0x7ff80000 &&
            tones[j] === 0,
        );
      else check(Number.isFinite(iterations[j]));
      check(valid === valid_sample(patterns[j], iterations[j]));
    }
    check(m.minimum_height === min && m.maximum_height === max);
    return mesh;
  }

  async function decodeGzip(bytes, digest) {
    return decode(
      await decompress_terrain_gzip(
        bytes,
        profile.version === 3 ? MAX_COMPACT_BYTES : undefined,
      ),
      digest,
    );
  }

  async function validateSource(raw, window, digest) {
    const decoded = await decode(raw, digest);
    const expected = pack(window);
    if (
      raw.length !== expected.length ||
      !expected.every((value, i) => value === raw[i])
    )
      throw Error("Terrain window or content mismatch");
    return decoded;
  }

  return { pack, packGeometry, header, decode, decodeGzip, validateSource };
}
