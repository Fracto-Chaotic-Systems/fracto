import FractoColors, { GREY_BASE, GREY_RANGE } from "../FractoColors.js";
import { window_layout } from "./Window.js";

const missing = -2147483648,
  kernel = [1, 4, 6, 4, 1],
  edge = 257,
  extended = 261;
const category = (p) => (p === 0 ? 0 : p < 0 ? 1 : 2);
export const valid_sample = (p, n) => p !== missing && p !== -1 && n >= 0;
export const valid_vertex = (mask, i) => Boolean(mask[i >> 3] & (1 << (i % 8)));

function tones_for(grid) {
  const bins = [{}, {}, {}],
    counts = [0, 0, 0];
  // The reflected row contributes a second placement, even when the tile is shared.
  for (const tile of grid) {
    if (!tile) continue;
    for (let i = 0; i < 65536; i++) {
      const p = tile.patterns[i];
      if (p === missing) continue;
      const c = category(p),
        key = "_" + Math.abs(tile.iterations[i]);
      counts[c]++;
      bins[c][key] = (bins[c][key] || 0) + 1;
    }
  }
  const maps = bins.map((bin, c) =>
    FractoColors.get_greys_map(
      { length: counts[c] },
      bin,
      c ? 15 : GREY_BASE,
      c ? 40 : GREY_RANGE,
    ),
  );
  const tones = new Uint8Array(65536);
  const { patterns, iterations } = grid[4];
  for (let i = 0; i < tones.length; i++)
    if (patterns[i] !== missing)
      tones[i] = maps[category(patterns[i])]["_" + Math.abs(iterations[i])];
  return tones;
}

// Resolve by owner, then by row/column among the other closed footprints.
// Relative coordinates preserve the same ordering for every incident tile.
function tap(grid, x, y) {
  const col = Math.floor(x / 256),
    row = Math.floor(y / 256);
  const firstCol = col - Number(x % 256 === 0),
    firstRow = row - Number(y % 256 === 0);
  let tile = grid[4 + 3 * row + col],
    i;
  if (tile) i = (y - row * 256) * 256 + x - col * 256;
  else {
    search: for (let r = firstRow; r <= row; r++)
      for (let c = firstCol; c <= col; c++) {
        tile = grid[4 + 3 * r + c];
        if (tile) {
          i = Math.min(255, y - 256 * r) * 256 + Math.min(255, x - 256 * c);
          break search;
        }
      }
  }
  if (!tile) return -1;
  const n = tile.iterations[i];
  return valid_sample(tile.patterns[i], n)
    ? Math.min(1, Math.log1p(n) / Math.log1p(1000000))
    : -1;
}

export function build_terrain_geometry_v2({ tiles, metadata }, timing) {
  const { axis } = window_layout(metadata.short_code);
  const grid = metadata.slots.map((slot) => slot && tiles.get(slot.short_code));
  grid.splice(4, 0, tiles.get(metadata.short_code));
  if (grid.length !== 9) throw Error("Invalid v2 terrain window");
  const surface = build_terrain_surface(grid, axis);
  const start = timing && performance.now();
  const tones = tones_for(grid);
  if (timing) timing.tone_ms = performance.now() - start;
  return { ...surface, tones };
}

// Shared 3x3 height halo, independent of the tone policy.
export function build_terrain_surface(grid, axis) {
  if (grid.length !== 9 || grid.includes(undefined))
    throw Error("Incomplete terrain window");
  const heights = new Float32Array(edge * edge),
    validity = new Uint8Array(Math.ceil(heights.length / 8));
  const row = new Float64Array(extended),
    sums = new Float64Array(extended * edge),
    weights = new Uint16Array(extended * edge);
  for (let y = -2; y <= 258; y++) {
    const sourceY = axis && y >= 256 ? Math.min(255, 512 - y) : y;
    for (let x = -2; x <= 258; x++) row[x + 2] = tap(grid, x, sourceY);
    for (let x = 0; x < edge; x++) {
      const i = (y + 2) * edge + x;
      if (y >= 0 && y < edge && row[x + 2] >= 0) {
        const vertex = y * edge + x;
        validity[vertex >> 3] |= 1 << (vertex % 8);
      }
      for (let k = 0; k < 5; k++)
        if (row[x + k] >= 0) {
          sums[i] += row[x + k] * kernel[k];
          weights[i] += kernel[k];
        }
    }
  }
  let minimum_height = 1,
    maximum_height = 0;
  for (let i = 0; i < heights.length; i++)
    if (valid_vertex(validity, i)) {
      let sum = 0,
        weight = 0;
      for (let k = 0; k < 5; k++) {
        sum += sums[i + k * edge] * kernel[k];
        weight += weights[i + k * edge] * kernel[k];
      }
      heights[i] = sum / weight;
      minimum_height = Math.min(minimum_height, heights[i]);
      maximum_height = Math.max(maximum_height, heights[i]);
    }
  const triangle_count = terrain_triangles(validity);
  if (!triangle_count)
    throw Error("Terrain source tile contains no valid surface");
  const { patterns, iterations, source_sha256 } = grid[4];
  return {
    heights,
    validity,
    patterns: patterns.slice(),
    iterations: iterations.slice(),
    source_sha256,
    minimum_height,
    maximum_height,
    triangle_count,
    vertex_count: heights.length,
  };
}

// Counting and emitting use exactly the same winding and validity rule.
export function terrain_triangles(mask, indices) {
  let used = 0;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const a = y * edge + x,
        b = a + 1,
        c = a + edge,
        d = c + 1;
      if (!valid_vertex(mask, b) || !valid_vertex(mask, c)) continue;
      if (valid_vertex(mask, a)) {
        if (indices) {
          indices[used] = a;
          indices[used + 1] = c;
          indices[used + 2] = b;
        }
        used += 3;
      }
      if (valid_vertex(mask, d)) {
        if (indices) {
          indices[used] = b;
          indices[used + 1] = c;
          indices[used + 2] = d;
        }
        used += 3;
      }
    }
  return used / 3;
}

export function derive_terrain_geometry_v2({ heights, validity }) {
  const positions = new Float32Array(edge * edge * 3),
    uvs = new Float32Array(edge * edge * 2);
  const indices = new Uint32Array(terrain_triangles(validity) * 3);
  terrain_triangles(validity, indices);
  for (let i = 0; i < heights.length; i++) {
    const x = i % edge,
      y = Math.floor(i / edge);
    positions[3 * i] = x / 256;
    positions[3 * i + 1] = heights[i];
    positions[3 * i + 2] = y / 256;
    uvs[2 * i] = (Math.min(x, 255) + 0.5) / 256;
    uvs[2 * i + 1] = 1 - (Math.min(y, 255) + 0.5) / 256;
  }
  return { positions, uvs, indices };
}
