/** Mesh production policy only. Null means unrestricted, [] means idle. */
export function normalize_levels(levels) {
  if (
    !Array.isArray(levels) ||
    levels.length > 33 ||
    levels.some((n) => !Number.isInteger(n) || n < 2 || n > 34) ||
    new Set(levels).size !== levels.length
  )
    throw Object.assign(Error("invalid_mesh_levels"), {
      status: 400,
      code: "invalid_mesh_levels",
    });
  return [...levels].sort((a, b) => a - b);
}

export function check_division(local, remote) {
  const a = normalize_levels(local),
    b = normalize_levels(remote);
  if (a.some((n) => b.includes(n)))
    throw Object.assign(Error("overlapping_mesh_levels"), {
      status: 400,
      code: "overlapping_mesh_levels",
    });
  return [a, b];
}
