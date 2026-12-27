import { inventory_profile } from "./Profile.js";
import { gunzipSync } from "node:zlib";
import { window_codec } from "./WindowCodec.js";
import { MAX_COMPACT_BYTES } from "./CompactMesh.js";
import { same_window, current_window } from "./Dependencies.js";
import { createHash } from "node:crypto";
import {
  decode_terrain_mesh,
  encode_terrain_mesh,
  terrain_namespace,
} from "./Cache.js";
import { build_terrain_tile } from "./Mesh.js";
import { valid_source_generation, stable_json } from "./Identity.js";
import FractoUtil from "../FractoUtil.js";

const fail = (code) => Object.assign(new Error(code), { code, status: 409 });
/** Structural and portable identity checks; no numerical tile read or rebuild. */
export function validate_mesh_envelope(bytes, code, identity) {
  if (inventory_profile(identity).version !== 1)
    throw fail("mesh_profile_mismatch");
  let metadata;
  try {
    metadata = decode_terrain_mesh(bytes, false).metadata;
  } catch (error) {
    throw fail(
      error.code === "MESH_STALE"
        ? "mesh_profile_mismatch"
        : "invalid_mesh_file",
    );
  }
  if (
    metadata.short_code !== code ||
    metadata.namespace !== terrain_namespace(identity) ||
    metadata.source_generation !== identity.source_generation
  )
    throw fail("mesh_source_mismatch");
  if (
    !/^[a-f0-9]{64}$/.test(metadata.source_sha256 || "") ||
    !Number.isFinite(metadata.maximum_height) ||
    (metadata.bounds !== undefined &&
      stable_json(metadata.bounds) !==
        stable_json(FractoUtil.bounds_from_short_code(code))) ||
    (metadata.coordinate_system !== undefined &&
      metadata.coordinate_system !== "tile-local-xz-0-to-1") ||
    (metadata.runtime_height_scale !== undefined &&
      metadata.runtime_height_scale !== "navigator_scope/25")
  )
    throw fail("invalid_mesh_file");
}
export const numerical_source_sha256 = (source) =>
  createHash("sha256").update(JSON.stringify(source)).digest("hex");

/** Validate the complete geometry, not only a self-declared source checksum.
 * Legacy local files can be retagged only after proving they represent today's
 * numerical tile and build profile. Callers own durable backup/publication.
 */
export function validate_mesh_source(
  bytes,
  code,
  source,
  identity,
  { allow_legacy = false } = {},
) {
  if (inventory_profile(identity).version !== 1)
    throw fail("mesh_profile_mismatch");
  const generation = identity?.source_generation;
  if (typeof code !== "string" || !/^[0-3]{2,34}$/.test(code))
    throw fail("invalid_mesh_file");
  if (!valid_source_generation(generation)) throw fail("mesh_source_mismatch");
  let decoded;
  try {
    decoded = decode_terrain_mesh(bytes);
  } catch (error) {
    throw fail(
      error.code === "MESH_STALE"
        ? "mesh_profile_mismatch"
        : "invalid_mesh_file",
    );
  }
  const metadata = decoded.metadata;
  if (
    metadata.short_code !== code ||
    !/^[a-f0-9]{32}$/.test(metadata.namespace || "")
  )
    throw fail("invalid_mesh_file");
  if (
    (metadata.bounds !== undefined &&
      stable_json(metadata.bounds) !==
        stable_json(FractoUtil.bounds_from_short_code(code))) ||
    (metadata.coordinate_system !== undefined &&
      metadata.coordinate_system !== "tile-local-xz-0-to-1") ||
    (metadata.runtime_height_scale !== undefined &&
      metadata.runtime_height_scale !== "navigator_scope/25")
  )
    throw fail("invalid_mesh_file");
  const namespace = terrain_namespace(identity);
  if (
    metadata.source_generation !== undefined &&
    metadata.source_generation !== generation
  )
    throw fail("mesh_source_mismatch");
  const legacy =
    metadata.namespace !== namespace ||
    metadata.source_generation === undefined;
  if (legacy && !allow_legacy) throw fail("mesh_source_mismatch");
  if (!source) throw fail("mesh_source_unavailable");
  if (metadata.source_sha256 !== numerical_source_sha256(source))
    throw fail("mesh_tile_source_mismatch");
  const expected = build_terrain_tile(source);
  for (const name of [
    "positions",
    "uvs",
    "indices",
    "patterns",
    "iterations",
  ]) {
    const actual = decoded[name],
      wanted = expected[name];
    if (
      actual.length !== wanted.length ||
      !Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength).equals(
        Buffer.from(wanted.buffer, wanted.byteOffset, wanted.byteLength),
      )
    )
      throw fail("mesh_content_mismatch");
  }
  if (metadata.maximum_height !== expected.maximum_height)
    throw fail("mesh_content_mismatch");
  return {
    recovered: legacy,
    // Preserve current bytes/checksums; only validated legacy files are rewritten.
    bytes: legacy
      ? encode_terrain_mesh(expected, {
          ...metadata,
          namespace,
          source_generation: generation,
        }).compressed
      : bytes,
  };
}

