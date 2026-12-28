import { read_work_window } from "./WindowWork.js";
import { derive_terrain_geometry_v2 } from "./GeometryV2.js";
import { window_codec } from "./WindowCodec.js";
import { build_terrain_geometry } from "./Geometry.js";
import { pack_terrain_mesh } from "./Pack.js";

/** Run in a module worker. HTTP hosts supply a browser-compatible digest. */
export async function build_browser_mesh(
  tile,
  metadata,
  {
    preview = false,
    workCache,
    digest = (bytes) => globalThis.crypto.subtle.digest("SHA-256", bytes),
  } = {},
) {
  if (metadata?.window_sha256 || tile?.work_version) {
    if (tile.block) {
      const tiles = {};
      for (const [code, data] of tile.block) {
        // Limit inflated JSON before parsing. read_work_window checks the
        // canonical source digest before keeping any decoded samples.
        const stream = new Blob([data])
          .stream()
          .pipeThrough(new DecompressionStream("gzip"));
        const reader = stream.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let json = "",
          size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if ((size += value.length) > 8 * 1024 ** 2) {
            await reader.cancel();
            throw Error("Oversized block source");
          }
          json += decoder.decode(value, { stream: true });
        }
        tiles[code] = JSON.parse(json + decoder.decode());
      }
      tile = { work_version: 3, profile: metadata.profile, metadata, tiles };
    }
    const window = await read_work_window(tile, metadata, digest, workCache);
    const codec = window_codec(window.metadata.profile);
    const mesh = codec.build(window);
    const raw = codec.pack(mesh, window.metadata);
    const compressed = await compress(raw);
    const result = {
      compressed,
      raw_bytes: raw.length,
      source_sha256: mesh.source_sha256,
      work_version: codec.work,
      window_sha256: metadata.window_sha256,
      submitted_sha256: hex(await digest(new Uint8Array(compressed))),
    };
    if (preview)
      result.geometry = {
        ...derive_terrain_geometry_v2(mesh),
        tones: mesh.tones,
        patterns: mesh.patterns,
        metadata: {
          ...metadata,
          minimum_height: mesh.minimum_height,
          maximum_height: mesh.maximum_height,
        },
      };
    return result;
  }
  const geometry = build_terrain_geometry(tile);
  const hash = await digest(new TextEncoder().encode(JSON.stringify(tile)));
  const source_sha256 = hex(hash);
  const raw = pack_terrain_mesh({ ...geometry, source_sha256 }, metadata);
  const compressed = await compress(raw);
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

const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const compress = (raw) =>
  new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
