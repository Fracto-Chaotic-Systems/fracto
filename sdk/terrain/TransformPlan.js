import { TERRAIN_MESH_PROFILE } from "./Profile.js";
import FractoUtil from "../FractoUtil.js";

export const MAX_TRANSFORM_TILES = 200000;

export function transform_region(level, region) {
  const { focal_point, scope, aspect_ratio = 1 } = region || {};
  if (
    !Number.isSafeInteger(level) ||
    level < 2 ||
    level > 34 ||
    !Number.isFinite(focal_point?.x) ||
    !Number.isFinite(focal_point?.y) ||
    !Number.isFinite(scope) ||
    scope <= 0 ||
    !Number.isFinite(aspect_ratio) ||
    aspect_ratio <= 0
  )
    throw new Error("Invalid transform selection");
  const bounds = {
    left: focal_point.x - scope / 2,
    right: focal_point.x + scope / 2,
    top: focal_point.y + (scope * aspect_ratio) / 2,
    bottom: focal_point.y - (scope * aspect_ratio) / 2,
  };
  if (
    !Object.values(bounds).every(Number.isFinite) ||
    bounds.left >= bounds.right ||
    bounds.bottom >= bounds.top
  )
    throw new Error("Invalid transform region");
  return {
    focal_point: { x: focal_point.x, y: focal_point.y },
    scope,
    aspect_ratio,
    bounds,
  };
}

// Yield skipped entries too so automated scans can bound work per request.
export function* transform_candidates(level, level_data, { bounds }, eligible) {
  const size = 2 ** (2 - level);
  for (const column of level_data?.columns || []) {
    if (column.left >= bounds.right || column.left + size <= bounds.left) {
      yield null;
      continue;
    }
    for (const tile of column.tiles) {
      const direct =
        tile.bottom < bounds.top && tile.bottom + size > bounds.bottom;
      const mirror =
        tile.bottom >= 0 &&
        -tile.bottom > bounds.bottom &&
        -(tile.bottom + size) < bounds.top;
      if ((!direct && !mirror) || !eligible(tile.short_code)) {
        yield null;
        continue;
      }
      const canonical = FractoUtil.bounds_from_short_code(tile.short_code),
        instances = [];
      if (direct) instances.push({ mirror_y: false, bounds: canonical });
      if (mirror)
        instances.push({
          mirror_y: true,
          bounds: {
            ...canonical,
            top: -canonical.bottom,
            bottom: -canonical.top,
          },
        });
      yield { short_code: tile.short_code, bounds: canonical, instances };
    }
  }
}

/** Snapshot the selected viewport/level, selecting only indexed files without a ready mesh. */
export function plan_mesh_transform(selection, level_data, inventory) {
  const { level, count, region } = selection || {};
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_TRANSFORM_TILES)
    throw Error("Invalid transform selection");
  const captured = transform_region(level, region);
  const tiles = [];
  for (const tile of transform_candidates(
    level,
    level_data,
    captured,
    (code) => !inventory.has_ready(code),
  )) {
    if (!tile) continue;
    if (tiles.length >= MAX_TRANSFORM_TILES)
      throw Error("Transform selection is too large");
    tiles.push(tile);
  }
  if (tiles.length !== count)
    throw Object.assign(
      new Error(
        "Available meshes changed; refresh the region and select the count again",
      ),
      { status: 409 },
    );
  tiles.sort(
    (a, b) => a.bounds.left - b.bounds.left || b.bounds.top - a.bounds.top,
  );
  return {
    schema_version: 1,
    kind: "region",
    level,
    coverage_kind: "pending-indexed",
    region: captured,
    sample_spacing: 2 ** (2 - level) / 256,
    tiles,
    missing_tiles: [],
    boundary_policy: (inventory.profile ?? TERRAIN_MESH_PROFILE)
      .boundary_policy,
  };
}
