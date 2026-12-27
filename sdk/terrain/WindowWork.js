import { stable_json } from "./Identity.js";
import { TERRAIN_MESH_PROFILE_V2, TERRAIN_MESH_PROFILE_V3 } from "./Profile.js";
import { window_codec } from "./WindowCodec.js";

export const WINDOW_WORK_VERSION = window_codec().work;
export const WINDOW_WORK_VERSION_V3 = window_codec(
  TERRAIN_MESH_PROFILE_V3,
).work;

export function window_source_json({ metadata, tiles }, omit) {
  const sources = [];
  for (const [code, tile] of tiles) {
    if (omit?.has(code)) continue;
    if (!tile.json) throw Error("Mesh source JSON unavailable");
    sources.push(JSON.stringify(code) + ":" + tile.json);
  }
  // Reuse the exact JSON hashed by the source reader. Aliases occur only in slots.
  const header = JSON.stringify({
    work_version: window_codec(metadata.profile).work,
    profile: metadata.profile ?? TERRAIN_MESH_PROFILE_V2,
    metadata,
  });
  return header.slice(0, -1) + ',"tiles":{' + sources.join(",") + "}}";
}

// Advertise only content from the same source generation and profile.
// A missing/mismatched entry always costs a full input, never a stale blend.
export function cached_sources(metadata, cache) {
  const matches = new Map();
  if (metadata.profile?.version === 3 && cache?.size) {
    for (const slot of [metadata, ...metadata.slots]) {
      if (!slot) continue;
      const entry = cache.get(slot.short_code);
      if (
        entry &&
        entry.namespace === metadata.namespace &&
        entry.source_generation === metadata.source_generation &&
        entry.source_sha256 === slot.source_sha256
      )
        matches.set(slot.short_code, entry);
    }
  }
  return matches;
}

export async function read_work_window(source, metadata, digest, cache) {
  if (
    source?.work_version !== window_codec(metadata.profile).work ||
    stable_json(source.profile) !==
      stable_json(metadata.profile ?? TERRAIN_MESH_PROFILE_V2) ||
    stable_json(source.metadata) !== stable_json(metadata) ||
    !source.tiles ||
    Array.isArray(source.tiles)
  )
    throw Error("Incompatible mesh work");
  const reused = cached_sources(metadata, cache);
  for (const code of Object.keys(source.tiles)) reused.delete(code);
  const reader = window_codec(source.profile).reader({
    verified_samples: reused,
    source_generation: metadata.source_generation,
    has: (code) => reused.has(code) || Object.hasOwn(source.tiles, code),
    read_tile: (code) => source.tiles[code],
    digest,
  });
  const window = await reader(metadata.short_code);
  if (
    window.tiles.size !== reused.size + Object.keys(source.tiles).length ||
    stable_json(window.metadata) !== stable_json(metadata)
  )
    throw Error("Mesh work source mismatch");
  // Admit samples only after authenticating the complete reconstructed window.
  if (cache && metadata.profile?.version === 3) {
    for (const [code, samples] of window.tiles) {
      cache.delete(code);
      cache.set(code, {
        ...samples,
        namespace: metadata.namespace,
        source_generation: metadata.source_generation,
      });
    }
    while (cache.size > 64) cache.delete(cache.keys().next().value);
  }
  return window;
}
