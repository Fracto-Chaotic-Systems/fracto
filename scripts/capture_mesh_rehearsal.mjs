// Capture only numerical GETs, the complete index and the two existing v2 manifests.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { decode_terrain_gzip_v2 } from "@fracto/sdk/terrain/MeshV2.js";
const hash = (b) => createHash("sha256").update(b).digest("hex");
import { checked_ref } from "./push_check.js";
import { execFileSync } from "node:child_process";
const check = process.argv[2] === "--check";
const dir = check
  ? path.resolve(process.argv[3])
  : await fs.mkdtemp(path.resolve("tmp", "g5-input-"));
console.log(dir);
const hosts = ["10.0.0.98", "10.0.0.182"];
const both = (fn) => Promise.all(hosts.map(fn));
async function get(h, p) {
  const origin = "http://" + h + ":3000";
  const r = await fetch(origin + "/api/tiles/" + p, {
    headers: { Origin: origin, "X-Fracto-Mesh-Client": randomUUID() },
    signal: AbortSignal.timeout(30000),
    redirect: "error",
    cache: "no-store",
  });
  assert.ok(r.ok, h + " " + p + " " + r.status);
  return p.startsWith("meshes/")
    ? Buffer.from(await r.arrayBuffer())
    : r.json();
}
async function baseline(h) {
  const p = await get(h, "mesh-production"),
    i = await get(h, "mesh_inventory");
  assert.ok(
    p.queue.paused &&
      !p.job &&
      !p.invalid &&
      !p.stale &&
      !p.assignment_pending &&
      p.fresh.last === 5 &&
      p.ready === 290 &&
      i.ready === 290 &&
      i.namespace === p.fresh.namespace,
  );
  assert.ok(!p.replication.stats.pending && !p.replication.stats.conflicts);
  return {
    host: h,
    fresh: p.fresh,
    assigned: p.assigned_levels,
    settings: p.replication.settings,
    epoch: i.inventory_epoch,
    revision: i.revision,
  };
}
const pair = await both(baseline);
assert.deepEqual(pair[0].fresh, pair[1].fresh);
assert.deepEqual(
  pair.map((p) => p.assigned),
  [[3, 4, 5], []],
);
const refs = await both(async (h) => {
  const res = await fetch("http://" + h + ":3000/api/main/healthz", {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const { build_info, status } = await res.json();
  assert.equal(status, "ready");
  const entries = Object.entries(build_info.repositories);
  assert.equal(entries.length, 7);
  assert.ok(
    entries.every(([, r]) => !r.dirty && /^[a-f0-9]{40}$/.test(r.revision)),
  );
  return checked_ref(
    Object.fromEntries(entries.map(([name, r]) => [name, r.revision])),
  );
});
assert.equal(refs[0], refs[1]);
const release = refs[0];
execFileSync("git", ["rev-parse", "--verify", release]);
if (check) {
  const snapshot = JSON.parse(
    await fs.readFile(path.join(dir, "snapshot.json")),
  );
  assert.deepEqual(pair, snapshot.pair);
  if (snapshot.release) assert.equal(snapshot.release, release);
  console.log(release);
  process.exit(0);
}
const records = [],
  ids = new Map();
for (const level of [3, 4, 5]) {
  const all = Array.from({ length: 2 * 4 ** (level - 1) }, (_, n) =>
    n.toString(4).padStart(level, "0"),
  );
  const codes = [];
  for (let i = 0; i < all.length; i += 32) {
    const batch = all.slice(i, i + 32);
    const [a, b] = await both((h) =>
      get(h, "tile_availability?short_codes=" + batch.join(",")),
    );
    for (const c of batch) {
      assert.equal(typeof a.availability[c], "boolean");
      assert.equal(a.availability[c], b.availability[c], c);
      if (a.availability[c]) codes.push(c);
    }
  }
  assert.equal(codes.length, [20, 64, 206][level - 3]);
  if (level === 3)
    assert.deepEqual(
      all.filter((c) => !codes.includes(c)),
      pair[0].fresh.missing_roots,
    );
  for (const code of codes) {
    const [a, b] = await both((h) => get(h, "meshes/" + code));
    assert.ok(a.equals(b), "v2 replicas differ " + code);
    const { metadata: m } = await decode_terrain_gzip_v2(a);
    assert.equal(m.short_code, code);
    assert.equal(m.namespace, pair[0].fresh.namespace);
    const [x, y] = await both(async (h) => {
      const d = await get(h, "tile?short_code=" + code);
      assert.equal(d.short_code, code);
      assert.equal(
        JSON.parse(d.source_id).source_generation,
        m.source_generation,
      );
      ids.set(h, ids.get(h) ?? d.source_id);
      assert.equal(ids.get(h), d.source_id);
      return JSON.stringify(d.tile_data);
    });
    assert.ok(x === y, "numerical mismatch " + code);
    assert.equal(hash(x), m.source_sha256, code);
    const sha256 = hash(a);
    await fs.writeFile(path.join(dir, code + ".json"), x);
    await fs.writeFile(path.join(dir, sha256), a);
    records.push({
      short_code: code,
      source: hash(x),
      namespace: m.namespace,
      sha256,
      window: m.window_sha256,
    });
    if (records.length % 20 === 0) console.log(records.length, code);
  }
}
assert.deepEqual(await both(baseline), pair);
await fs.writeFile(path.join(dir, "records.json"), JSON.stringify(records));
await fs.writeFile(
  path.join(dir, "snapshot.json"),
  JSON.stringify({
    pair,
    release,
    ids: Object.fromEntries(ids),
    manifest: hash(JSON.stringify(records)),
  }),
);
console.log("Pinned", records.length);
