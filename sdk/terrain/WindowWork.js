import { stable_json } from "./Identity.js";
import { TERRAIN_MESH_PROFILE_V2, TERRAIN_MESH_PROFILE_V3 } from "./Profile.js";
import { window_codec } from "./WindowCodec.js";

export const WINDOW_WORK_VERSION = window_codec().work;
export const WINDOW_WORK_VERSION_V3 = window_codec(
  TERRAIN_MESH_PROFILE_V3,
).work;

export function window_source_json({ metadata, tiles }) {
  const sources = [];
  for (const [code, tile] of tiles) {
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

export async function read_work_window(source, metadata, digest) {
  if (
    source?.work_version !== window_codec(metadata.profile).work ||
    stable_json(source.profile) !==
      stable_json(metadata.profile ?? TERRAIN_MESH_PROFILE_V2) ||
    stable_json(source.metadata) !== stable_json(metadata) ||
    !source.tiles ||
    Array.isArray(source.tiles)
  )
    throw Error("Incompatible mesh work");
  const reader = window_codec(source.profile).reader({
    source_generation: metadata.source_generation,
    has: (code) => Object.hasOwn(source.tiles, code),
    read_tile: (code) => source.tiles[code],
    digest,
  });
  const window = await reader(metadata.short_code);
  if (
    window.tiles.size !== Object.keys(source.tiles).length ||
    stable_json(window.metadata) !== stable_json(metadata)
  )
    throw Error("Mesh work source mismatch");
  return window;
}
