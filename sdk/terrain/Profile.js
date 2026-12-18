import { stable_json } from "./Identity.js";

export const TERRAIN_MESH_PROFILE = {
  version: 1,
  sample_edge: 256,
  vertex_edge: 257,
  height_reference: 1000000,
  height_encoding: "normalized-log1p",
  smoothing: "gaussian-binomial-radius2-100",
  boundary_policy: "clamp-local-v1",
  palette: "raw-pattern-iteration",
};

// The staged store opts in explicitly. No environment or disk metadata selects v2.
export function inventory_profile(identity) {
  return identity?.terrain_profile &&
    stable_json(identity.terrain_profile) ===
      stable_json(TERRAIN_MESH_PROFILE_V2)
    ? TERRAIN_MESH_PROFILE_V2
    : TERRAIN_MESH_PROFILE;
}

// Staged only. Production namespaces and readers still use the v1 export.
export const TERRAIN_MESH_PROFILE_V2 = Object.freeze({
  ...TERRAIN_MESH_PROFILE,
  version: 2,
  boundary_policy: "neighbor-halo-v1",
  palette: "nine-tile-tone-v1",
});
