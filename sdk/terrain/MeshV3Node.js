// Node-only canonical owner encoding for isolated v3 fixtures and validation.
import { gzipSync, gunzipSync } from "node:zlib";
import { MAX_COMPACT_BYTES } from "./CompactMesh.js";
import { pack_terrain_mesh_v3, decode_terrain_bytes_v3 } from "./MeshV3.js";

export function encode_terrain_mesh_v3(window) {
  const raw = pack_terrain_mesh_v3(window);
  const compressed = gzipSync(raw, {
    level: 6,
    windowBits: 15,
    memLevel: 8,
    strategy: 0,
  });
  compressed[9] = 255;
  return { compressed, raw_bytes: raw.length };
}

export async function decode_terrain_mesh_v3(compressed, digest) {
  return decode_terrain_bytes_v3(
    gunzipSync(compressed, { maxOutputLength: MAX_COMPACT_BYTES }),
    digest,
  );
}
