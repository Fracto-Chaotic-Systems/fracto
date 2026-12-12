import { build_terrain_geometry } from "./Geometry.js";
import { pack_terrain_mesh } from "./Pack.js";

/** Run in a secure-context module worker. The caller supplies the job metadata. */
export async function build_browser_mesh(tile, metadata) {
  const geometry = build_terrain_geometry(tile);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(tile)),
  );
  const source_sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const raw = pack_terrain_mesh({ ...geometry, source_sha256 }, metadata);
  const stream = new Blob([raw])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const compressed = await new Response(stream).arrayBuffer();
  return { compressed, raw_bytes: raw.length, source_sha256 };
}
