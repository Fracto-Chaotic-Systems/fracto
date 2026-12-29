import {
  TERRAIN_MESH_PROFILE_V2 as v2,
  TERRAIN_MESH_PROFILE_V3 as v3,
  resolve_terrain_profile,
} from "./Profile.js";
import {
  create_window_reader,
  create_window_reader_v3,
  window_layout,
  tone_layout_v3,
} from "./Window.js";
import { build_terrain_geometry_v2 } from "./GeometryV2.js";
import { build_terrain_geometry_v3 } from "./GeometryV3.js";
import {
  pack_geometry_v2,
  decode_terrain_bytes_v2,
  decode_terrain_gzip_v2,
  validate_mesh_source_v2,
} from "./MeshV2.js";
import {
  pack_geometry_v3,
  decode_terrain_bytes_v3,
  read_mesh_header_v3,
  decode_terrain_gzip_v3,
  validate_mesh_source_v3,
} from "./MeshV3.js";

const codecs = new Map([
  [
    v2,
    Object.freeze({
      reader: create_window_reader,
      layout: window_layout,
      build: build_terrain_geometry_v2,
      pack: pack_geometry_v2,
      decode: decode_terrain_bytes_v2,
      inflate: decode_terrain_gzip_v2,
      validate: validate_mesh_source_v2,
      work: 2,
    }),
  ],
  [
    v3,
    Object.freeze({
      reader: create_window_reader_v3,
      layout: tone_layout_v3,
      build: build_terrain_geometry_v3,
      pack: pack_geometry_v3,
      decode: decode_terrain_bytes_v3,
      header: read_mesh_header_v3,
      inflate: decode_terrain_gzip_v3,
      validate: validate_mesh_source_v3,
      work: 3,
    }),
  ],
]);
export function window_codec(profile = v2) {
  const codec = codecs.get(resolve_terrain_profile(profile));
  if (!codec) throw Error("Expected a windowed mesh profile");
  return codec;
}
