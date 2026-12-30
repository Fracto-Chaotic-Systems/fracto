import {
  TERRAIN_MESH_PROFILE,
  TERRAIN_MESH_PROFILE_V2,
  TERRAIN_MESH_PROFILE_V3,
} from "./Profile.js";
import { stable_json, valid_source_generation } from "./Identity.js";
export const MESH_SYNC_VERSION = 3;
export const WINDOW_SYNC_VERSION = 4;
export const WINDOW_SYNC_VERSION_V3 = 5;
export const MESH_PAGE_SIZE = 1024;
export const MESH_PAGE_BYTES = 2 * 1024 * 1024;
export const MESH_BATCH_FILES = 8;
// Operator leases and concurrent batches are independent of manual sync.
export const OPERATOR_REPLICATION_FILES = 64;
export const OPERATOR_REPLICATION_LANES = 8;
export const OPERATOR_REPLICATION_DEFAULTS = Object.freeze({
  batch: 32,
  parallel: 4,
});
export const OPERATOR_RECEIVE_FILES = 32;
export const MESH_BATCH_BYTES = 16 * 1024 * 1024;
export const mesh_sync_error = (code, status = 409) =>
  Object.assign(Error(code), { code, status });
export function check_mesh_identity(value) {
  if (
    value?.version !==
      (value?.profile?.version === 3
        ? WINDOW_SYNC_VERSION_V3
        : value?.profile?.version === 2
          ? WINDOW_SYNC_VERSION
          : MESH_SYNC_VERSION) ||
    (value.version === MESH_SYNC_VERSION &&
      stable_json(value.profile) !== stable_json(TERRAIN_MESH_PROFILE)) ||
    (value.version === WINDOW_SYNC_VERSION &&
      stable_json(value.profile) !== stable_json(TERRAIN_MESH_PROFILE_V2)) ||
    (value.version === WINDOW_SYNC_VERSION_V3 &&
      stable_json(value.profile) !== stable_json(TERRAIN_MESH_PROFILE_V3)) ||
    !valid_source_generation(value.source_generation) ||
    !/^[a-f0-9]{32}$/.test(value.namespace || "") ||
    !value.profile ||
    typeof value.profile !== "object" ||
    Array.isArray(value.profile)
  )
    throw mesh_sync_error("mesh_catalog_incompatible");
}
export function compatible_meshes(a, b) {
  check_mesh_identity(a);
  check_mesh_identity(b);
  if (
    a.namespace !== b.namespace ||
    a.source_generation !== b.source_generation ||
    stable_json(a.profile) !== stable_json(b.profile)
  )
    throw mesh_sync_error("mesh_source_mismatch");
}
export const mesh_count = (value) => Number.isSafeInteger(value) && value >= 0;
export function check_mesh_record(row, version) {
  const windowed =
    version === WINDOW_SYNC_VERSION_V3 ||
    version === WINDOW_SYNC_VERSION ||
    (version === undefined && row && "window_sha256" in Object(row));
  const hasWindow =
    windowed && (row?.status === "ready" || row?.window_sha256 !== undefined);
  if (
    !row ||
    Object.keys(row).sort().join() !==
      (hasWindow
        ? "bytes,neighbor_mask,sha256,short_code,status,window_sha256"
        : "bytes,sha256,short_code,status") ||
    (hasWindow &&
      (!Number.isInteger(row.neighbor_mask) ||
        row.neighbor_mask < 0 ||
        row.neighbor_mask >
          (version === WINDOW_SYNC_VERSION_V3 ? 0xffffff : 255) ||
        typeof row.window_sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(row.window_sha256))) ||
    !/^[0-3]{2,34}$/.test(row.short_code || "") ||
    !["ready", "invalid", "stale"].includes(row.status) ||
    !mesh_count(row.bytes) ||
    row.bytes > 16 * 1024 * 1024 ||
    (row.sha256 !== null && !/^[a-f0-9]{64}$/.test(row.sha256 || "")) ||
    (row.status === "ready" && (!row.sha256 || !row.bytes))
  )
    throw mesh_sync_error("mesh_catalog_incompatible");
}
export function check_mesh_page(page, after, snapshot, version) {
  if (
    !page ||
    page.snapshot !== snapshot ||
    page.after !== after ||
    !Array.isArray(page.records) ||
    page.records.length > MESH_PAGE_SIZE
  )
    throw mesh_sync_error("mesh_catalog_incompatible");
  let previous = after;
  for (const row of page.records) {
    check_mesh_record(row, version);
    if (row.short_code <= previous)
      throw mesh_sync_error("mesh_catalog_incompatible");
    previous = row.short_code;
  }
  if (
    page.next_cursor !== null &&
    (!page.records.length || page.next_cursor !== previous)
  )
    throw mesh_sync_error("mesh_catalog_incompatible");
}
