import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  create_window_reader,
  window_layout,
} from "@fracto/sdk/terrain/Window.js";
import {
  build_terrain_geometry_v2,
  derive_terrain_geometry_v2,
  valid_vertex,
} from "@fracto/sdk/terrain/GeometryV2.js";
import {
  pack_terrain_mesh_v2,
  decode_terrain_bytes_v2,
  decode_terrain_gzip_v2,
  validate_mesh_source_v2,
} from "@fracto/sdk/terrain/MeshV2.js";
import { decode_terrain_bytes } from "@fracto/sdk/terrain/Decode.js";
import { build_terrain_tile } from "@fracto/sdk/terrain/Mesh.js";
import { pack_terrain_mesh } from "@fracto/sdk/terrain/Pack.js";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import { TERRAIN_MESH_PROFILE } from "@fracto/sdk/terrain/Profile.js";
import FractoCanvasBuffer from "@fracto/sdk/FractoCanvasBuffer.js";

const tile = (f) =>
  Array.from({ length: 256 }, (_, x) =>
    Array.from({ length: 256 }, (_, y) => f(x, y)),
  );
const solid = (n) => tile(() => [0, n]);
const read = (sources, options = {}) =>
  create_window_reader({
    source_generation: "test",
    has: (c) => sources.has(c),
    read_tile: (c) => sources.get(c),
    ...options,
  });
const decode = async (window) =>
  decode_terrain_bytes_v2(pack_terrain_mesh_v2(window));
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const at = (mesh, x, y) => {
  const i = y * 257 + x;
  return [
    new Uint32Array(mesh.heights.buffer)[i],
    valid_vertex(mesh.validity, i),
  ];
};

test("window uses northern codes through level 34, including axis aliases and world limits", () => {
  assert.deepEqual(
    window_layout("00").slots.map((s) => s?.short_code),
    [undefined, undefined, undefined, undefined, "01", undefined, "02", "03"],
  );
  const last = "1" + "3".repeat(33);
  const { slots, bounds } = window_layout(last);
  assert.equal(bounds.right, 2);
  assert.equal(bounds.bottom, 0);
  assert.equal(slots[3].short_code, last.slice(0, -1) + "2");
  assert.deepEqual(slots[6], { short_code: last, mirror_y: true });
  assert.equal(slots[4], null);
  assert.equal(slots[7], null);
  assert.throws(() => window_layout("200"));
  assert.throws(() => window_layout("0".repeat(35)));
});

test("signed zero survives browser JSON transport with identical v2 bytes", async () => {
  const input = solid(2);
  input[0][0] = [0, -0];
  const build = async (tile) =>
    pack_terrain_mesh_v2(await read(new Map([["02", tile]]))("02"));
  assert.deepEqual(
    await build(input),
    await build(JSON.parse(JSON.stringify(input))),
  );
});

test("bounded reads coalesce across windows, retry failures and detect changed sources", async () => {
  const sources = new Map(
    ["00", "01", "02", "03"].map((code, i) => [code, solid(i)]),
  );
  let active = 0,
    peak = 0,
    calls = 0;
  const reader = read(sources, {
    concurrency: 2,
    async read_tile(c, g) {
      assert.equal(g, "test");
      calls++;
      peak = Math.max(peak, ++active);
      await new Promise((r) => setImmediate(r));
      active--;
      return sources.get(c);
    },
  });
  const [a, b] = await Promise.all([reader("02"), reader("03")]);
  assert.equal(peak, 2);
  assert.equal(calls, 4);
  assert.equal(a.metadata.neighbor_mask, 214);
  assert.equal(b.tiles.size, 4);
  assert.equal(a.metadata.source_sha256, hash(sources.get("02")));
  assert.equal(a.metadata.slots[7].source_sha256, b.metadata.source_sha256);
  // Independently assemble the canonical JSON in sorted key order.
  const slots = [null, "00", "01", null, "03", null, "02", "03"].map(
    (code, i) =>
      code && {
        mirror_y: i >= 5,
        short_code: code,
        source_sha256: hash(sources.get(code)),
      },
  );
  assert.equal(
    a.metadata.window_sha256,
    hash({ short_code: "02", slots, source_sha256: hash(sources.get("02")) }),
  );
  assert.equal(
    (await reader("02")).metadata.window_sha256,
    a.metadata.window_sha256,
  );
  assert.equal(calls, 4);
  await assert.rejects(reader("10"), /Centre/);
  await assert.rejects(
    read(sources, { has: (c) => (c === "00" ? true : undefined) })("00"),
    /coverage/,
  );
  const small = read(sources, { capacity: 1, concurrency: 1 });
  const old = sources.get("01");
  sources.set("01", null);
  await assert.rejects(small("00"), /unavailable/);
  sources.set("01", old);
  await small("00");
  sources.set("00", solid(300));
  await assert.rejects(small("00"), /Contradictory/);
  sources.set("00", solid(0));
  await assert.rejects(small("00"), /Quarantined/);
});

