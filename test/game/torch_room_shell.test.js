import assert from "node:assert/strict";
import test from "node:test";
import {
  TORCH_ROOM_SHELL,
  torch_room_floor,
  torch_room_shell,
} from "@fracto/sdk/game/TorchRoomShell.js";
import {
  MASONRY,
  joints,
  random_of,
} from "@fracto/sdk/game/TorchRoomMasonry.js";
import { WORLD_LAYOUTS } from "@fracto/sdk/game/WorldLayouts.js";

const rooms = WORLD_LAYOUTS.map((layout) => ({
  layout,
  ...torch_room_shell(layout),
}));
const room = (world) => rooms.find(({ layout }) => layout.world === world);
const part = ({ parts }, name) => parts.find((one) => one.name === name);
const each_room = (check) => {
  for (const one of rooms) check(one, `torch room ${one.layout.world}`);
};
const { hypot } = Math;
const near = (a, b, message, slack = 1e-9) =>
  assert.ok(Math.abs(a - b) <= slack, `${message}: ${a} is not ${b}`);
const minus = (a, b) => a.map((value, i) => value - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Every triangle: { name, corners, normals }. */
const triangles = ({ parts }) =>
  parts.flatMap(({ name, positions, normals, indices }) =>
    Array.from({ length: indices.length / 3 }, (_, i) => {
      const corners = indices.slice(3 * i, 3 * i + 3),
        of = (list) => corners.map((k) => list.slice(3 * k, 3 * k + 3));
      return { name, corners: of(positions), normals: of(normals) };
    }),
  );

/** Distance along a ray to a triangle seen from its front, or null. */
function hit(from, way, [a, b, c]) {
  const ab = minus(b, a),
    ac = minus(c, a),
    p = cross(way, ac),
    det = dot(ab, p);
  if (det < 1e-12) return null;
  const s = minus(from, a),
    u = dot(s, p) / det,
    q = cross(s, ab),
    v = dot(way, q) / det;
  if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) return null;
  const distance = dot(ac, q) / det;
  return distance > 0 ? distance : null;
}

/**
 * Triangles by the cells their bounds touch, so that a ray looks at few of them. `cells(corner)` gives
 * a corner's two coordinates in cells.
 */
