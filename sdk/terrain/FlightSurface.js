import { valid_vertex } from "./GeometryV2.js";

const shared = new Map();
const edge = 257;

// Each coarse triangle is a union of native triangles along the same NE-SW
// diagonal. Require every native vertex in that closed half-cell.
function footprint(validity, start, stride) {
  let bits = 3;
  for (let y = 0; y <= stride && bits; y++)
    for (let x = 0; x <= stride; x++) {
      if (valid_vertex(validity, start + y * edge + x)) continue;
      if (x + y <= stride) bits &= ~1;
      if (x + y >= stride) bits &= ~2;
    }
  return bits;
}

export function flight_topology({ validity }, stride = 1, mirror_y = false) {
  if (![1, 2, 4, 8].includes(stride) || validity?.length !== 8257)
    throw Error("Invalid flight grid");
  const complete =
    validity[8256] === 1 && validity.subarray(0, 8256).every((b) => b === 255);
  const key = stride + "/" + mirror_y;
  if (complete && shared.has(key)) return shared.get(key);
  const side = 256 / stride;
  const cells = new Uint8Array(side * side);
  const indices = new Uint32Array(side * side * 6);
  let used = 0;
  function triangle(a, b, c) {
    indices[used++] = a;
    indices[used++] = mirror_y ? c : b;
    indices[used++] = mirror_y ? b : c;
  }
  for (let row = 0; row < side; row++)
    for (let col = 0; col < side; col++) {
      const a = (row * edge + col) * stride,
        b = a + stride,
        c = a + stride * edge,
        d = c + stride;
      const bits = complete ? 3 : footprint(validity, a, stride);
      cells[row * side + col] = bits;
      if (bits & 1) triangle(a, c, b);
      if (bits & 2) triangle(b, c, d);
    }
  const topology = {
    stride,
    mirror_y,
    cells,
    indices: complete ? indices : indices.slice(0, used),
  };
  if (complete) shared.set(key, topology);
  return topology;
}

// Normalized tile coordinates in the stored (northern) orientation. Sample
// the same triangle as the index buffer, including shared edges of holes.
export function flight_sample(heights, { cells, stride }, u, v) {
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
  const side = 256 / stride,
    x = u * side,
    y = v * side;
  for (
    let row = Math.max(0, Math.ceil(y) - 1);
    row <= Math.min(side - 1, y);
    row++
  )
    for (
      let col = Math.max(0, Math.ceil(x) - 1);
      col <= Math.min(side - 1, x);
      col++
    ) {
      const bits = cells[row * side + col],
        dx = x - col,
        dy = y - row;
      const a = (row * edge + col) * stride,
        b = a + stride,
        c = a + stride * edge,
        d = c + stride;
      if (bits & 1 && dx + dy <= 1)
        return (1 - dx - dy) * heights[a] + dx * heights[b] + dy * heights[c];
      if (bits & 2 && dx + dy >= 1)
        return (
          (1 - dy) * heights[b] +
          (1 - dx) * heights[c] +
          (dx + dy - 1) * heights[d]
        );
    }
  return null;
}