const codes = ["000", "001", "002", "003"];
const quadrant = codes.map((_, k) =>
  tile((x, y) => [0, 1 + ((x * 7 + y * 13 + k * 31) % 197)]),
);
// Independent 2D convolution over absolute sample coordinates. Scan the live
// rectangles in row-major order for a fallback instead of indexing a halo.
function reference(sources, x, y, axis = Infinity) {
  function sample(u, v) {
    if (v >= axis) v = Math.min(axis - 1, 2 * axis - v);
    const owner = 2 * Math.floor(v / 256) + Math.floor(u / 256);
    let value;
    for (let k = 0; k < 4; k++) {
      const tile = sources.get(codes[k]),
        a = u - 256 * (k % 2),
        b = v - 256 * Math.floor(k / 2);
      if (!tile || a < 0 || a > 256 || b < 0 || b > 256) continue;
      if (value === undefined || k === owner)
        value = tile[Math.min(a, 255)][Math.min(b, 255)];
    }
    return !value || value[0] === -1 || value[1] < 0
      ? null
      : Math.min(1, Math.log1p(value[1]) / Math.log1p(1e6));
  }
  if (sample(x, y) === null) return [0, false];
  const kernel = [1, 4, 6, 4, 1];
  let sum = 0,
    weight = 0;
  for (let dx = -2; dx <= 2; dx++)
    for (let dy = -2; dy <= 2; dy++) {
      const h = sample(x + dx, y + dy),
        w = kernel[dx + 2] * kernel[dy + 2];
      if (h !== null) {
        sum += h * w;
        weight += w;
      }
    }
  return [new Uint32Array(Float32Array.of(sum / weight).buffer)[0], true];
}

test("all 15 incident subsets resolve the same packed corner, including diagonal-only contacts", async () => {
  for (let mask = 1; mask < 16; mask++) {
    const sources = new Map(
      codes.map((c, k) => [c, quadrant[k]]).filter((_, k) => mask & (1 << k)),
    );
    const reader = read(sources);
    for (const code of sources.keys()) {
      const k = codes.indexOf(code),
        mesh = await decode(await reader(code));
      assert.deepEqual(
        at(mesh, k % 2 ? 0 : 256, k >= 2 ? 0 : 256),
        reference(sources, 256, 256),
        "subset " + mask + " code " + code,
      );
    }
  }
});

