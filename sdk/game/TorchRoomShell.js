// The fixed parts of a torch room, worked out from its plan (`WorldLayouts.js`): stone floor,
// tiers, transport disk, carpet and wall, as plain arrays of numbers. The asset service writes them
// to a file and the UI draws them, both from here. All stone is laid in blocks (`TorchRoomMasonry.js`)
// before a smooth bed, which is what one sees in the joints ("mortar"). Pure: no rendering library, storage or network.
//
// Metres, Y up, the origin on the floor under the transport disk. The door is at +X (the plan's
// east); positive i is at -Z, on the left of whoever faces the door from the centre.
//
// How it holds together: every level of a room is one ring of carpet all the way round (the basin,
// or the walking path at the edge of a tier) with stone outside it. The west aisle is straight strips
// from one ring of carpet to the next, and climbs each riser. The east aisle, the way to the door, is
// level with the centre floor and cut through all tiers, between sides of stone. No carpet lies over another, and no
// stone under a carpet: two sheets so close would flicker through one another from afar. All
// that meets at a radius uses the same points there (`circle`), so there are no cracks.
//
// Design: Mike Hall (game/ideas/I-0015). Making: Claude Opus 5.6 (claude-opus-5-6).

import {
  MASONRY,
  add_beam,
  lay_course,
  lay_floor,
  lay_side,
  random_of,
} from "./TorchRoomMasonry.js";

export const TORCH_ROOM_SHELL = Object.freeze({
  wall_height: 12, // above the centre floor; the stone is to be black from `dark_height`
  dark_height: 10,
  segment: 0.15, // longest straight piece of a curve, seen from above
  row: 2, // greatest height of a row of the wall
  pile: 0.006, // the carpet above the stone
  // How far the lintel stands out of the wall over the opening, and at the least at its ends, where
  // the wall comes nearer; and how far the columns stand back under it.
  lintel_proud: 0.245,
  lintel_end_proud: 0.1,
  column_back: 0.045,
});

const { PI, abs, asin, ceil, cos, hypot, max, min, sin, sqrt } = Math;
const TURN = 2 * PI;
const START = PI / 2; // where every circle begins and ends: away from door and aisles
const EAST = TURN;
const WEST = PI;
const UP = () => [0, 1, 0];
const inward = (angle) => [-cos(angle), 0, sin(angle)];
const outward = (angle) => [cos(angle), 0, -sin(angle)];
const at = (radius, angle, y) => [radius * cos(angle), y, -radius * sin(angle)];

/** `count` steps from one number to another, both included. */
const steps = (from, to, count) =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** A layout's measures in metres; one level per ring, from the centre outward. */
function plan_of(layout) {
  const { plan, rings } = layout,
    m = (units) => units * plan.metres_per_unit,
    wall = m(plan.wall);
  return {
    wall,
    disk: m(plan.disk),
    door: {
      width: plan.door.width_m,
      height: plan.door.height_m,
      lintel: {
        length: plan.door.lintel_length_m,
        height: plan.door.lintel_height_m,
      },
      column: plan.door.column_width_m,
    },
    east: m(plan.aisle) / 2,
    west: plan.west_aisle ? m(plan.west_aisle_width) / 2 : 0,
    levels: rings.map((ring, i) => ({
      number: ring.number,
      y: ring.elevation_m,
      radius: m(ring.radius),
      inner: i ? m(ring.riser) : 0, // where the level begins: its riser
      carpet: i
        ? m(ring.walkway.radius + ring.walkway.width / 2)
        : m(plan.floor),
      outer: rings[i + 1] ? m(rings[i + 1].riser) : wall,
    })),
  };
}

/** What one stands on at a place: { y, surface: "disk" | "carpet" | "stone", level }, or null outside. */
export function torch_room_floor(layout, x, z, { pile } = TORCH_ROOM_SHELL) {
  const { wall, disk, east, west, levels } = plan_of(layout),
    radius = hypot(x, z);
  if (radius > wall) return null;
  const index = levels.findLastIndex(({ inner }) => radius >= inner),
    { y, carpet } = levels[index],
    aisle = x < 0 && index < levels.length - 1 ? west : 0;
  if (radius < disk) return { y: y + pile, surface: "disk", level: index };
  if (x > 0 && abs(z) < east)
    // the way to the door
    return { y: levels[0].y + pile, surface: "carpet", level: 0 };
  return radius <= carpet || abs(z) < aisle
    ? { y: y + pile, surface: "carpet", level: index }
    : { y, surface: "stone", level: index };
}

