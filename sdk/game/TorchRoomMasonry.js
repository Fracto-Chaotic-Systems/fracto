// The stone blocks of a torch room: rough blocks cut to the curve they lie in, no two alike. Walls
// are courses of long blocks as on the component "torch_wall"; floors are rows of smaller ones in
// circles round the transport disk. Used by `TorchRoomShell.js`, which knows where stone belongs.
// Pure numbers; the same seed gives the same blocks.
//
// A block is a sheet of points over its face, its edges rounded and worn, down to the bed of the
// joints. What tells it from its neighbours: its length, its worn outline and hollows, its shade,
// its own patches of grime (`colors`), and its own piece of the grain, turned any way round (`uvs`).
//
// Design: Mike Hall (curved rough blocks, concentric floors, none alike). Making: Claude Opus 5.6
// (claude-opus-5-6).

export const MASONRY = Object.freeze({
  bed: 0.03, // how deep the joints are
  course: 0.7, // height of a course of the wall, as on torch_wall
  row: 0.4, // width of a row of the floor
  wall_lengths: [1.8, 1.2, 0.75], // the blocks of torch_wall
  floor_lengths: [0.95, 0.7, 0.5],
  riser_lengths: [1.1, 0.8, 0.6],
  cell: 0.15, // longest side of a face's triangles, along the curve
  joint: 0.006, // half of the narrowest joint
  floor_tone: 0.66, // light of the floor to that of upright stone: a bit darker (user, 2026-12-30)
});

const { PI, abs, ceil, cos, floor, hypot, imul, max, min, round, sin, sqrt } =
  Math;
const TURN = 2 * PI;
const clamp = (x) => min(1, max(0, x));
const mix = (a, b, t) => a + (b - a) * t;

