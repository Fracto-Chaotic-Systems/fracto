import { stable_json, valid_source_generation } from "./Identity.js";
export const MESH_SYNC_VERSION = 3;
export const MESH_PAGE_SIZE = 1024;
export const MESH_PAGE_BYTES = 2 * 1024 * 1024;
export const MESH_BATCH_FILES = 8;
export const MESH_BATCH_BYTES = 16 * 1024 * 1024;
export const mesh_sync_error = (code, status = 409) =>
  Object.assign(Error(code), { code, status });
export function check_mesh_identity(value) {
  if (
    value?.version !== MESH_SYNC_VERSION ||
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
export function check_mesh_record(row) {
  if (
    !row ||
    Object.keys(row).sort().join() !== "bytes,sha256,short_code,status" ||
    !/^[0-3]{2,34}$/.test(row.short_code || "") ||
    !["ready", "invalid", "stale"].includes(row.status) ||
    !mesh_count(row.bytes) ||
    row.bytes > 16 * 1024 * 1024 ||
    (row.sha256 !== null && !/^[a-f0-9]{64}$/.test(row.sha256 || "")) ||
    (row.status === "ready" && (!row.sha256 || !row.bytes))
  )
    throw mesh_sync_error("mesh_catalog_incompatible");
}
export function check_mesh_page(page, after, snapshot) {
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
    check_mesh_record(row);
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
