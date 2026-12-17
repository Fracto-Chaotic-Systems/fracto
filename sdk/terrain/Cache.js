import { decode_terrain_bytes } from "./Decode.js";
import { mesh_source_identity, stable_json } from "./Identity.js";
import fs from "node:fs/promises";
import path from "node:path";
import { pack_terrain_mesh } from "./Pack.js";
import { trace_activity } from "../utils/TelemetryContext.js";
import { createHash } from "node:crypto";
import { durable_replace } from "./DurableFile.js";
import { gzipSync, gunzipSync } from "node:zlib";
import { build_terrain_tile, TERRAIN_MESH_PROFILE } from "./Mesh.js";
import {
  MESH_DIRECTORY,
  MESH_LAYOUT,
  mesh_relative_path,
  initialize_mesh_storage,
  assert_mesh_capacity,
} from "./Paths.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
export const terrain_namespace = (source_identity) =>
  hash(
    stable_json({
      source_identity: mesh_source_identity(source_identity),
      profile: TERRAIN_MESH_PROFILE,
    }),
  ).slice(0, 32);

export function encode_terrain_mesh(mesh, metadata) {
  const raw = pack_terrain_mesh(mesh, metadata);
  return { compressed: gzipSync(raw, { level: 6 }), raw_bytes: raw.length };
}

export function decode_terrain_mesh(compressed, include_attributes = true) {
  return decode_terrain_bytes(
    gunzipSync(compressed, { maxOutputLength: 16 * 1024 * 1024 }),
    include_attributes,
  );
}

async function atomic_write(filename, contents) {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  await durable_replace(filename, contents);
}

/** Serial, bounded-memory build. Missing coverage is explicit in the manifest. */
export async function cache_terrain_plan({
  plan,
  cache_root = MESH_DIRECTORY,
  mesh_layout = MESH_LAYOUT,
  source_identity,
  read_tile,
  on_progress = () => {},
  before_write = async () => {},
  after_tile = async () => {},
}) {
  if (
    plan.kind !== "region" &&
    (!Number.isSafeInteger(plan.bailiwick_id) || plan.bailiwick_id <= 0)
  )
    throw new Error("Invalid bailiwick id");
  await initialize_mesh_storage({ root: cache_root, layout: mesh_layout });
  const namespace = terrain_namespace(source_identity);
  const completed = [],
    failed_tiles = [];
  let created = 0,
    reused = 0;
  for (const tile of plan.tiles) {
    const { short_code } = tile;
    if (!/^[0-3]{2,34}$/.test(short_code) || short_code.length !== plan.level)
      throw new Error("Invalid tile short code");
    const relative = mesh_relative_path(short_code, mesh_layout);
    const filename = path.join(cache_root, relative);
    let validated_sha256 = null;
    try {
      let decoded, compressed;
      try {
        if (tile.force_rebuild)
          throw new Error("Inventory rejected the existing mesh");
        compressed = await fs.readFile(filename);
        decoded = decode_terrain_mesh(compressed, false);
        if (
          decoded.metadata.short_code !== short_code ||
          decoded.metadata.namespace !== namespace
        )
          throw new Error("Cache identity mismatch");
      } catch {
        decoded = null;
      }
      if (decoded) reused++;
      else {
        const source = await read_tile(short_code);
        if (!source) throw new Error("Source tile unavailable");
        const mesh = trace_activity("mesh.build", () => build_terrain_tile(source));
        const encoded = encode_terrain_mesh(mesh, {
          short_code,
          namespace,
          ...(source_identity?.source_generation
            ? mesh_source_identity(source_identity)
            : {}),
          bounds: tile.bounds,
          coordinate_system: "tile-local-xz-0-to-1",
          runtime_height_scale: "navigator_scope/25",
        });
        compressed = encoded.compressed;
        decoded = { metadata: mesh, raw_bytes: encoded.raw_bytes };
        await assert_mesh_capacity(cache_root);
        await before_write(short_code);
        await trace_activity("mesh.publish", () => atomic_write(filename, compressed), {bytes: compressed.length});
        validated_sha256 = hash(compressed);
        created++;
      }
      completed.push({
        ...tile,
        file: relative,
        bytes: compressed.length,
        raw_bytes: decoded.raw_bytes,
        vertex_count: decoded.metadata.vertex_count,
        triangle_count: decoded.metadata.triangle_count,
        source_sha256: decoded.metadata.source_sha256,
        sha256: validated_sha256 || hash(compressed),
      });
    } catch (error) {
      if (error.code === "MESH_CAPACITY") throw error;
      failed_tiles.push({ short_code, reason: "mesh_build_failed" });
      on_progress({ warning: error.message, short_code });
    }
    await after_tile(short_code, { validated_sha256 });
    on_progress({
      processed: completed.length + failed_tiles.length,
      total: plan.tiles.length,
      created,
      reused,
      failed: failed_tiles.length,
      short_code,
      mesh_ready: completed.at(-1)?.short_code === short_code,
    });
  }
  return write_terrain_manifest({
    plan,
    cache_root,
    mesh_layout,
    source_identity,
    completed,
    failed_tiles,
    created,
    reused,
  });
}

export async function write_terrain_manifest({
  plan,
  cache_root,
  mesh_layout,
  source_identity,
  completed,
  failed_tiles,
  created,
  reused,
}) {
  const namespace = terrain_namespace(source_identity);
  const status =
    completed.length === 0
      ? "failed"
      : failed_tiles.length || plan.missing_tiles.length
        ? "partial"
        : "completed";
  const manifest_name =
    plan.kind === "region"
      ? `region-level-${plan.level}${plan.batch_id ? "-" + hash(plan.batch_id).slice(0, 16) : ""}`
      : `free-bailiwick-${plan.bailiwick_id}`;
  const manifest_relative = `manifests/${namespace}/${manifest_name}-${hash(JSON.stringify(plan.region)).slice(0, 16)}.json`;
  const manifest = {
    ...plan,
    source_identity,
    namespace,
    mesh_layout,
    profile: TERRAIN_MESH_PROFILE,
    created_at: new Date().toISOString(),
    status,
    tiles: completed,
    failed_tiles,
    summary: {
      created,
      reused,
      failed: failed_tiles.length,
      missing: plan.missing_tiles.length,
      tile_count: completed.length,
      compressed_bytes: completed.reduce((sum, tile) => sum + tile.bytes, 0),
      raw_bytes: completed.reduce((sum, tile) => sum + tile.raw_bytes, 0),
    },
  };
  await atomic_write(
    path.join(cache_root, manifest_relative),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return {
    status,
    manifest: manifest_relative,
    namespace,
    level: plan.level,
    native_resolution: plan.native_resolution,
    ...manifest.summary,
  };
}