test("both shared edges match global convolution and v1 interiors with holes and zero heights", async () => {
  const sources = new Map(
    codes.map((c, k) => [c, quadrant[k].map((col) => col.slice())]),
  );
  const east = sources.get("001"),
    south = sources.get("002");
  east[0][19] = null;
  east[0][20] = [-1, 4];
  south[50][0] = [4, -2];
  south[51][0] = [0, 1e7];
  const reader = read(sources);
  const [a, b, c] = await Promise.all(
    codes.slice(0, 3).map(async (code) => decode(await reader(code))),
  );
  for (let i = 0; i <= 256; i++) {
    assert.deepEqual(at(a, 256, i), at(b, 0, i));
    assert.deepEqual(at(a, i, 256), at(c, i, 0));
    assert.deepEqual(at(a, 256, i), reference(sources, 256, i));
    assert.deepEqual(at(a, i, 256), reference(sources, i, 256));
  }
  const legacy = build_terrain_tile(sources.get("000"));
  const { positions, uvs, indices } = derive_terrain_geometry_v2(a);
  assert.deepEqual(uvs, legacy.uvs);
  for (let x = 2; x <= 253; x++)
    for (let y = 2; y <= 253; y++) {
      const i = 3 * (y * 257 + x) + 1;
      assert.equal(positions[i], legacy.positions[i]);
    }
  assert.equal(indices.length, 3 * a.metadata.triangle_count);
  assert.deepEqual([...indices.slice(0, 6)], [0, 257, 1, 1, 257, 258]);
  assert.ok(indices.every((i) => valid_vertex(a.validity, i)));
  const zero = await decode(await read(new Map([["00", solid(0)]]))("00"));
  assert.deepEqual(at(zero, 256, 256), [0, true]);
  assert.equal(zero.metadata.maximum_height, 0);
  assert.equal(zero.metadata.triangle_count, 131072);
});

test("axis mirrors rows and adjacent columns including outer endpoints", async () => {
  const sources = new Map(codes.map((code, k) => [code, quadrant[k]]));
  const reader = read(
    new Map([
      ["02", quadrant[0]],
      ["03", quadrant[1]],
    ]),
  );
  const west = await decode(await reader("02")),
    east = await decode(await reader("03"));
  for (let i = 0; i <= 256; i++) {
    assert.deepEqual(at(west, i, 256), reference(sources, i, 256, 256));
    assert.deepEqual(at(west, 256, i), at(east, 0, i));
  }
});

test("tones match a composite canvas including mirrored placements and signed samples", async () => {
  // 003 is at column 1, row 1. 023 is on the axis at column 1, row 3.
  for (const [code, rows] of [
    ["003", ["000 001 010", "002 003 012", "020 021 030"]],
    ["023", ["020 021 030", "022 023 032", "022 023 032"]],
  ]) {
    const codes = rows.flatMap((r) => r.split(" "));
    const sources = new Map(
      [...new Set(codes)].map((c, k) => [
        c,
        tile((x, y) =>
          x > 9
            ? null
            : [[-2, 0, 3][x % 3], (x === 0 ? -1 : 1) * (k + (y % 7))],
        ),
      ]),
    );
    const reader = read(sources);
    const window = await reader(code),
      mesh = await decode(window);
    assert.equal(mesh.metadata.neighbor_mask, 255);
    const frame = Array.from({ length: 768 }, (_, x) =>
      Array.from(
        { length: 768 },
        (_, y) =>
          sources.get(codes[3 * Math.floor(y / 256) + Math.floor(x / 256)])[
            x % 256
          ][y % 256],
      ),
    );
    const expected = new Uint8Array(65536);
    FractoCanvasBuffer.buffer_to_canvas(frame, {
      fillRect(x, y) {
        x -= 256;
        y -= 256;
        if (x < 0 || x > 255 || y < 0 || y > 255) return;
        expected[y * 256 + x] = this.fillStyle.startsWith("rgb")
          ? Number(this.fillStyle.match(/\d+/)[0])
          : 100 - Number(this.fillStyle.match(/(\d+)%\)$/)[1]);
      },
    });
    assert.deepEqual(mesh.tones, expected);
  }
});

test("a distant neighbour edit changes window identity and tones without changing the halo", async () => {
  const sources = new Map([
    ["00", tile((x, y) => [0, y])],
    ["01", solid(0)],
  ]);
  const a = await decode(await read(sources)("00"));
  sources.set(
    "01",
    tile((x) => [0, x < 3 ? 0 : 300]),
  );
  const b = await decode(await read(sources)("00"));
  assert.equal(a.metadata.source_sha256, b.metadata.source_sha256);
  assert.notEqual(a.metadata.window_sha256, b.metadata.window_sha256);
  assert.deepEqual(a.heights, b.heights);
  assert.notDeepEqual(a.tones, b.tones);
});

