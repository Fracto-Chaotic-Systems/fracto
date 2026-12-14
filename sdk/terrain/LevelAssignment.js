/** Mesh production policy. Legacy null is migrated to paused; [] means idle. */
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

export const LEVEL_POLICY_PROTOCOL = 1;
export const policy_error = (code, status = 409, details) =>
  Object.assign(new Error(code), { code, status, details });
export function policy_id(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value))
    throw policy_error("invalid_mesh_request", 400);
  return value;
}
export function policy_members(values) {
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > 64 ||
    new Set(values).size !== values.length
  )
    throw policy_error("mesh_membership_changed", 503);
  return values.map(policy_id).sort();
}
export function policy_operation(value) {
  if (!value || typeof value !== "object")
    throw policy_error("invalid_mesh_request", 400);
  const operation = {
    id: policy_id(value.id),
    requester: policy_id(value.requester),
    sequence: value.sequence,
    membership_revision: policy_id(value.membership_revision),
    levels: normalize_levels(value.levels),
    additions: normalize_levels(value.additions),
  };
  if (
    !Number.isSafeInteger(operation.sequence) ||
    operation.sequence < 1 ||
    operation.additions.some((level) => !operation.levels.includes(level))
  )
    throw policy_error("invalid_mesh_request", 400);
  return operation;
}
