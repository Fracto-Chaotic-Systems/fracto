import { window_codec } from "./WindowCodec.js";
import { capture_snapshot } from "./SourceSnapshot.js";
import { window_fields, same_window } from "./Dependencies.js";
import { inventory_profile, store_profile } from "./Profile.js";
import { decode_terrain_bytes } from "./Decode.js";
import { mesh_source_identity, stable_json } from "./Identity.js";
import fs from "node:fs/promises";
import path from "node:path";
import { pack_terrain_mesh } from "./Pack.js";
import { trace_activity } from "../utils/TelemetryContext.js";
import { createHash } from "node:crypto";
import { durable_replace } from "./DurableFile.js";
import { gzipSync, gunzipSync } from "node:zlib";
import { build_terrain_tile } from "./Mesh.js";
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
      profile: inventory_profile(source_identity),
    }),
  ).slice(0, 32);

export function encode_terrain_mesh(mesh, metadata) {
  const raw = pack_terrain_mesh(mesh, metadata);
  return { compressed: gzipSync(raw, { level: 6 }), raw_bytes: raw.length };
}

// Only the owner encoding is durable. Browser gzip is a transport wrapper.
export function encode_window_mesh(window, submitted, timing) {
  const started = timing && performance.now();
  const codec = window_codec(window.metadata.profile);
  const geometry = codec.build(window, timing);
  const built = timing && performance.now();
  const raw = codec.pack(geometry, window.metadata);
  if (
    submitted &&
    !gunzipSync(submitted, { maxOutputLength: raw.length }).equals(raw)
  )
    return false;
  const packing = timing && performance.now();
  const compressed = gzipSync(raw, {
    level: 6,
    windowBits: 15,
    memLevel: 8,
    strategy: 0,
  });
  if (timing) {
    timing.pack_ms = packing - built;
    timing.geometry_ms = built - started;
    timing.geometry_pack_ms = packing - started;
    timing.gzip_ms = performance.now() - packing;
  }
  // RFC 1952 OS=unknown. Node otherwise writes different headers on Windows and Linux.
  compressed[9] = 255;
  const { source_sha256, vertex_count, triangle_count } = geometry;
  return {
    compressed,
    raw_bytes: raw.length,
    source_sha256,
    vertex_count,
    triangle_count,
    ...window_fields(window.metadata),
  };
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
  window_index,
  window_context,
  commit_window,
  on_progress = () => {},
  before_write = async () => {},
  after_tile = async () => {},
}) {
  const profile = store_profile(source_identity);
  const windowed = profile.version >= 2;
  if (windowed && !window_index && !(window_context && commit_window))
    throw Error("Windowed cache requires a numerical index");
  if (!windowed && (window_index || window_context || commit_window))
    throw Error("Windowed cache requires the staged profile");
  let coverage =
    profile.version === 3 && !window_context
      ? capture_snapshot(source_identity.source_generation, window_index)
      : window_index;
  const codec = windowed && window_codec(profile);
  const readWindow =
    windowed &&
    codec.reader({
      source_generation: source_identity.source_generation,
      read_tile,
      has: (code) => coverage.has(code),
    });
  if (
    plan.kind !== "region" &&
    (!Number.isSafeInteger(plan.bailiwick_id) || plan.bailiwick_id <= 0)
  )
    throw new Error("Invalid bailiwick id");
  await initialize_mesh_storage({
    namespace_v3:
      profile.version === 3 ? terrain_namespace(source_identity) : undefined,
    root: cache_root,
    layout: mesh_layout,
  });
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
      const context =
        windowed && window_context ? await window_context(short_code) : null;
      if (context) coverage = new Set(context.codes);
      // Managed hits require the exact ready file. Standalone builds compare
      // the complete input identity before reusing an existing file.
      const window = windowed && !context ? await readWindow(short_code) : null;
      if (
        window &&
        profile.version === 3 &&
        !coverage.matches(short_code, window.metadata)
      )
        throw Error("Snapshot mismatch");
      try {
        if (
          tile.force_rebuild ||
          (profile.version === 3 && context && !context.validated)
        )
          throw new Error("Inventory rejected the existing mesh");
        compressed = await fs.readFile(filename);
        if (windowed) {
          const expected = context?.record ?? window?.metadata;
          if (
            !expected ||
            (context &&
              (expected.status !== "ready" ||
                expected.sha256 !== hash(compressed)))
          )
            throw Error("Cache record is not ready");
          const raw = gunzipSync(compressed, {
            maxOutputLength: 16 * 1024 * 1024,
          });
          // Standalone caches lack a trusted inventory checksum. A matching
          // header cannot prove the stored heights or tones are unchanged.
          decoded = context
            ? await codec.decode(raw)
            : await codec.validate(raw, window);
          if (!same_window(expected, decoded.metadata))
            throw Error("Cache window changed");
        } else decoded = decode_terrain_mesh(compressed, false);
        if (
          decoded.metadata.short_code !== short_code ||
          decoded.metadata.namespace !== namespace
        )
          throw new Error("Cache identity mismatch");
      } catch {
        decoded = null;
      }
      if (decoded) {
        if (windowed && commit_window)
          await commit_window(short_code, {
            reuse: true,
            sha256: hash(compressed),
            ...window_fields(decoded.metadata),
          });
        reused++;
      } else if (windowed) {
        const sources = window ?? (await readWindow(short_code));
        if (sources.metadata.namespace !== namespace)
          throw Error("Cache namespace changed");
        const encoded = trace_activity("mesh.build", () =>
          encode_window_mesh(sources),
        );
        compressed = encoded.compressed;
        decoded = { metadata: encoded, raw_bytes: encoded.raw_bytes };
        await assert_mesh_capacity(cache_root, compressed.length);
        if (commit_window)
          await commit_window(short_code, {
            compressed,
            expected: context?.record?.sha256,
            metadata: sources.metadata,
            ...window_fields(encoded, profile),
          });
        else {
          await before_write(short_code, sources.metadata);
          await atomic_write(filename, compressed);
        }
        validated_sha256 = hash(compressed);
        created++;
      } else {
        const source = await read_tile(short_code);
        if (!source) throw new Error("Source tile unavailable");
        const mesh = trace_activity("mesh.build", () =>
          build_terrain_tile(source),
        );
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
        await trace_activity(
          "mesh.publish",
          () => atomic_write(filename, compressed),
          { bytes: compressed.length },
        );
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
        ...(windowed ? window_fields(decoded.metadata, profile) : {}),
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
      ...(windowed &&
        completed.at(-1)?.short_code === short_code && {
          sha256: completed.at(-1).sha256,
        }),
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
  const profile = store_profile(source_identity);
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
    profile,
    ...(profile.version >= 2
      ? { boundary_policy: profile.boundary_policy }
      : {}),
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