/** Collects the triangles of a part; faces are seen from the side they turn counterclockwise. */
function create_part(name) {
  const part = { name, positions: [], normals: [], uvs: [], indices: [] };
  const point = (place, normal, uv) => {
    part.positions.push(...place);
    part.normals.push(...normal);
    part.uvs.push(...uv);
    return part.positions.length / 3 - 1;
  };
  const flat = (radius, y) => (angle) => {
    const place = at(radius, angle, y);
    return point(place, UP(), [place[0], place[2]]);
  };
  return {
    part,
    /** A level ring between two circles, whose points need not correspond. */
    ring(y, r0, inner, r1, outer) {
      const a = inner.map(flat(r0, y)),
        b = outer.map(flat(r1, y));
      for (let i = 0, j = 0; i < a.length - 1 || j < b.length - 1;)
        if (
          i === a.length - 1 ||
          (j < b.length - 1 && outer[j + 1] <= inner[i + 1])
        )
          part.indices.push(a[i], b[j], b[++j]);
        else part.indices.push(a[i], b[j], a[++i]);
    },
    /** A level strip between two circles, point to point. */
    strip(y, r0, inner, r1, outer) {
      const a = inner.map(flat(r0, y)),
        b = outer.map(flat(r1, y));
      for (let i = 1; i < a.length; i++)
        part.indices.push(a[i - 1], b[i - 1], b[i], a[i - 1], b[i], a[i]);
    },
    disk(y, radius, angles) {
      const centre = point([0, y, 0], UP(), [0, 0]),
        rim = angles.map(flat(radius, y));
      for (let i = 1; i < rim.length; i++)
        part.indices.push(centre, rim[i - 1], rim[i]);
    },
    /** An upright face along a circle, seen from the centre or from outside; `skip` leaves cells out. */
    upright(radius, angles, heights, { out = false, skip } = {}) {
      const facing = out ? outward : inward,
        rows = heights.map((y) =>
          angles.map((angle) =>
            point(at(radius, angle, y), facing(angle), [radius * angle, y]),
          ),
        );
      for (let row = 1; row < rows.length; row++)
        for (let i = 1; i < angles.length; i++) {
          if (skip?.(angles[i - 1], angles[i], heights[row - 1])) continue;
          const [a0, b0] = [rows[row - 1][i - 1], rows[row - 1][i]],
            [a1, b1] = [rows[row][i - 1], rows[row][i]];
          part.indices.push(
            ...(out ? [a0, b0, b1, a0, b1, a1] : [a0, a1, b1, a0, b1, b0]),
          );
        }
    },
    /** An upright face over the straight line between two places, seen from its right. */
    side([x0, , z0], [x1, , z1], y0, y1) {
      const length = hypot(x1 - x0, z1 - z0),
        normal = [-(z1 - z0) / length, 0, (x1 - x0) / length],
        [a, b, c, d] = [
          [[x0, y0, z0], 0],
          [[x1, y0, z1], length],
          [[x1, y1, z1], length],
          [[x0, y1, z0], 0],
        ].map(([place, u]) => point(place, normal, [u, place[1]]));
      part.indices.push(a, b, c, a, c, d);
    },
  };
}

/**
 * { parts, measures } of one of WORLD_LAYOUTS. A part is { name, positions, normals, uvs, indices };
 * uvs are in metres. Stone parts have `colors` too: how light each point is, red, green and blue.
 * Parts: "floor", "tier-<number>" for each ring above it, "disk", "carpet", "carpet-edge" (its cut
 * edges), "wall", which has the doorway cut out and is open at the top, "mortar", "frame", the two
 * columns and the wide lintel that make the doorway a pi, and "doorway", the dark in it. `measures.torches` says where
 * the eight torches of the arc are fixed: position, `turn` about Y and then `tilt` about their own Z, `scale` to the wall torch of the library
 * (radians), for a torch whose wall is z = 0 and whose front is +Z. Stone stands
 * nowhere above the measures of the plan: a block's face lies up to some millimetres behind them.
 */
