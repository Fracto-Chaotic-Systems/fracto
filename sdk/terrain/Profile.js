export const TERRAIN_MESH_PROFILE_V3 = Object.freeze({
  version: 3,
  sample_edge: 256,
  vertex_edge: 257,
  height_reference: 1000000,
  height_encoding: "normalized-log1p",
  smoothing: "gaussian-binomial-radius2-100",
  boundary_policy: "neighbor-halo-v1",
  palette: "corner-blend-5x5-v1",
  tone_radius: 2,
});

export const TERRAIN_MESH_PROFILE = TERRAIN_MESH_PROFILE_V3;

export function resolve_terrain_profile(value) {
  const canonical = TERRAIN_MESH_PROFILE_V3;
  if (
    !value ||
    Object.keys(value).length !== Object.keys(canonical).length ||
    !Object.entries(canonical).every(
      ([key, v]) => Object.hasOwn(value, key) && value[key] === v,
    )
  )
    throw Error("Unsupported terrain profile");
  return canonical;
}

export function inventory_profile(identity) {
  const explicit =
    identity != null && Object.hasOwn(identity, "terrain_profile");
  const profile = identity != null && Object.hasOwn(identity, "profile");
  if (!explicit && !profile) return TERRAIN_MESH_PROFILE;
  const resolved = resolve_terrain_profile(
    explicit ? identity.terrain_profile : identity.profile,
  );
  if (
    explicit &&
    profile &&
    resolve_terrain_profile(identity.profile) !== resolved
  )
    throw Error("Contradictory terrain profiles");
  return resolved;
}

export const store_profile = inventory_profile;

export function plan_profile(plan) {
  const profile = resolve_terrain_profile(plan.profile);
  if (plan.boundary_policy !== profile.boundary_policy)
    throw Error("Inconsistent terrain plan");
  return profile;
}
export function mesh_scope(plan) {
  return JSON.stringify([
    plan.namespace,
    plan_profile(plan).version,
    plan.inventory_epoch,
    plan.inventory_revision,
  ]);
}
export function mesh_query(identity) {
  if (!identity?.profile) return "";
  const profile = resolve_terrain_profile(identity.profile);
  return (
    "?" +
    new URLSearchParams({
      namespace: identity.namespace,
      profile: String(profile.version),
      ...(identity.inventory_epoch != null && {
        epoch: identity.inventory_epoch,
        revision: String(identity.inventory_revision),
      }),
    })
  );
}
