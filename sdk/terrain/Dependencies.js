import { window_layout, tone_layout_v3 } from "./Window.js";

export function window_fields(record, profile = record.profile) {
  const { neighbor_mask, window_sha256 } = record;
  if (neighbor_mask == null && window_sha256 == null) return {};
  if (
    !Number.isInteger(neighbor_mask) ||
    neighbor_mask < 0 ||
    neighbor_mask > (profile?.version === 3 ? 0xffffff : 255) ||
    typeof window_sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(window_sha256)
  )
    throw Error("Invalid mesh window identity");
  return { neighbor_mask, window_sha256 };
}

export function dependency_fields(record, profile) {
  const fields = window_fields(record, profile);
  const current = record.dependency_current;
  if (!fields.window_sha256) {
    if (current != null) throw Error("Missing mesh window");
    return {};
  }
  if (![true, false, 0, 1].includes(current))
    throw Error("Missing mesh dependency check");
  return { ...fields, dependency_current: Boolean(current) };
}

export const same_window = (a, b) =>
  a?.neighbor_mask === b?.neighbor_mask &&
  a?.window_sha256 === b?.window_sha256;

export function current_window(index, code, record) {
  if (!record?.window_sha256 || !/^[01][0-3]{1,33}$/.test(code)) return false;
  if (typeof index.matches === "function") return index.matches(code, record);
  const present = (key) => {
    const value = index.has(key);
    if (typeof value !== "boolean") throw Error("Unknown numerical coverage");
    return value;
  };
  if (!present(code)) return false;
  let mask = 0;
  window_layout(code).slots.forEach((slot, i) => {
    if (slot && present(slot.short_code)) mask |= 1 << i;
  });
  return mask === record.neighbor_mask;
}

// Capture the fully loaded compiled index. Lazy membership sets avoid duplicating
// levels that have no meshes. Packet boundaries may split one column.
export function index_from_levels(getLevel) {
  const levels = new Map(),
    membership = new Map();
  for (let level = 2; level <= 34; level++) {
    const data = getLevel(level);
    if (!Array.isArray(data?.columns))
      throw Error("Incomplete numerical index");
    levels.set(level, data.columns);
  }
  return {
    *codes() {
      for (const level of levels.keys()) yield* members(level);
    },
    has(code) {
      return members(code.length).has(code);
    },
  };
  function members(level) {
    if (!membership.has(level)) {
      const codes = new Set();
      for (const column of levels.get(level))
        for (const tile of column.tiles) codes.add(tile.short_code);
      membership.set(level, codes);
    }
    return membership.get(level);
  }
}

// Reconcile before publishing the new snapshot. A single journal event keeps
// readers on the previous coverage until all changed records commit together.
export function coverage_changes(inventory, index, delta) {
  if (!index || typeof index.has !== "function")
    throw Error("Missing numerical index snapshot");
  let rows;
  if (delta == null) rows = inventory.entries();
  else {
    const codes = new Set(delta);
    for (const code of [...codes])
      for (const slot of (inventory.profile.version === 3
        ? tone_layout_v3
        : window_layout)(code).slots)
        if (slot) codes.add(slot.short_code);
    rows = Array.from(codes, (code) => inventory.get(code));
  }
  const changes = [];
  for (const row of rows) {
    if (
      !row?.window_sha256 ||
      row.namespace !== inventory.namespace ||
      row.status === "invalid"
    )
      continue;
    const current = current_window(index, row.short_code, row);
    if (row.dependency_current !== current)
      changes.push([row.short_code, current]);
  }
  return changes;
}
