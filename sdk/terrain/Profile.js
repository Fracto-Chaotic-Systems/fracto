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

export const TERRAIN_MESH_PROFILE_V2 = Object.freeze({
  ...TERRAIN_MESH_PROFILE,
  version: 2,
  boundary_policy: "neighbor-halo-v1",
  palette: "nine-tile-tone-v1",
});

// Only explicit v3 callers can create a radius-two store.
export const TERRAIN_MESH_PROFILE_V3 = Object.freeze({
  ...TERRAIN_MESH_PROFILE_V2,
  version: 3,
  palette: "corner-blend-5x5-v1",
  tone_radius: 2,
});

export function resolve_terrain_profile(value) {
  const canonical = [
    TERRAIN_MESH_PROFILE,
    TERRAIN_MESH_PROFILE_V2,
    TERRAIN_MESH_PROFILE_V3,
  ].find((p) => p.version === value?.version);
  if (
    !canonical ||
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
  if (
    plan.profile == null &&
    !Object.hasOwn(plan, "profile") &&
    (!plan.boundary_policy ||
      plan.boundary_policy === TERRAIN_MESH_PROFILE.boundary_policy)
  )
    return TERRAIN_MESH_PROFILE;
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
