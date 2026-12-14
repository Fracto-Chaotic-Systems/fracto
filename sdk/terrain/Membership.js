import {
  normalize_levels,
  policy_error as fail,
  policy_id,
  policy_members,
} from "./LevelAssignment.js";

export const MEMBERSHIP_PROTOCOL = 1;
export function mesh_address(value) {
  if (typeof value !== "string" || value.length > 512)
    throw fail("invalid_mesh_request", 400);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw fail("invalid_mesh_request", 400);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw fail("invalid_mesh_request", 400);
  return url.origin;
}
export function mesh_endpoint(value) {
  const url = new URL(mesh_address(value));
  if (["3001", "3101", "3006", "3106"].includes(url.port)) {
    url.port = String(Number(url.port) + (url.port.endsWith("1") ? 4 : -1));
    return url.origin;
  }
  return url.origin + "/api/admin";
}
export function member_descriptor(value) {
  const result = { id: policy_id(value?.id), url: mesh_address(value?.url) };
  result.endpoint = mesh_endpoint(result.url);
  if (value.endpoint && value.endpoint !== result.endpoint)
    throw fail("invalid_mesh_request", 400);
  return result;
}
export function membership_proposal(value) {
  if (
    !value ||
    !Array.isArray(value.members) ||
    value.members.length < 2 ||
    value.members.length > 64
  )
    throw fail("invalid_mesh_request", 400);
  const members = value.members
    .map(member_descriptor)
    .sort((a, b) => a.id.localeCompare(b.id));
  const ids = policy_members(members.map((member) => member.id));
  if (
    new Set(members.map((member) => member.url)).size !== members.length ||
    new Set(members.map((member) => member.endpoint)).size !== members.length
  )
    throw fail("mesh_duplicate_server_id", 409);
  const old_members = policy_members(value.old_members);
  const candidate = policy_id(value.candidate),
    coordinator = policy_id(value.coordinator);
  if (
    old_members.includes(candidate) ||
    !old_members.includes(coordinator) ||
    ids.length !== old_members.length + 1 ||
    !ids.includes(candidate) ||
    old_members.some((id) => !ids.includes(id))
  )
    throw fail("mesh_membership_changed", 409);
  if (!Array.isArray(value.snapshots) || value.snapshots.length !== ids.length)
    throw fail("invalid_mesh_request", 400);
  if (
    value.snapshots.some(
      (item) => !item || typeof item !== "object" || Array.isArray(item),
    )
  )
    throw fail("invalid_mesh_request", 400);
  const snapshots = value.snapshots
    .map((item) => ({
      id: policy_id(item.id),
      revision: policy_id(item.revision),
      membership_revision:
        item.membership_revision === null
          ? null
          : policy_id(item.membership_revision),
      levels: normalize_levels(item.levels),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (JSON.stringify(snapshots.map((item) => item.id)) !== JSON.stringify(ids))
    throw fail("invalid_mesh_request", 400);
  const assigned = new Set();
  for (const snapshot of snapshots)
    for (const level of snapshot.levels) {
      if (assigned.has(level)) throw fail("overlapping_mesh_levels", 409);
      assigned.add(level);
    }
  if (snapshots.find((item) => item.id === candidate).levels.length)
    throw fail("mesh_join_requires_pause", 409);
  const old_revision = policy_id(value.old_revision);
  if (
    snapshots.some(
      (item) =>
        item.id !== candidate && item.membership_revision !== old_revision,
    )
  )
    throw fail("mesh_membership_changed", 409);
  const result = {
    id: policy_id(value.id),
    coordinator,
    candidate,
    group_id: policy_id(value.group_id),
    old_revision,
    old_members,
    members,
    snapshots,
    revision: policy_id(value.revision),
  };
  if (JSON.stringify(result).length > 24 * 1024)
    throw fail("invalid_mesh_request", 400);
  return result;
}