export function torch_room_shell(layout, options = {}) {
  const settings = { ...TORCH_ROOM_SHELL, ...options },
    { segment, pile, wall_height } = settings,
    { bed } = MASONRY,
    plan = plan_of(layout),
    { wall, disk, door, levels } = plan,
    last = levels.length - 1;

  // Lines along the aisles, as distances from the axis. The door's edges are among the eastern ones.
  const half = door.width / 2,
    across = steps(-half, half, ceil(door.width / segment)),
    aisles = [
      {
        middle: EAST,
        half: plan.east,
        lines: [-plan.east, ...across, plan.east],
      },
      {
        middle: WEST,
        half: plan.west,
        lines: steps(-plan.west, plan.west, ceil((2 * plan.west) / segment)),
      },
    ].filter((aisle) => aisle.half);
  const [east, west] = aisles;
  const lines_at = (aisle, radius) =>
    aisle.lines.map((line) => aisle.middle + asin(line / radius));

  /** The points of a circle: evenly round, but at the aisles where their lines cross it. */
  const circles = new Map();
  const circle = (radius) => {
    if (circles.has(radius)) return circles.get(radius);
    const count = ceil((TURN * radius) / segment),
      own = aisles.map((aisle) => lines_at(aisle, radius)),
      margin = TURN / count / 3,
      angles = steps(START, START + TURN, count).filter((angle) =>
        own.every(
          (lines) => angle < lines[0] - margin || angle > lines.at(-1) + margin,
        ),
      );
    const all = [...angles, ...own.flat()].sort((a, b) => a - b);
    circles.set(radius, all);
    return all;
  };
  const crosses = (radius, some) => {
    const spans = some.map((aisle) => {
      const lines = lines_at(aisle, radius);
      return [lines[0], lines.at(-1)];
    });
    return (a, b) =>
      spans.some(([from, to]) => (a + b) / 2 > from && (a + b) / 2 < to);
  };

  const carpet = create_part("carpet"),
    edge = create_part("carpet-edge"),
    plate = create_part("disk"),
    mortar = create_part("mortar"),
    stone = levels.map(({ number }, i) =>
      create_part(i ? `tier-${number}` : "floor"),
    );
  for (const { part } of stone) part.colors = [];
  let laid = 0;
  const seed = () => layout.world * 1000 + laid++;
  /** The arcs beside these aisles, as { from, to }, each the angle at a radius; `door`: which end
   * of it is at the way to the door. */
  const beside = (some) => {
    const side = (aisle, sign) => (radius) =>
      aisle.middle + sign * asin(aisle.half / radius);
    return some.length === 2
      ? [
          { from: side(west, 1), to: side(east, -1), door: { end: true } },
          {
            from: side(east, 1),
            to: (radius) => side(west, -1)(radius) + TURN,
            door: { start: true },
          },
        ]
      : [
          {
            from: side(east, 1),
            to: (radius) => side(east, -1)(radius) + TURN,
            door: { start: true, end: true },
          },
        ];
  };

  /** The points of a circle between these aisles: the k-th stretch, counted from where it begins. */
  const stretch = (radius, some, k) => {
    const lines = some
        .map((aisle) => lines_at(aisle, radius))
        .sort((a, b) => a[0] - b[0]),
      from = k ? lines[k - 1].at(-1) : START,
      to = k < lines.length ? lines[k][0] : START + TURN;
    return circle(radius).filter(
      (angle) => angle > from - 1e-9 && angle < to + 1e-9,
    );
  };
  const round = steps(START, START + TURN, ceil((TURN * disk) / segment));
  plate.disk(levels[0].y + pile, disk, round);
  levels.forEach((level, i) => {
    const { y, outer } = level,
      top = y + pile,
      rim = circle(level.carpet),
      on = i < last ? aisles : [east]; // the aisles that go on outward from here
    // Stone beside the aisles, not under them.
    for (let k = 0; k <= on.length; k++)
      mortar.ring(
        y - bed,
        level.carpet,
        stretch(level.carpet, on, k),
        outer + bed,
        stretch(outer + bed, on, k),
      );
    for (const { from, to, door: square } of beside(on))
      lay_floor(stone[i].part, {
        y,
        inner: level.carpet,
        outer,
        from,
        to,
        seed: seed(),
        square: i ? square : {},
      });
    if (i) {
      const below = levels[i - 1].y,
        [low, high] = [
          lines_at(east, level.inner),
          lines_at(east, level.carpet),
        ];
      mortar.upright(
        level.inner + bed,
        circle(level.inner + bed),
        [below - bed, y],
        { skip: crosses(level.inner + bed, aisles) },
      );
      for (const { from, to, door: square } of beside(aisles))
        lay_course(stone[i].part, {
          radius: level.inner,
          from: from(level.inner),
          to: to(level.inner),
          y0: below,
          y1: y - 0.8 * bed, // under the edge of the carpet, clear of its underside
          lengths: MASONRY.riser_lengths,
          seed: seed(),
          relief: 0.008,
          square,
        });
      // The path in front of the pedestals ends on either side of the way to the door.
      for (const k of [0, 1])
        carpet.ring(
          top,
          level.inner,
          stretch(level.inner, [east], k),
          level.carpet,
          stretch(level.carpet, [east], k),
        );
      edge.upright(level.inner, circle(level.inner), [y - bed, top], {
        skip: crosses(level.inner, aisles),
      });
      edge.side(
        at(level.carpet, high[0], y),
        at(level.inner, low[0], y),
        y - bed,
        top,
      );
      edge.side(
        at(level.inner, low.at(-1), y),
        at(level.carpet, high.at(-1), y),
        y - bed,
        top,
      );
      // The sides of that way: one course for each tier, from its riser to the wall.
      const along = (radius, z) => sqrt(radius * radius - z * z);
      for (const out of [1, -1]) {
        const z = out * east.half,
          back = out * (east.half + bed),
          ends = [
            [along(outer + bed, back), 0, back],
            [along(level.inner + bed, back), 0, back],
          ];
        if (out < 0) ends.reverse();
        mortar.side(...ends, levels[0].y - bed, y - 0.004);
        lay_side(stone[i].part, {
          x0: along(level.inner, z),
          x1: along(wall, z),
          z,
          y0: below,
          y1: y,
          lengths: MASONRY.riser_lengths,
          seed: seed(),
          relief: 0.008,
          standing: i === 1,
        });
      }
    } else carpet.ring(top, disk, round, level.carpet, rim);
    edge.upright(level.carpet, rim, [y - bed, top], {
      out: true,
      skip: crosses(level.carpet, on),
    });

    // The way to the door is one strip on the centre floor. The west aisle goes on from every level but
    // the last.
    for (const aisle of i ? on.filter((one) => one === west) : on) {
      const last_strip = aisle === east,
        from = lines_at(aisle, level.carpet),
        end = last_strip ? wall : outer - pile,
        to = lines_at(aisle, end);
      carpet.strip(top, level.carpet, from, end, to);
      edge.side(at(level.carpet, from[0], y), at(end, to[0], y), y - bed, top);
      edge.side(
        at(end, to.at(-1), y),
        at(level.carpet, from.at(-1), y),
        y - bed,
        top,
      );
      if (last_strip) {
        edge.upright(end, to, [y - bed, top], { out: true });
        continue;
      }
      // Up the riser, one pile in front of the stone, and over its edge onto the next level.
      const next = levels[i + 1].y,
        over = lines_at(aisle, outer),
        deep = lines_at(aisle, outer + bed);
      carpet.upright(end, to, [top, next + pile]);
      carpet.strip(next + pile, end, to, outer, over);
      edge.side(
        at(end, to[0], y),
        at(outer + bed, deep[0], y),
        y - bed,
        next + pile,
      );
      edge.side(
        at(outer + bed, deep.at(-1), y),
        at(end, to.at(-1), y),
        y - bed,
        next + pile,
      );
    }
  });

  // The wall stands on the centre floor, as the door does; outside the way to it the tiers hide its foot.
  const foot = levels[0].y,
    lintel = foot + door.height,
    dark = Math.min(settings.dark_height, wall_height),
    rows = (from, to) =>
      steps(from, to, max(1, ceil((to - from) / settings.row))),
    face = create_part("wall"),
    opening = (radius) => asin(half / radius);
  mortar.upright(
    wall + bed,
    circle(wall + bed),
    [
      foot - bed,
      foot,
      ...rows(lintel, dark),
      // A row at the height where the stone is black, so that its colour can be told by the rows.
      ...rows(dark, wall_height).slice(1),
    ],
    {
      skip: (a, b, y) =>
        y >= foot &&
        y < lintel &&
        abs((a + b) / 2 - EAST) < opening(wall + bed),
    },
  );
  // Courses up to where nothing is seen any more. Those beside the door end at it; the first above
  // it begins with a long block that spans it.
  face.part.colors = [];
  const { course } = MASONRY,
    beside_door = ceil(door.height / course - 1e-6),
    span = door.width + 0.8,
    random = random_of(seed());
  let before = [];
  /** Where a course begins: over the middle of a block below. */
  const past_joint = () => {
    const k = Math.floor(random() * (before.length - 1));
    return before[k] + (before[k + 1] - before[k]) * (0.35 + 0.3 * random());
  };
  for (let i = 0; foot + i * course < dark; i++) {
    const closed = i >= beside_door,
      from = !closed
        ? EAST + opening(wall)
        : i === beside_door
          ? EAST - span / 2 / wall
          : past_joint(),
      to = closed ? from + TURN : EAST - opening(wall) + TURN;
    before = lay_course(face.part, {
      radius: wall,
      from,
      to,
      y0: foot + i * course,
      y1: foot + (i + 1) * course,
      lengths: MASONRY.wall_lengths,
      seed: seed(),
      relief: 0.02,
      others: before.map(
        (angle) => ((((angle - from) % TURN) + TURN) % TURN) / (to - from),
      ),
      closed,
      opening: i === beside_door ? span : undefined,
      fine: i < 7,
    });
  }

  // The door is lower than the last course beside it: a stone cut to fit fills the rest.
  const rest = foot + beside_door * course;
  if (rest - lintel > 0.02)
    lay_course(face.part, {
      radius: wall,
      from: EAST - opening(wall),
      to: EAST + opening(wall),
      y0: lintel,
      y1: rest,
      lengths: [2 * half],
      seed: seed(),
      relief: 0.02,
      straight: { low: true },
    });

  // The doorway stands before the wall and reaches into it, since the wall curves away behind it.
  const frame = create_part("frame"),
    doorway = create_part("doorway"),
    at_door = sqrt(wall * wall - half * half),
    back = wall + 0.05,
    { lintel: beam, column } = door,
    lintel_face = min(
      at_door - settings.lintel_proud,
      sqrt(wall * wall - (beam.length / 2) ** 2) - settings.lintel_end_proud,
    );
  frame.part.colors = [];
  const stone_of = (from, to, width, face_at) =>
    add_beam(frame.part, {
      from,
      to,
      width,
      place: (across, y, depth) => [face_at + depth, foot + y, across],
      deep: back - face_at,
      seed: seed(),
    });
  for (const side of [-1, 1]) {
    const across = side * (half + column / 2);
    stone_of(
      [across, 0],
      [across, door.height + 0.03],
      column,
      lintel_face + settings.column_back,
    );
  }
  stone_of(
    [-beam.length / 2, door.height + beam.height / 2],
    [beam.length / 2, door.height + beam.height / 2],
    beam.height,
    lintel_face,
  );
  doorway.side(
    [back - 0.01, 0, -half - 0.02],
    [back - 0.01, 0, half + 0.02],
    foot,
    lintel + 0.02,
  );

  const torches = layout.plan.torches.map(
    ({ number, angle, height_m, tilt }) => {
      const theta = (angle * PI) / 180,
        // Blocks lie some millimetres behind the wall's measure: the plate goes in a little.
        position = at(wall + 0.01, theta, height_m);
      return {
        number,
        position,
        turn: Math.atan2(-position[0], -position[2]),
        tilt: (tilt * PI) / 180,
        scale: layout.plan.torch_scale,
      };
    },
  );

  const emblems = layout.rings.flatMap((ring, i) =>
    ring.emblems.map(({ code, angle }) => {
      const [x, , z] = at(levels[i].radius, (angle * PI) / 180, 0),
        { y, surface } = torch_room_floor(layout, x, z, settings);
      // `turn`: about Y, for what faces +Z when it is not turned, to face the centre.
      return { code, position: [x, y, z], turn: Math.atan2(-x, -z), surface };
    }),
  );
  return {
    parts: [...stone, plate, carpet, edge, face, mortar, frame, doorway].map(
      ({ part }) => part,
    ),
    measures: {
      emblems,
      torches,
      door: {
        width: door.width,
        height: door.height,
        // The middle of the threshold, on the straight line between the edges of the opening.
        position: [at_door, foot, 0],
        lintel: door.lintel,
        column: door.column,
      },
      wall: {
        radius: wall,
        foot,
        height: wall_height,
        dark_height: settings.dark_height,
      },
      aisles: { east: 2 * east.half, west: west ? 2 * west.half : 0 },
    },
  };
}