test("v2 Node and Web Streams round trips stay isolated from production", async () => {
  const source = solid(30);
  source[0][0] = null;
  const sources = new Map([["00", source]]);
  const window = await read(sources)("00"),
    raw = pack_terrain_mesh_v2(window);
  const digest = (bytes) => createHash("sha256").update(bytes).digest();
  const other = await read(sources, { digest })("00");
  assert.deepEqual(pack_terrain_mesh_v2(other), raw);
  const mesh = await validate_mesh_source_v2(raw, other, digest);
  assert.equal(mesh.metadata.byte_length, 1124432);
  assert.equal(mesh.metadata.profile.version, 2);
  assert.equal(TERRAIN_MESH_PROFILE.version, 1);
  assert.notEqual(
    mesh.metadata.namespace,
    terrain_namespace({ source_generation: "test" }),
  );
  assert.throws(() => decode_terrain_bytes(raw), { code: "MESH_STALE" });
  await assert.rejects(
    decode_terrain_bytes_v2(pack_terrain_mesh(build_terrain_tile(source), {})),
    { code: "MESH_STALE" },
  );
  assert.deepEqual(await decode_terrain_gzip_v2(gzipSync(raw)), mesh);
  const web = await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  assert.deepEqual(
    await decode_terrain_bytes_v2(gunzipSync(new Uint8Array(web))),
    mesh,
  );
  const wrong = raw.slice();
  wrong[wrong.length - 1] ^= 1;
  await assert.rejects(validate_mesh_source_v2(wrong, window), /mismatch/);
});

test("malformed headers, masks, heights, samples, sizes and empty surfaces fail closed", async () => {
  const source = solid(7);
  source[0][0] = null;
  const raw = pack_terrain_mesh_v2(await read(new Map([["00", source]]))("00"));
  const size = new DataView(raw.buffer).getUint32(8, true);
  const m = JSON.parse(new TextDecoder().decode(raw.slice(16, 16 + size)));
  const start = 16 + Math.ceil(size / 8) * 8;
  for (const change of [
    (h) => (h.bounds.left = -1),
    (h) => (h.neighbor_mask = 1),
    (h) => (h.window_sha256 = "a".repeat(64)),
    (h) => (h.minimum_height = 0),
    (h) => (h.maximum_height = 1),
    (h) => h.triangle_count--,
    (h) => (h.attributes.tones.offset -= 8),
    (h) => (h.profile.palette = "wrong"),
  ]) {
    const header = structuredClone(m);
    change(header);
    const bytes = new TextEncoder().encode(JSON.stringify(header)),
      offset = 16 + Math.ceil(bytes.length / 8) * 8;
    const bad = new Uint8Array(offset + m.byte_length);
    bad.set(raw.slice(0, 16));
    new DataView(bad.buffer).setUint32(8, bytes.length, true);
    bad.set(bytes, 16);
    bad.set(raw.slice(start), offset);
    await assert.rejects(decode_terrain_bytes_v2(bad));
  }
  for (const [name, i] of [
    ["validity", 8256],
    ["validity", 0],
    ["iterations", 0],
    ["patterns", 0],
    ["heights", 0],
    ["heights", 7],
    ["tones", 0],
  ]) {
    const bad = raw.slice();
    bad[start + m.attributes[name].offset + i] ^= 128;
    await assert.rejects(decode_terrain_bytes_v2(bad));
  }
  await assert.rejects(decode_terrain_bytes_v2(raw.subarray(1)));
  await assert.rejects(
    decode_terrain_gzip_v2(gzipSync(new Uint8Array(16 * 1024 * 1024 + 1))),
    /too large/,
  );
  const empty = await read(new Map([["00", tile(() => null)]]))("00");
  assert.throws(() => build_terrain_geometry_v2(empty), /no valid surface/);
});