function by_cell(list, cells) {
  const map = new Map();
  for (const one of list) {
    const places = one.corners.map(cells),
      range = [0, 1].map((k) => {
        const values = places.map((place) => place[k]);
        return [
          Math.floor(Math.min(...values) - 1e-6),
          Math.floor(Math.max(...values) + 1e-6),
        ];
      });
    for (let i = range[0][0]; i <= range[0][1]; i++)
      for (let j = range[1][0]; j <= range[1][1]; j++) {
        const key = `${i},${j}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(one);
      }
  }
  return (place) => map.get(cells(place).map(Math.floor).join()) ?? [];
}
const from_above = ([x, , z]) => [x / 0.2, z / 0.2];
const STONE = /^(floor|tier-|wall|frame)/;
const IN_DOORWAY = /^(frame|doorway)$/;
const IN_JOINTS = MASONRY.bed + 0.005; // how far below its measure stone may lie

/** Numbers from 0 to 1, the same in every run. */
function numbers(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

test("all eight rooms come out as sound triangles, within 205,000", () => {
  assert.equal(rooms.length, 8);
  each_room(({ parts }, where) => {
    let count = 0;
    for (const { name, positions, normals, uvs, indices } of parts) {
      const points = positions.length / 3;
      assert.ok(points > 0 && indices.length > 0, `${where} ${name}`);
      assert.ok(
        [...positions, ...normals, ...uvs].every(Number.isFinite),
        `${where} ${name}`,
      );
      assert.equal(normals.length, positions.length);
      assert.equal(uvs.length, 2 * points);
      assert.ok(
        indices.every((i) => Number.isInteger(i) && i >= 0 && i < points),
      );
      count += indices.length / 3;
    }
    assert.ok(count < 205000, `${where}: ${count} triangles`);
    for (const { name, corners, normals } of triangles({ parts })) {
      const face = cross(
          minus(corners[1], corners[0]),
          minus(corners[2], corners[0]),
        ),
        size = hypot(...face);
      assert.ok(size / 2 > 1e-9, `${where} ${name}: no area at ${corners[0]}`);
      for (const normal of normals) {
        near(hypot(...normal), 1, `${where} ${name} normal`);
        // Rounded edges share their normals; everything else is flat or gently curved.
        assert.ok(
          dot(face, normal) / size > (STONE.test(name) ? 0.05 : 0.99),
          `${where} ${name}: turned the wrong way`,
        );
      }
    }
  });
});

test("the parts are the plan's: one tier per raised ring, a west aisle only behind an outer ring", () => {
  each_room(({ layout, parts, measures }, where) => {
    const raised = layout.rings.slice(1).map(({ number }) => `tier-${number}`);
    assert.deepEqual(
      parts.map(({ name }) => name),
      [
        "floor",
        ...raised,
        "disk",
        "carpet",
        "carpet-edge",
        "wall",
        "mortar",
        "frame",
        "doorway",
      ],
      where,
    );
    assert.equal(measures.aisles.west > 0, raised.length > 0, where);
    layout.rings.forEach((ring, i) => {
      const { positions } = part(
          { parts },
          i ? `tier-${ring.number}` : "floor",
        ),
        heights = positions.filter((_, k) => k % 3 === 1);
      // Stone reaches the plan's height within its relief, and never stands above it.
      const top = heights.reduce((a, b) => Math.max(a, b));
      assert.ok(
        top <= ring.elevation_m && top > ring.elevation_m - 0.006,
        `${where} ring ${ring.number}: ${top}`,
      );
    });
  });
});

test("seen from above there is no hole: everywhere lies what the plan says, at its height", () => {
  const next = numbers(9);
  each_room((one, where) => {
    const { measures } = one,
      at = by_cell(
        triangles(one).filter(
          ({ name, corners: [a, b, c] }) =>
            !IN_DOORWAY.test(name) &&
            cross(minus(b, a), minus(c, a))[1] > 1e-12,
        ),
        from_above,
      ),
      seen = { stone: 0, mortar: 0 },
      edge = measures.wall.radius - 0.004; // the wall is a polygon, a little inside its circle
    for (let i = 0; i < 1500; i++) {
      // Every third point close to the axis, where the aisles meet the rings, and as many about the stairs.
      const angle =
          i % 3
            ? 2 * Math.PI * next()
            : Math.PI * (i % 2) + (next() - 0.5) * 0.2,
        radius = edge * Math.sqrt(next()),
        about = i % 3 === 1 && radius > 1.4,
        z = about
          ? (i % 2 ? 1 : -1) * (0.55 + 0.65 * next())
          : radius * Math.sin(angle),
        x = about ? Math.sqrt(radius ** 2 - z ** 2) : radius * Math.cos(angle),
        hits = at([x, 0, z])
          .map(({ name, corners }) => ({
            name,
            far: hit([x, 5, z], [0, -1, 0], corners),
          }))
          .filter(({ far }) => far !== null)
          .sort((a, b) => a.far - b.far);
      assert.ok(hits.length, `${where}: a hole at ${x}, ${z}`);
      if (hits[0].name === "mortar") seen.mortar++;
      else if (STONE.test(hits[0].name)) seen.stone++;
      // Beside an edge the straight pieces of a curve may give the neighbour's answer.
      const around = [0, 0.007, -0.007].flatMap((dx) =>
        [0, 0.007, -0.007].map((dz) =>
          torch_room_floor(one.layout, x + dx, z + dz),
        ),
      );
      assert.ok(
        around.some(
          (expected) =>
            expected &&
            (expected.surface === "stone"
              ? /^(floor|tier-|mortar)/.test(hits[0].name) &&
                5 - hits[0].far < expected.y &&
                5 - hits[0].far > expected.y - IN_JOINTS
              : hits[0].name === expected.surface &&
                Math.abs(5 - hits[0].far - expected.y) < 1e-6),
        ),
        `${where}: ${hits[0].name} at ${x}, ${z}`,
      );
      // Nothing lies close under a carpet, to flicker through it.
      if (["carpet", "disk"].includes(hits[0].name) && hits.length > 1)
        assert.ok(
          hits[1].far - hits[0].far > 0.02 ||
            around.some((other) => other?.surface !== around[0]?.surface),
          `${where}: ${hits[1].name} under the carpet at ${x}, ${z}`,
        );
    }
    // The blocks face up: the bed is seen in the joints only.
    assert.ok(
      seen.mortar < 0.15 * seen.stone,
      `${where}: ${JSON.stringify(seen)}`,
    );
  });
});

test("each riser is one step up, carpeted across the west aisle, open to the door and bare stone beside them", () => {
  each_room((one, where) => {
    const all = triangles(one).filter(
        ({ name, corners }) =>
          /^(carpet|tier-|mortar)/.test(name) &&
          corners.some(([, , z]) => Math.abs(z) < 1.7),
      ),
      { rings, plan } = one.layout;
    rings.slice(1).forEach((ring, i) => {
      const radius = ring.riser * plan.metres_per_unit,
        below = rings[i].elevation_m;
      near(
        ring.elevation_m - below,
        plan.riser_m,
        `${where} ring ${ring.number}`,
      );
      for (const [side, width] of [
        [1, one.measures.aisles.east + 2 * i * (plan.stair_tread_m ?? 0)], // its stairs as well
        [-1, one.measures.aisles.west],
      ])
        for (const share of [-1.1, -0.97, -0.5, 0.01, 0.5, 0.97, 1.1])
          for (const up of [0.05, 0.5, 0.6]) {
            const from = [
                side * (radius - 0.3),
                below + 0.007 + up * (plan.riser_m - 0.007),
                (share * width) / 2,
              ],
              [first] = all
                .map(({ name, corners }) => ({
                  name,
                  far: hit(from, [side, 0, 0], corners),
                }))
                .filter(({ far }) => far !== null && far < 0.9)
                .sort((a, b) => a.far - b.far);
            assert.equal(
              first?.name,
              Math.abs(share) < 1
                ? side < 0
                  ? "carpet"
                  : undefined // the way to the door goes through
                : first?.name === "mortar" ||
                    (up > 0.9 && first?.name === "carpet-edge")
                  ? first.name // a joint, or the edge of the carpet that lies on the step
                  : `tier-${ring.number}`,
              `${where} ${share}`,
            );
            if (first) assert.ok(first.far < 0.3 + IN_JOINTS + 0.01, where);
          }
    });
  });
});

test("the way to the door is level; paths come down to it by carpeted steps, and between them its sides are as high as the tiers", () => {
  each_room((one, where) => {
    const { layout, measures } = one,
      half = measures.aisles.east / 2,
      sides = triangles(one).filter(
        ({ name, corners }) =>
          !IN_DOORWAY.test(name) &&
          corners.every(
            ([x, y, z]) =>
              x > 0 && y > -MASONRY.bed - 0.001 && Math.abs(z) < half + 1,
          ),
      );
    assert.equal(measures.door.position[1], 0, where);
    for (let x = 0.7; x < measures.door.position[0]; x += 0.1) {
      assert.deepEqual(torch_room_floor(layout, x, 0), {
        y: TORCH_ROOM_SHELL.pile,
        surface: "carpet",
        level: 0,
      });
      const tier = torch_room_floor(layout, x, half + 0.05),
        next = torch_room_floor(layout, x + 0.05, half + 0.05),
        before = torch_room_floor(layout, x - 0.05, half + 0.05);
      if (
        !next ||
        [next, before].some(
          ({ level, surface }) =>
            level !== tier.level || surface !== tier.surface,
        )
      )
        continue;
      const level = layout.rings.findLastIndex(
          ({ riser }) =>
            hypot(x, half + 0.05) > (riser ?? 0) * layout.plan.metres_per_unit,
        ),
        height = layout.rings[level].elevation_m,
        on_path = level > 0 && tier.surface === "carpet";
      for (const out of [1, -1])
        for (const y of [0.03, 0.08, 0.12, 0.17, 0.22, 0.28, 0.4]) {
          const far = sides
            .map(({ corners }) => hit([x, y, 0], [0, 0, out], corners))
            .filter(
              (distance) =>
                distance !== null && (on_path || distance < half + 0.1),
            );
          if (on_path && (y < 0.1 || y < height)) {
            // The riser that is as high as this: each one a tread behind the one below.
            const back = Math.ceil(y / layout.plan.riser_m - 1e-9) - 1;
            near(
              Math.min(...far),
              half + back * layout.plan.stair_tread_m - TORCH_ROOM_SHELL.pile,
              `${where} at ${x}, ${y}`,
              1e-3,
            );
            continue;
          }
          assert.equal(far.length > 0, y < height, `${where} at ${x}, ${y}`);
          if (far.length)
            assert.ok(
              Math.min(...far) > half - 1e-6 &&
                Math.min(...far) < half + IN_JOINTS,
              `${where} at ${x}, ${y}: ${Math.min(...far)}`,
            );
        }
    }
  });
});

test("the wall is closed all round, but for the doorway, as wide and high as planned", () => {
  const next = numbers(5);
  each_room((one, where) => {
    const { foot, height, radius } = one.measures.wall,
      { door } = one.layout.plan,
      // By direction, in cells of 3 degrees, and height; the circle is cut open at the west.
      at = by_cell(
        triangles(one).filter(
          ({ name, corners }) =>
            ["wall", "mortar"].includes(name) &&
            corners.every(([x, , z]) => hypot(x, z) > radius - 0.01) &&
            Math.max(...corners.map(([, y]) => y)) > foot + 1e-6,
        ),
        ([x, y, z]) => [(Math.atan2(z, x) * 60) / Math.PI, y / 0.5],
      ),
      /** How far out the wall is met in a direction at a height, or null. */
      met = (way, y) => {
        const far = at([way[0], y, way[2]])
          .map(({ corners }) => hit([0, y, 0], way, corners))
          .filter((one) => one !== null);
        return far.length ? Math.min(...far) : null;
      },
      toward = (z) => [Math.sqrt(1 - (z / radius) ** 2), 0, z / radius],
      closed = (z, y) => met(toward(z), y) !== null;
    let deep = 0;
    for (let i = 0; i < 1500; i++) {
      const angle = 2 * Math.PI * next(),
        y = foot + (height - foot) * (0.001 + 0.998 * next()),
        way = [Math.cos(angle), 0, Math.sin(angle)],
        z = radius * way[2],
        open =
          way[0] > 0 &&
          Math.abs(z) < door.width_m / 2 &&
          y < foot + door.height_m;
      if (
        Math.abs(Math.abs(z) - door.width_m / 2) < 0.02 ||
        Math.abs(angle - Math.PI) < 0.1
      )
        continue;
      const far = met(way, y);
      assert.equal(far === null, open, `${where} at ${angle}, ${y}`);
      if (far > radius + MASONRY.bed - 0.004 && y < 9.9) deep++;
      // Never nearer than planned, but for the straight pieces of the curve.
      if (far !== null)
        assert.ok(
          far > radius - 0.003 && far < radius + IN_JOINTS,
          `${where}: ${far}`,
        );
    }
    // Blocks up to the dark, and the bed seen in their joints only.
    assert.ok(deep < 150, `${where}: ${deep}`);
    // The bed of the joints, a little farther out, shows some millimetres inside the opening.
    const inside = door.width_m / 2 - 0.007;
    for (const side of [1, -1]) {
      assert.equal(closed(side * inside, foot + 0.01), false, where);
      assert.equal(
        closed(side * inside, foot + door.height_m - 0.002),
        false,
        where,
      );
      assert.equal(closed(side * (inside + 0.014), foot + 0.01), true, where);
      assert.equal(
        closed(side * inside, foot + door.height_m + 0.002),
        true,
        where,
      );
    }
    assert.equal(height, TORCH_ROOM_SHELL.wall_height);
  });
});

test("every emblem stands at the height of its ring and is turned to the centre", () => {
  each_room(({ layout, measures }, where) => {
    const placed = new Map(
      measures.emblems.map((emblem) => [emblem.code, emblem]),
    );
    assert.equal(
      placed.size,
      layout.rings.flatMap(({ emblems }) => emblems).length,
      where,
    );
    layout.rings.forEach((ring, i) => {
      for (const { code, angle } of ring.emblems) {
        const { position, turn, surface } = placed.get(code),
          [x, y, z] = position,
          // One alone on the axis stands on the west aisle, which ends before the outermost ring.
          on_aisle = Math.abs(angle) === 180 && i < layout.rings.length - 1;
        assert.equal(surface, on_aisle ? "carpet" : "stone", code);
        near(
          y,
          ring.elevation_m + (on_aisle ? TORCH_ROOM_SHELL.pile : 0),
          code,
        );
        const radius = hypot(x, z);
        near(radius, ring.radius * layout.plan.metres_per_unit, code);
        near(Math.sin(turn), -x / radius, code);
        near(Math.cos(turn), -z / radius, code);
      }
    });
  });
});

test("positive i is at -Z, on the left of who faces the door", () => {
  const { measures } = room(5),
    [above, below] = ["W5-N1a", "W5-N1b"].map(
      (code) =>
        measures.emblems.find((emblem) => emblem.code === code).position,
    );
  assert.ok(above[0] > 0 && above[2] < 0);
  near(below[0], above[0], "x");
  near(below[2], -above[2], "z");
  assert.ok(measures.door.position[0] > 0);
});

test("outside the wall there is no floor", () => {
  const { layout, measures } = room(9);
  assert.equal(torch_room_floor(layout, measures.wall.radius + 0.01, 0), null);
  assert.deepEqual(torch_room_floor(layout, 0, 0), {
    y: 0.006,
    surface: "disk",
    level: 0,
  });
});

test("no two blocks are alike in shape, shade or piece of the grain, and a room is always the same", () => {
  const { layout } = room(9);
  assert.deepEqual(torch_room_shell(layout).parts, room(9).parts);
  each_room(({ parts }, where) => {
    const stones = parts.filter(({ colors }) => colors);
    assert.ok(stones.length > 1);
    const seen = new Set();
    let blocks = 0;
    for (const { positions, uvs, colors } of stones) {
      assert.equal(colors.length, positions.length);
      assert.ok(colors.every((value) => value >= 0 && value <= 1));
      // A new block begins where the grain jumps.
      for (let k = 0; k < uvs.length / 2; k++) {
        if (
          k &&
          hypot(uvs[2 * k] - uvs[2 * k - 2], uvs[2 * k + 1] - uvs[2 * k - 1]) <
            2.1
        )
          continue;
        blocks++;
        seen.add(
          [
            ...uvs.slice(2 * k, 2 * k + 4),
            ...colors.slice(3 * k, 3 * k + 6),
          ].join(),
        );
      }
    }
    assert.ok(blocks > 100, where);
    assert.equal(seen.size, blocks, where);
  });
});

test("joints keep away from those of the row before", () => {
  const random = random_of(3);
  let others = [];
  for (let i = 0; i < 20; i++) {
    const shares = joints(30, MASONRY.wall_lengths, random, others, {
      closed: true,
    });
    assert.equal(shares[0], 0);
    assert.equal(shares.at(-1), 1);
    for (const a of shares.slice(1))
      for (const b of others) {
        const d = Math.abs(a - b);
        assert.ok(Math.min(d, 1 - d) * 30 > 0.02, `${a} over ${b}`);
      }
    // The next row begins over the middle of a block.
    const shift = 1 - shares[1] / 2;
    others = shares.slice(1).map((share) => (share + shift) % 1);
  }
});

test("the doorway is a pi for docents: a golden opening, two columns and a wide lintel", () => {
  const PHI = (1 + Math.sqrt(5)) / 2;
  each_room((one, where) => {
    const { positions } = part(one, "frame"),
      { radius } = one.measures.wall,
      { width, height, lintel, column, position } = one.measures.door,
      points = Array.from({ length: positions.length / 3 }, (_, i) =>
        positions.slice(3 * i, 3 * i + 3),
      ),
      half = lintel.length / 2;
    // The tallest is 1.37 m (game/characters/docents/archetype.json).
    assert.ok(height > 1.37 * 1.15 && height < 1.37 * 1.25, where);
    near(height / width, PHI, `${where}: opening`, 1e-3);
    near(lintel.length / height, PHI, `${where}: lintel`, 1e-3);
    near(column / lintel.height, PHI, `${where}: column`, 1e-2);
    for (const [x, y, z] of points) {
      assert.ok(
        !(Math.abs(z) < width / 2 - 1e-9 && y < height - 1e-9),
        `${where}: in the way`,
      );
      assert.ok(Math.abs(z) < half + 1e-9);
      assert.ok(y > -1e-9 && y < height + lintel.height + 1e-9);
      assert.ok(x > position[0] - 0.5 && x < radius + 0.06);
      // The lintel reaches past the columns by more than their width.
      if (y < height - 0.01)
        assert.ok(Math.abs(z) < half - column + 1e-9, where);
    }
    // Even at the ends of the lintel, where the wall comes nearest, the stone stands out of it.
    const front = Math.min(
      ...points.filter(([, , z]) => Math.abs(z) > half - 0.03).map(([x]) => x),
    );
    assert.ok(Math.sqrt(radius ** 2 - half ** 2) - front > 0.09, where);
    // Its stones show their faces to the room.
    const stones = triangles({ parts: [part(one, "frame")] });
    for (const [across, y] of [
      [-width / 2 - 0.05, height / 2],
      [width / 2 + 0.05, height / 2],
      [0, height + lintel.height / 2],
    ]) {
      const far = stones
        .map(({ corners }) => hit([0, y, across], [1, 0, 0], corners))
        .filter((distance) => distance !== null);
      assert.ok(far.length && Math.min(...far) < position[0] - 0.15, where);
    }
    // Whoever looks through the door from the centre sees the dark in it.
    const dark = triangles({ parts: [part(one, "doorway")] });
    for (const z of [-0.35, 0, 0.35])
      for (const y of [0.1, 1, 1.6])
        assert.ok(
          dark.some(({ corners }) => hit([0, y, z], [1, 0, 0], corners)),
          where,
        );
  });
});

test("eight torches fan out over the lintel on the wall, 1 on the left of who faces the door", () => {
  each_room(({ measures }, where) => {
    const { torches, door, wall } = measures;
    assert.deepEqual(
      torches.map(({ number }) => number),
      [1, 3, 5, 7, 9, 11, 13, 15],
    );
    torches.forEach(({ position: [x, y, z], turn, tilt }, i) => {
      const other = torches[7 - i];
      near(hypot(x, z), wall.radius + 0.01, where);
      near(z, -other.position[2], where);
      near(y, other.position[1], where);
      near(tilt, -other.tilt, where);
      // The ends of the arch are beside the lintel, all the others above it, each higher than the one before.
      if (i && i < 4) assert.ok(y - torches[i - 1].position[1] > 0.05, where);
      const over = y - door.height;
      if (i % 7) assert.ok(over > door.lintel.height, where);
      else assert.ok(over > 0 && over < door.lintel.height, where);
      // The front faces the centre; tilted, the top goes away from the middle.
      near(Math.sin(turn), -x / hypot(x, z), where);
      assert.equal(Math.sign(tilt), i < 4 ? 1 : -1);
      if (i) assert.ok(z - torches[i - 1].position[2] > 0.3, where);
    });
    assert.ok(torches[0].position[2] < 0);
  });
});
