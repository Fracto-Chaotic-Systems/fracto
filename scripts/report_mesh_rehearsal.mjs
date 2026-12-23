// Assemble portable evidence only when the gated stores and the flight exports agree.
import { readFileSync as read, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { TERRAIN_MESH_PROFILE_V3 as profile } from "@fracto/sdk/terrain/Profile.js";
import { decode_terrain_gzip_v3 } from "@fracto/sdk/terrain/MeshV3.js";
import {
  flight_sample,
  flight_topology,
} from "@fracto/sdk/terrain/FlightSurface.js";
const [run, flightRun, capture, log] = process.argv.slice(2);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const json = (...p) => JSON.parse(read(join(...p)));
const j = json(run, "journal.json"),
  source = json(flightRun, "journal.json");
assert.equal(j.phase, "restored");
assert.deepEqual(j.active, [2, 2]);
assert.equal(j.paused, true);
assert.equal(j.accepted, 5);
assert.deepEqual(j.grants, []);
assert.deepEqual(j.profile, profile);
assert.match(j.release, /^refs\/tags\/fracto-checked\/[a-f0-9]{64}$/);
assert.equal(source.baseline.manifest, j.baseline.manifest);
assert.deepEqual(source.baseline.pair, j.baseline.pair);
assert.deepEqual(j.retainedOutbox, [{ state: "delivered", n: 290 }]);
assert.deepEqual(
  j.reports.map((r) => r.count),
  [20, 64, 206],
);
const codes = Object.keys(j.windows).sort();
assert.equal(codes.length, 290);
for (const [i, r] of j.reports.entries()) {
  const prefix = codes.filter((c) => c.length === r.level);
  assert.equal(r.level, i + 3);
  assert.equal(r.codes, sha(prefix.join("\n") + "\n"));
  assert.equal(
    r.windows,
    sha(prefix.map((c) => c + " " + j.windows[c] + "\n").join("")),
  );
  assert.equal(r.tones, r.count * 65536);
  for (const kind of ["edges", "corners"]) {
    assert.equal(r[kind].expected, r[kind].compared);
    assert.equal(r[kind].mismatched, 0);
  }
  for (const row of Object.values(r.samples).flatMap(Object.values))
    assert.equal(row.mismatches, 0);
  for (const [k, h] of r.hosts.entries()) {
    assert.equal(h.manifest, r.hosts[0].manifest);
    assert.equal(h.manifest, source.reports[i].hosts[k].manifest);
    assert.equal(h.acknowledged, k === 0 ? [20, 84, 290][i] : 0);
  }
}
const smoke = {};
for (const id of ["owner", "replica"]) {
  const records = (dir) =>
    json(dir, id, "served", "records.json").sort((a, b) =>
      a.short_code.localeCompare(b.short_code),
    );
  const files = records(run);
  assert.deepEqual(files, records(flightRun));
  assert.deepEqual(
    files.map((r) => r.short_code),
    codes,
  );
  const tuples = [];
  for (const row of files) {
    assert.match(row.sha256, /^[0-9a-f]{64}$/);
    const b = read(join(run, id, "served", row.sha256));
    assert.equal(sha(b), row.sha256);
    assert.equal(
      sha(read(join(flightRun, id, "served", row.sha256))),
      row.sha256,
    );
    const mesh = await decode_terrain_gzip_v3(b);
    const m = mesh.metadata;
    const key = id + "-" + m.short_code.length;
    if (!smoke[key]) {
      const grid = flight_topology(mesh),
        mirror = flight_topology(mesh, 1, true);
      assert.ok(grid.indices.length > 0);
      assert.equal(grid.indices.length, mirror.indices.length);
      const i = grid.indices[0],
        u = (i % 257) / 256,
        v = Math.floor(i / 257) / 256;
      const height = flight_sample(mesh.heights, grid, u, v);
      assert.equal(height, mesh.heights[i]);
      assert.equal(height, flight_sample(mesh.heights, mirror, u, v));
      smoke[key] = {
        code: m.short_code,
        triangles: grid.indices.length / 3,
        height,
      };
    }
    assert.equal(m.short_code, row.short_code);
    assert.equal(m.namespace, j.namespace);
    tuples.push([
      m.short_code,
      row.sha256,
      b.length,
      m.neighbor_mask,
      m.window_sha256,
    ]);
  }
  assert.equal(sha(JSON.stringify(tuples)), j.reports.at(-1).hosts[0].manifest);
}
const bytes = read(log),
  lines = bytes
    .toString(bytes[0] === 255 ? "utf16le" : "utf8")
    .trim()
    .split(/\r?\n/);
assert.equal(lines.pop(), "done");
const flights = lines.map((l) => JSON.parse(l));
assert.equal(flights.length, 8);
const images = {};
for (const [i, f] of flights.entries()) {
  assert.equal(f.mode, ["v2", "blended", "owner", "replica"][i % 4]);
  assert.equal(f.height, i < 4 ? 540 : 1080);
  assert.equal(f.width, i < 4 ? 960 : 1920);
  assert.ok(f.levels.includes("3/4/5") && f.levels.includes("3"));
  assert.ok(f.fps >= 60 && f.p95 <= 17);
  assert.deepEqual(f.detail, ["full"]);
  assert.equal(f.changes, 0);
  assert.equal(f.over100, 0);
  assert.equal(f.beneath, flights[0].beneath);
  assert.equal(f.topside, flights[0].topside);
  for (const pose of ["fixed", "clear", "turn", "turnclear"]) {
    const name = i + "-" + pose + ".png",
      img = read(join(capture, name));
    assert.equal(img.readUInt32BE(16), f.width);
    assert.equal(img.readUInt32BE(20), f.height);
    images[name] = sha(img);
  }
}
assert.equal(Object.keys(smoke).length, 6);
const report = { ...j, smoke, flightRun: source.run, flights, images };
writeFileSync(
  join(run, "evidence.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log("G5 evidence", j.run, sha(JSON.stringify(report)));
