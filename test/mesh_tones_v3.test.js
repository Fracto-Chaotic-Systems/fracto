import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { tone_fixtures } from "./fixtures/tone_v3.mjs";
import {
  create_tone_window_reader_v3,
  tone_layout_v3,
  window_layout,
} from "@fracto/sdk/terrain/Window.js";
import {
  blend_tone_v3,
  create_tone_builder_v3,
} from "@fracto/sdk/terrain/TonesV3.js";

// SHA-256 of every complete blended Uint8Array, captured before the SDK port
// from fracto-ui be81902, scripts/flight_tones.mjs (level_palettes/map_tones).
// Keep the oracle independent of SDK tone code and the UI out of root imports.
const pinned = JSON.parse(
  readFileSync(new URL("./fixtures/tone_v3.json", import.meta.url)),
);
const digest = (tones) => createHash("sha256").update(tones).digest("hex");
const tile = (sample) =>
  Array.from({ length: 256 }, (_, x) =>
    Array.from({ length: 256 }, (_, y) => sample(x, y)),
  );
const solid = (n) => tile(() => [0, n]);
const reader = (sources, options = {}) =>
  create_tone_window_reader_v3({
    source_generation: "g1",
    has: (code) => sources.has(code),
    read_tile: (code) => sources.get(code),
    ...options,
  });
function numerical({ patterns, iterations }) {
  return tile((x, y) => {
    const i = y * 256 + x;
    return patterns[i] === -2147483648 ? null : [patterns[i], iterations[i]];
  });
}

test("G1 uses exact endpoints and rounds only once, including a double-rounding counterexample", () => {
  const sample = (x, y) => blend_tone_v3(x, y, 10, 60, 110, 160);
  assert.deepEqual(
    [sample(0, 0), sample(255, 0), sample(0, 255), sample(255, 255)],
    [10, 60, 110, 160],
  );
  assert.equal(sample(51, 153), 80);
  // NE weight is 128*128/255². Rounding the north edge first would give 1.
  assert.equal(blend_tone_v3(128, 127, 0, 1, 0, 0), 0);
  assert.equal(blend_tone_v3(128, 0, 0, 1, 0, 0), 1);
});

test("G1 hand-counted grey and signed pattern bins include non-surface samples, not missing data", async () => {
  const samples = [
    [0, -0],
    [0, 0],
    [0, -2.5],
    [0, 2.5],
    [-1, 10],
    [-3, -2.5],
    [3, 10],
    null,
  ];
  const raw = tile((x, y) => (y === 0 ? (samples[x] ?? null) : null));
  const window = await reader(new Map([["000", raw]]))("000");
  const build = create_tone_builder_v3();
  // Grey bin sizes 2,2 cost 22 then 19 tones. Negative bins sort
  // numerically as 2.5,10 and cost 5 then 5. Positive has one bin.
  const tones = build(window);
  assert.deepEqual([...tones.slice(0, 8)], [233, 233, 214, 214, 45, 50, 50, 0]);
  assert(tones.subarray(8).every((v) => v === 0));
  assert(!Object.is(window.tiles.get("000").iterations[0], -0));
  assert.deepEqual(
    tones,
    build(
      await reader(new Map([["000", JSON.parse(JSON.stringify(raw))]]))("000"),
    ),
  );
  const empty = await reader(new Map([["000", tile(() => null)]]))("000");
  assert(build(empty).every((v) => v === 0));
});

test("G1 resolves two reflected rows and world limits at levels 2 through 34; v2 stays radius one", () => {
  const grid = (code) => {
    const slots = tone_layout_v3(code).slots;
    assert.equal(slots.length, 24);
    slots.splice(12, 0, { short_code: code, mirror_y: false });
    return slots;
  };
  const axis = grid("022");
  assert.deepEqual(axis[17], { short_code: "022", mirror_y: true });
  assert.deepEqual(axis[22], { short_code: "020", mirror_y: true });
  assert.equal(axis[21], null);
  assert.equal(grid("00").filter(Boolean).length, 9);
  assert.equal(grid("000")[0], null);
  assert.equal(grid("000")[24].short_code, "030");
  const last = "1" + "3".repeat(33);
  assert.equal(grid(last)[13], null);
  assert.equal(grid(last)[22].short_code, last.slice(0, -1) + "1");
  assert.equal(window_layout("022").slots.length, 8);
  assert.throws(() => tone_layout_v3("200"));
});

test("G1 matches every pinned preview buffer and both edge axes, including sparse and mirrored contacts", async () => {
  const fixtures = tone_fixtures(),
    out = new Map(),
    calls = new Map();
  const read = reader(fixtures, {
    read_tile: (code) => {
      calls.set(code, (calls.get(code) ?? 0) + 1);
      return numerical(fixtures.get(code));
    },
  });
  const build = create_tone_builder_v3();
  assert.equal(fixtures.size, Object.keys(pinned).length);
  for (const code of fixtures.keys()) {
    const window = await read(code);
    const tones = build(window);
    assert.equal(tones.length, 65536);
    assert.equal(digest(tones), pinned[code], code);
    assert.deepEqual(build(await read(code)), tones);
    out.set(code, tones);
  }
  assert.equal(calls.size, fixtures.size);
  assert([...calls.values()].every((n) => n === 1));
  const a = out.get("000"),
    b = out.get("001"),
    c = out.get("002"),
    d = out.get("003");
  // The pinned direct 5x5 preview gave 117 and 119 at this same grey pair.
  assert.equal(a[255], 100);
  assert.equal(b[0], 100);
  for (let i = 0; i < 256; i++) {
    assert.equal(a[i * 256 + 255], b[i * 256]);
    assert.equal(c[i * 256 + 255], d[i * 256]);
    assert.equal(a[65280 + i], c[i]);
    assert.equal(b[65280 + i], d[i]);
    assert.equal(out.get("022")[i * 256 + 255], out.get("023")[i * 256]);
    assert.equal(out.get("020")[65280 + i], out.get("022")[i]);
  }
  assert.equal(a[65535], d[0]);
});