/** Numbers from 0 to 1 out of a seed. */
export function random_of(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = imul(state ^ (state >>> 15), 1 | state);
    t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const corner = (x, y, seed) => {
  let h = imul(x, 73856093) ^ imul(y, 19349663) ^ imul(seed, 83492791);
  h = imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) & 0xffffff) / 0xffffff;
};
/** Smooth noise over a plane, 0 to 1. */
function noise(x, y, seed) {
  const [i, j] = [floor(x), floor(y)],
    [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
  return mix(
    mix(corner(i, j, seed), corner(i + 1, j, seed), u),
    mix(corner(i, j + 1, seed), corner(i + 1, j + 1, seed), u),
    v,
  );
}
const rough = (x, y, seed) =>
  (noise(x, y, seed) * 4 +
    noise(2.1 * x, 2.1 * y, seed + 1) * 2 +
    noise(4.3 * x, 4.3 * y, seed + 2)) /
  7;

/** Lengths of the lines across a face: close together at the rounded edges. */
function lines(length, cell, edge, fine) {
  const inner = length - 2 * edge,
    count = max(1, ceil(inner / cell)),
    ring = fine ? [0, 0.293 * edge] : [0];
  return [
    ...ring,
    ...Array.from({ length: count + 1 }, (_, i) => edge + (inner * i) / count),
    ...ring.map((e) => length - e).reverse(),
  ];
}

/**
 * Adds a block to a part. `place(s, t, depth)` puts a point of the face (0 to 1 along and across) at
 * a depth behind it. `straight`: edges cut clean against something else: { start, end, low, high }.
 * `square`, the same four: outer corners, where the face runs on to the edge to meet the face of
 * another block there, neither worn nor rounded.
 * `flip` when s, t and the way out of the face are left-handed.
 */
export function add_block(
  part,
  {
    length,
    height,
    place,
    flip,
    seed,
    relief,
    fine = true,
    tone = 1,
    straight = {},
    square = {},
  },
) {
  const random = random_of(seed),
    { bed, joint, cell } = MASONRY,
    edge = min(0.035, height / 4) * mix(0.8, 1.15, random()),
    salt = floor(random() * 1e6),
    sunk = 0.002 + relief * 0.4 * random(),
    shade = mix(0.74, 1.12, random()),
    warm = mix(-0.035, 0.035, random()),
    grime = mix(0.15, 0.75, random()),
    green = mix(0, 0.22, random()),
    turn = TURN * random(),
    shift = [random() * 8, random() * 8],
    us = lines(length, cell, edge, fine),
    vs = lines(height, max(cell, height / 4), edge, fine),
    first = part.positions.length / 3,
    points = [];
  /** How far an edge is worn back at a place along it. */
  const wear = (clean, along, side) =>
    clean ? 0 : joint + 0.016 * rough(along * 5, side * 9, salt + 7) ** 2;
  for (const v of vs)
    for (const u of us) {
      const far = (is_square, e) => (is_square ? Infinity : e),
        near_u = min(far(square.start, u), far(square.end, length - u)),
        near_v = min(far(square.low, v), far(square.high, height - v)),
        // Hollows run out toward a square edge.
        level = clamp(
          min(
            far(!square.start, u),
            far(!square.end, length - u),
            far(!square.low, v),
            far(!square.high, height - v),
          ) / 0.06,
        ),
        rim = min(near_u, near_v),
        // Rounded like a quarter circle, from the bed up to the face.
        round_off = (e) => {
          const k = clamp(1 - e / edge);
          return 1 - sqrt(max(0, 1 - k * k));
        },
        hollow = mix(
          0.002,
          sunk + relief * 0.6 * rough(u * 4, v * 4, salt),
          level,
        ),
        chip =
          0.012 *
          clamp(rough(u * 7, v * 7, salt + 3) * 2.4 - 1.2) *
          clamp(1 - rim / 0.1) *
          level,
        depth =
          rim < 1e-9
            ? bed + 0.004
            : min(
                bed,
                hollow +
                  chip +
                  (bed - hollow) * max(round_off(near_u), round_off(near_v)),
              ),
        back = (e) => clamp(1 - e / 0.12),
        s =
          u +
          back(u) * wear(straight.start || square.start, v, 1) -
          back(length - u) * wear(straight.end || square.end, v, 2),
        t =
          v +
          back(v) * wear(straight.low || square.low, u, 3) -
          back(height - v) * wear(straight.high || square.high, u, 4),
        point = place(s / length, t / height, depth);
      points.push(point);
      part.positions.push(...point);
      const [x, y] = [u - length / 2, v - height / 2];
      part.uvs.push(
        shift[0] + x * cos(turn) - y * sin(turn),
        shift[1] + x * sin(turn) + y * cos(turn),
      );
      const dirt = clamp(rough(u * 1.7, v * 1.7, salt + 11) * 2.6 - 0.9),
        moss = clamp(rough(u * 2.6, v * 2.6, salt + 17) * 4 - 2.2) * green,
        light =
          tone *
          shade *
          (1 - grime * dirt * 0.75) *
          mix(0.4, 1, clamp(rim / (0.4 * edge))) *
          mix(0.92, 1, clamp(rim / 0.12));
      part.colors.push(
        clamp(light * (1 + warm) * (1 - moss)),
        clamp(light),
        clamp(light * (1 - warm) * (1 - 1.8 * moss)),
      );
    }
  const wide = us.length,
    normals = points.map(() => [0, 0, 0]);
  const triangle = (a, b, c) => {
    if (flip) [b, c] = [c, b];
    const [p, q, r] = [points[a], points[b], points[c]],
      [ax, ay, az] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
      [bx, by, bz] = [r[0] - p[0], r[1] - p[1], r[2] - p[2]],
      n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    for (const k of [a, b, c])
      for (let axis = 0; axis < 3; axis++) normals[k][axis] += n[axis];
    part.indices.push(first + a, first + b, first + c);
  };
  for (let j = 1; j < vs.length; j++)
    for (let i = 1; i < wide; i++) {
      const a = (j - 1) * wide + i - 1,
        [b, c, d] = [a + 1, a + wide + 1, a + wide];
      triangle(a, b, c);
      triangle(a, c, d);
    }
  for (const n of normals) {
    const size = hypot(...n) || 1;
    part.normals.push(n[0] / size, n[1] / size, n[2] / size);
  }
}

/**
 * Joints of a row, as shares of its length from 0 to 1: blocks in a changing order, their joints kept
 * away from those of the row before (`others`, shares too). `closed`: the row runs all the way round.
 */
export function joints(
  length,
  sizes,
  random,
  others = [],
  { closed, opening } = {},
) {
  let best = null,
    best_gap = -1;
  for (let attempt = 0; attempt < 40; attempt++) {
    const blocks = opening ? [opening] : [];
    let sum = opening ?? 0,
      last = -1;
    while (sum < length - sizes.at(-1) / 2) {
      let k = floor(random() * sizes.length);
      if (k === last) k = floor(random() * sizes.length); // seldom two alike in a row
      last = k;
      const size = sizes[k] * mix(0.9, 1.1, random());
      blocks.push(size);
      sum += size;
    }
    if (!blocks.length) blocks.push((sum = length));
    // What is missing or too much is shared by all but the opening block.
    const rest = blocks.length > 1 && opening ? opening : 0,
      scale = (length - rest) / (sum - rest);
    let at = 0;
    const shares = [0];
    blocks.forEach((size, i) => {
      at += i === 0 && rest ? size : size * scale;
      shares.push(at / length);
    });
    shares[shares.length - 1] = 1;
    const own = closed ? shares.slice(1) : shares.slice(1, -1),
      gap = min(
        1,
        ...own.flatMap((a) =>
          others.map((b) => {
            const d = abs(a - b);
            return (closed ? min(d, 1 - d) : d) * length;
          }),
        ),
      );
    if (gap > best_gap) [best, best_gap] = [shares, gap];
    if (gap > 0.22) break;
  }
  return best;
}

const between = (shares, use) => {
  for (let i = 1; i < shares.length; i++)
    use(shares[i - 1], shares[i], i === 1, i === shares.length - 1);
};

/**
 * Stone floor from one circle to another, in rows. `from(r)` and `to(r)` are the angles where it
 * begins and ends at a radius: an aisle is cut along straight lines. `square`: { start, end }, where
 * the floor breaks off at that line.
 */
export function lay_floor(
  part,
  { y, inner, outer, from, to, seed, square = {} },
) {
  const count = max(1, round((outer - inner) / MASONRY.row)),
    random = random_of(seed);
  let others = [];
  for (let row = 0; row < count; row++) {
    const r0 = mix(inner, outer, row / count),
      r1 = mix(inner, outer, (row + 1) / count),
      middle = (r0 + r1) / 2,
      length = (to(middle) - from(middle)) * middle,
      shares = joints(length, MASONRY.floor_lengths, random, others);
    others = shares.slice(1, -1);
    between(shares, (a, b, first, last) => {
      add_block(part, {
        length: (b - a) * length,
        height: r1 - r0,
        // Along the circle, then outward: up is their left-handed product.
        flip: true,
        place: (s, t, depth) => {
          const r = mix(r0, r1, t),
            angle = mix(from(r), to(r), mix(a, b, s));
          return [r * cos(angle), y - depth, -r * sin(angle)];
        },
        seed: floor(random() * 2 ** 31),
        relief: 0.007,
        tone: MASONRY.floor_tone,
        straight: { start: first, end: last },
        square: { start: first && square.start, end: last && square.end },
      });
    });
  }
}

/** An upright course along a circle, seen from the centre. Angles as in `lay_floor`. */
export function lay_course(
  part,
  {
    radius,
    from,
    to,
    y0,
    y1,
    lengths,
    seed,
    relief,
    others,
    closed,
    opening,
    fine,
    straight = {},
    square = {},
  },
) {
  const random = random_of(seed),
    length = (to - from) * radius,
    shares = joints(length, lengths, random, others, { closed, opening });
  between(shares, (a, b, first, last) =>
    add_block(part, {
      length: (b - a) * length,
      height: y1 - y0,
      flip: true,
      place: (s, t, depth) => {
        const angle = mix(from, to, mix(a, b, s)),
          r = radius + depth;
        return [r * cos(angle), mix(y0, y1, t), -r * sin(angle)];
      },
      seed: floor(random() * 2 ** 31),
      relief,
      fine,
      straight: {
        ...straight,
        start: !closed && first,
        end: !closed && last,
      },
      square: { start: first && square.start, end: last && square.end },
    }),
  );
  return shares.map((share) => mix(from, to, share));
}

/**
 * A straight upright course along X at a distance `z` from the axis, seen from the axis. It begins
 * with an outer corner and its upper edge is one; `standing`: its lower edge meets a carpet.
 */
export function lay_side(
  part,
  { x0, x1, z, y0, y1, lengths, seed, relief, standing },
) {
  const random = random_of(seed),
    length = x1 - x0,
    out = Math.sign(z);
  between(joints(length, lengths, random), (a, b, first, last) =>
    add_block(part, {
      length: (b - a) * length,
      height: y1 - y0,
      flip: out > 0,
      place: (s, t, depth) => [
        x0 + length * mix(a, b, s),
        mix(y0, y1, t),
        z + out * depth,
      ],
      seed: floor(random() * 2 ** 31),
      relief,
      straight: { end: last },
      square: { start: first, high: true, low: standing },
    }),
  );
}
