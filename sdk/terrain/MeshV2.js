import { TERRAIN_MESH_PROFILE_V2 } from "./Profile.js";
import { compact_codec } from "./CompactMesh.js";
import { build_terrain_geometry_v2 } from "./GeometryV2.js";
import { window_layout, window_hashes } from "./Window.js";

export const {
  pack: pack_terrain_mesh_v2,
  packGeometry: pack_geometry_v2,
  decode: decode_terrain_bytes_v2,
  decodeGzip: decode_terrain_gzip_v2,
  validateSource: validate_mesh_source_v2,
} = compact_codec(
  TERRAIN_MESH_PROFILE_V2,
  window_layout,
  window_hashes,
  build_terrain_geometry_v2,
);
