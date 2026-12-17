/** Optional stable opaque aliases. Origin strings stay private to the resolver. */
export function telemetry_endpoints(env = process.env) {
  try {
    const values = JSON.parse(env.FRACTO_TELEMETRY_EXTERNAL_ENDPOINTS || "[]");
    if (!Array.isArray(values) || values.length > 64) return [];
    return values
      .filter(
        (value) =>
          value &&
          /^external\/mesh-peer-[A-Za-z0-9_-]{1,64}$/.test(value.id) &&
          /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value.name) &&
          ["http:", "https:"].includes(new URL(value.origin).protocol),
      )
      .map((value) => ({
        id: value.id,
        name: value.name,
        origin: new URL(value.origin).origin,
        kind: "mesh_peer",
        opaque: true,
      }));
  } catch {
    return [];
  }
}
