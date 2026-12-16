import { build_terrain_geometry } from "./Geometry.js";
import { pack_terrain_mesh } from "./Pack.js";

/** Run in a module worker. HTTP hosts supply a browser-compatible digest. */
export async function build_browser_mesh(
  tile,
  metadata,
  {
    preview = false,
    digest = (bytes) => globalThis.crypto.subtle.digest("SHA-256", bytes),
  } = {},
) {
  const geometry = build_terrain_geometry(tile);
  const hash = await digest(new TextEncoder().encode(JSON.stringify(tile)));
  const source_sha256 = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const raw = pack_terrain_mesh({ ...geometry, source_sha256 }, metadata);
  const stream = new Blob([raw])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const compressed = await new Response(stream).arrayBuffer();
  const result = { compressed, raw_bytes: raw.length, source_sha256 };
  if (preview) {
    const { positions, uvs, indices, maximum_height } = geometry;
    result.geometry = {
      positions,
      uvs,
      indices,
      metadata: { ...metadata, maximum_height },
    };
  }
  return result;
}
