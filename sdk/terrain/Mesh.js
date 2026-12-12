import { createHash } from "node:crypto";
import { build_terrain_geometry } from "./Geometry.js";
export { TERRAIN_MESH_PROFILE } from "./Profile.js";

export function build_terrain_tile(tile) {
  const geometry = build_terrain_geometry(tile);
  return {
    ...geometry,
    source_sha256: createHash("sha256")
      .update(JSON.stringify(tile))
      .digest("hex"),
  };
}
