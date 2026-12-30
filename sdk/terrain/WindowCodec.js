import {
  TERRAIN_MESH_PROFILE_V3 as v3,
  resolve_terrain_profile,
} from "./Profile.js";
import { create_window_reader_v3, tone_layout_v3 } from "./Window.js";
import { build_terrain_geometry_v3 } from "./GeometryV3.js";
import {
  pack_geometry_v3,
  decode_terrain_bytes_v3,
  read_mesh_header_v3,
  decode_terrain_gzip_v3,
  validate_mesh_source_v3,
} from "./MeshV3.js";

const codecs = new Map([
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
export function window_codec(profile = v3) {
  const codec = codecs.get(resolve_terrain_profile(profile));
  if (!codec) throw Error("Expected a windowed mesh profile");
  return codec;
}