test("G1 only the second ring changes the facing corners; reads coalesce despite reverse completion", async () => {
  const sources = new Map([
    ["000", solid(10)],
    ["010", solid(1)],
    ["011", solid(0)],
  ]);
  const build = create_tone_builder_v3();
  const before = build(
    await reader(new Map([["000", sources.get("000")]]))("000"),
  );
  let release;
  const barrier = new Promise((resolve) => {
    release = resolve;
  });
  const order = [];
  const read = reader(sources, {
    async read_tile(code) {
      if (code === "000") await barrier;
      else release();
      order.push(code);
      return sources.get(code);
    },
  });
  const [w1, w2] = await Promise.all([read("000"), read("000")]);
  assert.deepEqual(order, ["010", "000"]);
  const after = build(w1);
  assert.equal(before[255], 233);
  assert.equal(after[0], before[0]);
  assert.equal(after[255], 214);
  assert.deepEqual(after, build(w2));
  sources.delete("011");
  assert.deepEqual(
    after,
    build(await reader(sources, { concurrency: 1 })("000")),
  );
});

test("G1 refuses uncertain coverage, failed reads, contradictory sources and malformed placements", async () => {
  const sources = new Map([
    ["000", solid(3)],
    ["010", solid(9)],
  ]);
  await assert.rejects(
    reader(sources, { has: (c) => (c === "010" ? undefined : sources.has(c)) })(
      "000",
    ),
    /Unknown/,
  );
  await assert.rejects(
    reader(sources, {
      read_tile: (c) => (c === "010" ? null : sources.get(c)),
    })("000"),
    /unavailable/,
  );
  await assert.rejects(reader(sources, { read_tile: () => [] })("000"), /256/);
  const read = reader(sources, { capacity: 1, concurrency: 1 });
  const window = await read("000");
  const build = create_tone_builder_v3();
  window.metadata.slots[13].mirror_y = true;
  assert.throws(() => build(window), /placement/);
  window.metadata.slots[13].mirror_y = false;
  window.tiles.delete("010");
  assert.throws(() => build(window), /source/);
  sources.set("000", solid(4));
  await assert.rejects(read("000"), /Contradictory/);
  await assert.rejects(read("000"), /Quarantined/);
});

test("G1 dense windows use exactly 25 distinct placements and keep the bounded cache warm", async () => {
  const calls = new Set();
  const raw = solid(11);
  const read = create_tone_window_reader_v3({
    source_generation: "g1",
    has: () => true,
    read_tile(code) {
      assert(!calls.has(code));
      calls.add(code);
      return raw;
    },
  });
  // (2,2) at level 4 is two rows away from every outer boundary and the axis.
  const build = create_tone_builder_v3();
  const first = await read("0030");
  assert.equal(first.metadata.neighbor_mask, 0xffffff);
  assert.equal(first.metadata.namespace, undefined);
  assert.equal(first.metadata.window_sha256, undefined);
  assert.equal(calls.size, 25);
  const tones = build(first);
  assert(tones.every((value) => value === 233));
  assert.deepEqual(build(await read("0030")), tones);
  assert.equal(calls.size, 25);
});

test("G4 bounded histograms and corner palettes survive clones and respect source generation", async () => {
  const raw = solid(11),
    read = create_tone_window_reader_v3({
      source_generation: "test",
      has: () => true,
      read_tile: () => raw,
    });
  const build = create_tone_builder_v3(),
    a = await read("0030"),
    b = await read("0031"),
    first = {},
    next = {},
    changed = {};
  build(a, first);
  build(structuredClone(b), next);
  assert.equal(first.histogram_misses, 1);
  assert.equal(next.histogram_misses, 0);
  assert.equal(next.corner_hits, 2);
  b.metadata.source_generation = "changed";
  build(b, changed);
  assert.equal(changed.corner_hits, 0);
  const small = create_tone_builder_v3({ cacheBytes: 12000 });
  for (let i = 0; i < 16; i++) {
    b.metadata.source_generation = "round" + i;
    assert.deepEqual(small(b), build(b));
    assert.ok(small.cacheBytes() <= 12000);
  }
});
test("G4 read sharing, failure retry, byte eviction and snapshot guard", async () => {
  let attempts = 0,
    shared = 0,
    sha;
  const raw = solid(11);
  const read = create_tone_window_reader_v3({
    source_generation: "test",
    has: (c) => c === "0030",
    cache_bytes: 1024,
    shared: true,
    expected_digest: () => sha,
    on_cache: (k) => {
      if (k === "source_shared") shared++;
    },
    read_tile: async () => {
      if (++attempts === 1) throw Error("retry");
      return raw;
    },
  });
  const pair = await Promise.allSettled([read("0030"), read("0030")]);
  assert.ok(pair.every((p) => p.status === "rejected"));
  assert.equal(shared, 1);
  sha = createHash("sha256").update(JSON.stringify(raw)).digest("hex");
  const a = await read("0030");
  assert.ok(a.tiles.get("0030").patterns.buffer instanceof SharedArrayBuffer);
  sha = "0".repeat(64);
  await assert.rejects(read("0030"), /Snapshot mismatch/);
  assert.equal(attempts, 3);
});