// Only online v3 receives opt in. An independent audit always reads fresh samples.
const receivingReaders = new WeakMap();
// The caller verifies the transport SHA-256 and authenticates peer receipts.
// Even trusted transfers must agree with the actual header and active coverage.
export async function validate_window_mesh(
  bytes,
  code,
  store,
  {
    record,
    trusted = false,
    read_tile,
    reuse_sources = false,
    peerValidated = false,
  } = {},
) {
  const index = store.window_index;
  const codec = window_codec(store.inventory.profile);
  let raw, metadata;
  try {
    raw = gunzipSync(bytes, {
      maxOutputLength: codec.work === 3 ? MAX_COMPACT_BYTES : 16 * 1024 * 1024,
    });
    ({ metadata } = await codec.decode(raw));
  } catch {
    throw fail("invalid_mesh_file");
  }
  if (
    metadata.short_code !== code ||
    metadata.namespace !== store.inventory.namespace ||
    metadata.source_generation !== store.source_identity.source_generation ||
    (record && !same_window(record, metadata))
  )
    throw fail("mesh_source_mismatch");
  // A replica can first encounter sources in this window. The final
  // assert_window still checks the full local identity before publication.
  const learning = !trusted && index.indexed?.(code) && index.has(code);
  if (!learning && !current_window(index, code, metadata))
    throw fail("mesh_window_mismatch");
  const replica = peerValidated && codec.work === 3 && reuse_sources;
  if (!trusted && !(replica && current_window(index, code, metadata))) {
    let window;
    try {
      const reuse =
        reuse_sources && codec.work === 3 && typeof index.digest === "function";
      let cached = reuse && receivingReaders.get(store);
      if (
        !cached ||
        cached.index !== index ||
        cached.read_tile !== read_tile ||
        cached.namespace !== metadata.namespace
      ) {
        const reader = codec.reader({
          ...(reuse && { capacity: 128, cache_bytes: 128 * 1024 * 1024 }),
          source_generation: metadata.source_generation,
          has: (c) => index.has(c),
          read_tile,
          expected_digest:
            index.observe ?? (reuse ? (c) => index.digest(c) : undefined),
        });
        cached = { reader, index, read_tile, namespace: metadata.namespace };
        if (reuse) receivingReaders.set(store, cached);
      }
      if (replica) {
        // Never learn a numerical digest from the mesh. The independent
        // snapshot comparison below also checks coverage and slot order.
        const codes = new Set([
          code,
          ...metadata.slots.filter(Boolean).map((s) => s.short_code),
        ]);
        await Promise.all(
          [...codes]
            .filter((c) => index.has(c) && !index.digest(c))
            .map((c) => cached.reader.resolve(c)),
        );
      } else window = await cached.reader(code);
    } catch {
      throw fail("mesh_source_unavailable");
    }
    try {
      if (!replica) await codec.validate(raw, window);
    } catch {
      throw fail("mesh_content_mismatch");
    }
  }
  store.assert_window(code, metadata);
  return { bytes, metadata, recovered: false };
}
