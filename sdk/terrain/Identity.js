/** Stable JSON for contracts whose object property order is insignificant. */
export const stable_json = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );

export const valid_source_generation = (value) =>
  typeof value === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(value);

/** Index coverage and storage location do not identify numerical tile contents. */
export function mesh_source_identity(identity) {
  if (identity?.source_generation !== undefined) {
    if (!valid_source_generation(identity.source_generation))
      throw Error("Invalid mesh source generation");
    return { source_generation: identity.source_generation };
  }
  // Retain support for callers with their own explicit, opaque source identities.
  return identity;
}
