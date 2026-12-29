import { TERRAIN_MESH_PROFILE_V3 } from "./Profile.js";
import { compact_codec } from "./CompactMesh.js";
import { build_terrain_geometry_v3 } from "./GeometryV3.js";
import { tone_layout_v3, window_hashes_v3 } from "./Window.js";

export const {
  pack: pack_terrain_mesh_v3,
  packGeometry: pack_geometry_v3,
  decode: decode_terrain_bytes_v3,
  header: read_mesh_header_v3,
  decodeGzip: decode_terrain_gzip_v3,
  validateSource: validate_mesh_source_v3,
} = compact_codec(
  TERRAIN_MESH_PROFILE_V3,
  tone_layout_v3,
  window_hashes_v3,
  build_terrain_geometry_v3,
);
