import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { hash } from "../deploy/lab-host/common.mjs";
import { verifyReplicas } from "../scripts/verify_mesh_replicas.mjs";
import { gzipSync } from "node:zlib";
import { create_window_reader } from "@fracto/sdk/terrain/Window.js";
import { pack_terrain_mesh_v2 } from "@fracto/sdk/terrain/MeshV2.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { tile_bounds } from "@fracto/sdk/FractoTileGeometry.js";
import { plan_mesh_transform } from "@fracto/sdk/terrain/TransformPlan.js";
import {
  labs,
  web,
  owner,
  roots,
  configure_mesh_launch,
  verifyRoster,
} from "../scripts/mesh_m3_launch.js";
import {
  parse,
  checkInstall,
  initArgs,
  backupEvidence,
  launchGate,
  pair,
  submitLevel,
  extension,
  approval,
} from "../scripts/mesh_m3.mjs";
import { sourceCheck } from "../scripts/mesh_m3_sources.mjs";

const release = "a".repeat(64),
  windows = "c".repeat(64);
const stamp = {
  first: 3,
  last: 3,
  source: "remote-default",
  release,
  layout: "shortcode",
  namespace: "b".repeat(32),
  coverage: release,
  counts: { 3: 2 },
  missing_roots: roots.slice(2),
};
const ids = [
  "10000000-0000-4000-8000-000000000000",
  "20000000-0000-4000-8000-000000000000",
];
const evidence = labs.map((host, n) => ({
  host,
  windows,
  roots: roots.slice(0, 2),
  audit: release,
  receipt: { ...stamp, server: ids[n], paused: true },
}));
const roster = pair([...evidence].reverse(), release);
const peer = web(labs[1]);
const env = {
  FRACTO_UI_ORIGIN: web(owner),
  FRACTO_MESH_PRODUCTION: "true",
  FRACTO_MESH_LAB_BYPASS: "true",
  FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
  FRACTO_AUTH_MODE: "none",
  FRACTO_AUTH_REQUIRED: "false",
  FRACTO_DATABASE_SYNC_PEERS: JSON.stringify({
    [peer]: { token: "x".repeat(32), endpoint: peer + "/api/admin" },
  }),
};
test("M3 commands require an explicit phase and matching opt-in", () => {
  for (const args of [
    [],
    ["freeze", "tmp"],
    ["arm", "a", "b"],
    ["begin"],
    ["assign", "--level-35"],
    ["probe", "--level-3"],
    ["admit", "--level-4", "--force"],
    ["check", "--level-3"],
    ["constructor"],
  ])
    assert.throws(() => parse(args));
  assert.equal(parse(["check"]).action, "check");
  assert.equal(parse(["begin", "--level-3"]).action, "begin");
  assert.equal(
    parse(["initialize", "d", "b", "--create-empty"]).action,
    "initialize",
  );
});
test("normal launch is unchanged, incomplete directives fail closed and only the tiles process receives v2 arguments", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m3-launch-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const e = { ...env },
    args = ["index.js"];
  configure_mesh_launch(
    "fracto-tiles-server",
    e,
    args,
    path.join(dir, "missing"),
  );
  assert.deepEqual(e, env);
  assert.deepEqual(args, ["index.js"]);
  assert.throws(() =>
    configure_mesh_launch("fracto-tiles-server", e, args, dir),
  );
  fs.writeFileSync(
    path.join(dir, "launch.json"),
    JSON.stringify({ mode: "fresh-level-3", release, host: owner, windows }),
  );
  fs.writeFileSync(path.join(dir, "roster.json"), JSON.stringify(roster));
  configure_mesh_launch("fracto-admin-server", e, args, dir);
  assert.equal(e.FRACTO_MESH_LEVEL_PEERS, JSON.stringify([peer]));
  assert.equal(e.FRACTO_MESH_REPLICATION_PEERS, JSON.stringify([peer]));
  assert.equal(e.FRACTO_MESH_FLIGHT_MEMBER, roster[0].server);
  assert.equal(e.FRACTO_MESH_REPLICA_MAX_LEVEL, "3");
  assert.equal(e.FRACTO_DATABASE_SYNC_PEERS, env.FRACTO_DATABASE_SYNC_PEERS);
  const second = {
    ...env,
    FRACTO_UI_ORIGIN: peer,
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify({
      [web(owner)]: {
        token: "y".repeat(32),
        endpoint: web(owner) + "/api/admin",
      },
    }),
  };
  const launch = path.join(dir, "launch.json");
  const original = fs.readFileSync(launch);
  const config = { ...JSON.parse(original), host: labs[1] };
  fs.writeFileSync(launch, JSON.stringify({ ...config, replicaMaxLevel: 2 }));
  assert.throws(
    () => configure_mesh_launch("fracto-admin-server", second, [], dir),
    /level limit/,
  );
  fs.writeFileSync(launch, JSON.stringify(config));
  configure_mesh_launch("fracto-admin-server", second, [], dir);
  assert.equal(second.FRACTO_MESH_FLIGHT_MEMBER, roster[1].server);
  assert.equal(
    second.FRACTO_MESH_REPLICATION_PEERS,
    JSON.stringify([web(owner)]),
  );
  fs.writeFileSync(launch, original);
  assert.deepEqual(args, ["index.js"]);
  configure_mesh_launch("fracto-tiles-server", e, args, dir);
  assert.deepEqual(args, [
    "index.js",
    "--mesh-v2=" + release + ":3:3",
    "--mesh-roster=" + path.join(dir, "roster.json"),
  ]);
  assert.throws(() =>
    configure_mesh_launch(
      "fracto-tiles-server",
      { ...env, FRACTO_DATABASE_SYNC_PEERS: "{}" },
      [],
      dir,
    ),
  );
});
test("peer evidence requires distinct local identities and the same bounded index, numerical inputs and release", () => {
  assert.deepEqual(verifyRoster(roster, release), stamp);
  for (const bad of [
    { host: owner },
    { windows: "d".repeat(64) },
    { roots: [] },
    { receipt: roster[0] },
    ...[
      { coverage: windows },
      { paused: false },
      { first: 2 },
      { namespace: "d".repeat(32) },
    ].map((change) => ({ receipt: { ...roster[1], ...change } })),
  ])
    assert.throws(() =>
      pair([evidence[0], { ...evidence[1], ...bad }], release),
    );
});
test("offline initialization pins the installed image and mounts only the two needed volumes", () => {
  const info = {
    host: owner,
    image: "test",
    id: "id",
    minimum: 10,
    volumes: { tiles: "data", index: "index", configuration: "secrets" },
  };
  const c = {
    Id: "id",
    Image: "test",
    Config: { Env: Object.entries(env).map(([k, v]) => k + "=" + v) },
    Mounts: [{ Destination: "/app/config", Type: "bind", RW: false }],
  };
  checkInstall(info, c);
  assert.throws(() => checkInstall({ ...info, host: "10.0.0.194" }, c));
  assert.throws(() => checkInstall(info, { ...c, Image: "other" }));
  const args = initArgs(info, release, "generation");
  assert.ok(args.includes("--network=none") && args.includes("--pull=never"));
  assert.ok(args.includes("FRACTO_MESH_GROUP_ID=flight-" + release));
  assert.match(
    args.find((v) => v.includes("src=index")),
    /readonly/,
  );
  assert.ok(!args.some((v) => v.includes("secrets")));
  assert.equal(args.at(-1), "--init-mesh-v2=" + release + ":3:3");
  const state = {
    epoch: "e",
    revision: 1,
    generation: "g",
    server: "server",
    index_sha256: release,
    targets: { paused: true },
  };
  const r = { info, state, audit_sha256: release },
    b = { info, survey: release, mode: "metadata", sha256: windows };
  const rehearsal = {
    mode: b.mode,
    restored: { ...state, integrity: ["ok"] },
    sha256: windows,
    volume: "fracto-mesh-rehearsal-" + ids[0],
  };
  backupEvidence(r, b, rehearsal);
  assert.throws(() => backupEvidence(r, b, { ...rehearsal, sha256: release }));
  assert.throws(() =>
    backupEvidence(r, b, {
      ...rehearsal,
      restored: { ...rehearsal.restored, revision: 2 },
    }),
  );
});
test("read-only check never requests sources and the warm probe detects numerical drift", async () => {
  let reads = 0,
    sample = 1;
  const get = async (route) => {
    if (route.startsWith("tile_availability"))
      return {
        source_id: "id",
        availability: Object.fromEntries(roots.map((c, i) => [c, i < 2])),
      };
    reads++;
    return {
      short_code: route.split("=").at(-1),
      source_id: "id",
      tile_data: Array.from({ length: 256 }, () =>
        Array(256).fill([1, sample]),
      ),
    };
  };
  assert.deepEqual((await sourceCheck(get, false)).codes, ["000", "001"]);
  assert.equal(reads, 0);
  await assert.rejects(
    sourceCheck(async (r) => ({ ...(await get(r)), source_id: null }), false),
  );
  const a = await sourceCheck(get, true);
  assert.equal(reads, 2);
  sample++;
  assert.notEqual((await sourceCheck(get, true)).windows, a.windows);
  await assert.rejects(
    sourceCheck(async (r) => ({ ...(await get(r)), tile_data: null }), true),
  );
});
const queue = {
  paused: true,
  revision: 4,
  targets: [{ id: "flight", first: 3, last: 3, region: null }],
};
const p = {
  enabled: true,
  assigned_levels: [3],
  workers: { active: 0, waiting: 0 },
  fresh: stamp,
  queue,
};
const member = {
  group_id: "flight-" + release,
  members: ids,
  membership_revision: "rev",
  id: ids[0],
  levels: [3],
  effective_levels: [3],
};
const state = {
  p,
  i: { namespace: stamp.namespace, total: 0, ready: 0, levels: [] },
  policy: {
    local: member,
    members: [
      {
        ...member,
        id: ids[1],
        levels: [],
        effective_levels: [],
        reachable: true,
      },
    ],
  },
};
test("single owner and matching frozen scope required before submission", () => {
  assert.deepEqual(launchGate(owner, roster, release, state, true), stamp);
  for (const other of [
    { ...state, policy: { ...state.policy, issue: "offline" } },
    {
      ...state,
      policy: { ...state.policy, local: { ...member, effective_levels: [] } },
    },
    {
      ...state,
      policy: {
        ...state.policy,
        members: [{ ...state.policy.members[0], busy: true }],
      },
    },
    { ...state, i: { ...state.i, stale: 1 } },
    ...[
      { job: {} },
      { assignment_pending: true },
      { assigned_levels: [4] },
      { queue: { ...queue, paused: false } },
      { queue: { ...queue, targets: [] } },
    ].map((x) => ({ ...state, p: { ...p, ...x } })),
  ])
    assert.throws(() => launchGate(owner, roster, release, other, true));
  assert.throws(() => launchGate(labs[1], roster, release, state, true));
});
test("M3 selection covers the indexed northern roots and skips completed meshes on retry", async () => {
  const indexed = roots.filter((c) => !/^(00|11|13)/.test(c));
  assert.equal(indexed.length, 20);
  const columns = indexed.map((short_code) => {
    const { left, bottom } = tile_bounds(short_code);
    return { left, tiles: [{ short_code, bottom }] };
  });
  for (const done of [0, 5]) {
    const pending = indexed.slice(done);
    await submitLevel(
      { ...p, fresh: { ...stamp, counts: { 3: 20 } } },
      pending.length,
      async (route, body) => {
        if (route === "mesh-work/targets")
          return {
            ...queue,
            revision: body.revision + 1,
            paused: body.action === "pause",
          };
        const plan = plan_mesh_transform(
          body,
          { columns },
          {
            has_ready: (code) => indexed.slice(0, done).includes(code),
          },
        );
        assert.deepEqual(plan.tiles.map((t) => t.short_code).sort(), pending);
        return {
          job: {
            id: "job",
            namespace: stamp.namespace,
            total: plan.tiles.length,
            level: plan.level,
          },
        };
      },
    );
  }
});
test("one whole-level job and a revision-checked pause even on submission error", async () => {
  for (const fail of [false, true]) {
    const calls = [];
    const result = submitLevel(p, 2, async (url, body) => {
      calls.push(body);
      if (url === "mesh-work/targets")
        return {
          ...queue,
          revision: body.revision + 1,
          paused: body.action === "pause",
        };
      if (fail) throw Error("failed");
      return {
        job: { id: "job", namespace: stamp.namespace, total: 2, level: 3 },
      };
    });
    if (fail) await assert.rejects(result, /failed/);
    else assert.equal(await result, "job");
    assert.deepEqual(calls, [
      { revision: 4, action: "resume" },
      {
        level: 3,
        count: 2,
        region: { scope: 4, aspect_ratio: 1, focal_point: { x: 0, y: 0 } },
      },
      { revision: 5, action: "pause" },
    ]);
  }
});

const proof = {
  level: 4,
  count: 64,
  previous: stamp.coverage,
  release,
  namespace: stamp.namespace,
  coverage: "d".repeat(64),
  windows,
};
const next = extension(stamp, proof);
const nextQueue = {
  ...queue,
  targets: [{ ...queue.targets[0], first: 4, last: 4 }],
};
test("M3 requires a matching witness probe before admission and supports a partial handoff", () => {
  const active = { ...p, ready: 2, flight_preview: proof };
  const standby = {
    ...p,
    ready: 0,
    assigned_levels: [],
    fresh: next,
    queue: nextQueue,
  };
  const expected = { members: ids, proof };
  assert.deepEqual(approval(stamp, 4, proof, active, ids, labs[1]), expected);
  assert.deepEqual(approval(stamp, 4, proof, standby, ids, owner), expected);
  assert.throws(() => approval(stamp, 4, proof, active, ids, owner));
  for (const bad of [
    { count: 63 },
    { coverage: "b".repeat(64) },
    { windows: "f".repeat(64) },
  ]) {
    assert.throws(() =>
      approval(
        stamp,
        4,
        proof,
        { ...active, flight_preview: { ...proof, ...bad } },
        ids,
        labs[1],
      ),
    );
  }
  for (const bad of [
    { level: 5 },
    { level: 3 },
    { previous: windows },
    { count: 0 },
    { windows: null },
    { release: windows },
  ])
    assert.throws(() => extension(stamp, { ...proof, ...bad }));
  assert.throws(() =>
    verifyRoster(
      roster.map((r) => ({ ...r, last: 4, counts: { 3: 2, 4: 64 } })),
      release,
    ),
  );
  for (const action of ["probe", "admit", "begin", "assign", "audit"])
    assert.equal(parse([action, "--level-4"]).level, 4);
});
test("an admitted level keeps prior output and cannot start with missing lower levels", () => {
  const i = {
    ...state.i,
    total: 2,
    ready: 2,
    levels: [{ level: 3, ready: 2 }],
  };
  const paused = { ...state, p: { ...p, fresh: next, queue: nextQueue }, i };
  assert.deepEqual(launchGate(owner, roster, release, paused, false), next);
  assert.throws(() =>
    launchGate(owner, roster, release, { ...paused, i: state.i }, false),
  );
  const grant = { ...member, levels: [3, 4], effective_levels: [3, 4] };
  const granted = {
    ...paused,
    policy: { ...state.policy, local: grant },
    p: { ...paused.p, assigned_levels: [3, 4] },
  };
  assert.deepEqual(launchGate(owner, roster, release, granted, true), next);
});
test("higher levels submit bounded jobs for just the current level", async () => {
  for (const count of [64, 6169]) {
    const fresh = extension(stamp, { ...proof, count });
    await submitLevel(
      { ...p, queue: nextQueue, fresh },
      count,
      async (route, body) => {
        if (route === "mesh-work/targets")
          return {
            ...nextQueue,
            revision: body.revision + 1,
            paused: body.action === "pause",
          };
        assert.equal(
          route,
          count > 4096 ? "mesh-work/flight-batch" : "mesh-transforms/jobs",
        );
        assert.equal(body.level, 4);
        return {
          job: {
            level: 4,
            total: Math.min(count, 4096),
            namespace: stamp.namespace,
          },
        };
      },
    );
  }
});

test("M3 accepts bounded partial replicas only under a receive-only policy and an owner grant", () => {
  const replica = {
    ...state,
    p: {
      ...p,
      assigned_levels: [],
      replication: {
        settings: {
          enabled: true,
          direction: "receive",
          revision: "flight",
          maxLevel: 3,
        },
      },
    },
    i: { ...state.i, total: 1, ready: 1, levels: [{ level: 3, ready: 1 }] },
    policy: {
      local: state.policy.members[0],
      members: [{ ...member, reachable: true }],
    },
  };
  const check = (s, assigned = true) =>
    launchGate(labs[1], roster, release, s, assigned);
  assert.deepEqual(check(replica), stamp);
  assert.throws(() =>
    check({ ...replica, p: { ...replica.p, replication: undefined } }),
  );
  assert.throws(() =>
    check({
      ...replica,
      i: { ...replica.i, levels: [{ level: 4, ready: 1 }] },
    }),
  );
  assert.throws(() =>
    check(
      {
        ...replica,
        policy: {
          ...replica.policy,
          members: [
            { ...member, reachable: true, levels: [], effective_levels: [] },
          ],
        },
      },
      false,
    ),
  );
});

test("workstation verification checks both served assets, namespace and queue without writes", async () => {
  const code = "030";
  const window = await create_window_reader({
    source_generation: "test",
    has: (c) => c === code,
    read_tile: () =>
      Array.from({ length: 256 }, () => Array(256).fill([0, 300])),
  })(code);
  const bytes = gzipSync(pack_terrain_mesh_v2(window));
  let copy = bytes;
  const fresh = {
    ...stamp,
    source: "test",
    namespace: window.metadata.namespace,
    missing_roots: roots.filter((c) => c !== code),
    counts: { 3: 1 },
  };
  const stats = { pending: 0, conflicts: 0 };
  const request = async (url, opts) => {
    assert.equal(opts.method, undefined);
    const receiving = url.startsWith(peer + "/");
    if (url.endsWith("/mesh-production"))
      return Response.json({
        ...p,
        fresh,
        ready: 1,
        assigned_levels: receiving ? [] : [3],
        replication: {
          settings: {
            enabled: true,
            direction: receiving ? "receive" : "send",
          },
          stats,
        },
      });
    assert.ok(url.endsWith("/meshes/" + code));
    return new Response(receiving ? copy : bytes);
  };
  assert.equal((await verifyReplicas(request)).bytes, bytes.length);
  copy = Buffer.from("wrong");
  await assert.rejects(verifyReplicas(request), /differs at 030/);
  stats.pending = 1;
  await assert.rejects(verifyReplicas(request), /incomplete/);
});

test("automatic production continues beyond the level-10 milestone by default", async () => {
  const { automaticCeiling } = await import("../deploy/lab-host/network.mjs");
  assert.equal(automaticCeiling([]), 34);
  for (const n of [4, 10, 11, 34])
    assert.equal(automaticCeiling([String(n)]), n);
  for (const args of [["3"], ["35"], ["11", "12"], ["1e1"]])
    assert.throws(() => automaticCeiling(args));
});

for (const ceiling of [5, 34])
  test(
    "automatic paired production carries a paused level 3 through " +
      ceiling +
      " and reuses committed results",
    async () => {
      const v3 = ceiling === 34;
      const runId = randomUUID();
      const { automaticStep, flightBudget } =
        await import("../deploy/lab-host/mesh-worker.mjs");
      const { automaticSteps, cleanRelease } =
        await import("../deploy/lab-host/workflow.mjs");
      const m3 = await import("../scripts/mesh_m3.mjs");
      const flightRelease = v3 ? "9".repeat(64) : cleanRelease;
      const list = roster.map((r) => ({
        ...r,
        release: flightRelease,
        ...(v3 && { schema: 3, run: runId, proof: windows }),
      }));
      const seed = verifyRoster(list, flightRelease);
      const plan = {
        id: randomUUID(),
        level: ceiling,
        context: {
          scope: {
            namespace: seed.namespace,
            ...(v3 && {
              v3: { release: flightRelease, run: runId, proof: windows },
            }),
          },
        },
      };
      const grants = [3],
        issued = new Set(),
        events = [];
      const env = ["lab98", "lab182"].map((host, j) => ({
        host,
        ready: { 3: 2 },
        fresh: seed,
        paused: true,
        limit: 3,
        rev: 2,
        preview: null,
        audit: { level: 3, revision: 2, coverage: seed.coverage },
        resources: { free: 8 * 2 ** 30, reserve: 2 ** 30 },
        stat: { free: 9 * 2 ** 30, inodes: 1000000 },
        status() {
          const last = this.fresh.last;
          return {
            ...p,
            ready: Object.values(this.ready).reduce((a, b) => a + b),
            job: this.job,
            assigned_levels: j ? [] : [...grants],
            fresh: this.fresh,
            flight_preview: this.preview,
            performance: { resources: this.resources },
            queue: {
              ...queue,
              paused: this.paused,
              targets: [{ id: "flight", first: last, last, region: null }],
            },
            replication: {
              settings: {
                maxLevel: v3 ? last : this.limit,
                enabled: true,
                direction: j ? "receive" : "send",
                revision: "flight",
              },
              stats: { pending: 0, conflicts: 0 },
            },
          };
        },
        read() {
          const m = ids.map((id, k) => ({
            ...member,
            revision: "r",
            group_id: "flight-" + flightRelease,
            id,
            reachable: true,
            levels: k ? [] : [...grants],
            effective_levels: k ? [] : [...grants],
          }));
          const p = this.status();
          return {
            p,
            policy: { local: m[j], members: [m[1 - j]] },
            i: {
              profile: { version: v3 ? 3 : 2 },
              namespace: seed.namespace,
              total: p.ready,
              ready: p.ready,
              revision: this.rev,
              levels: Object.entries(this.ready).map(([level, ready]) => ({
                level: +level,
                ready,
              })),
            },
          };
        },
      }));
      const run = (step, extra = {}) => {
        const a = env.find((o) => o.host === step.host),
          b = env.find((o) => o !== a),
          n = step.level;
        const coverage = n.toString(16).padStart(2, "0").repeat(32);
        const next = {
          namespace: seed.namespace,
          level: n,
          count: 2,
          coverage,
          previous: a.fresh.coverage,
          release: flightRelease,
        };
        return automaticStep({
          step,
          plan,
          roster: list,
          m3,
          read: () => a.read(),
          remote: (route) =>
            route === "mesh-work/next-coverage"
              ? {
                  run: runId,
                  proof: next,
                  ...(n > 10
                    ? { shortcodes: "0".repeat(n) + "1".repeat(n) }
                    : {
                        bitmap: Buffer.alloc((2 * 4 ** (n - 1)) / 8).toString(
                          "base64",
                        ),
                      }),
                }
              : b.status(),
          saveCoverage: (level) => assert.equal(level, n),
          guard: () => {},
          snapshot: (l, mode) =>
            mode === (v3 ? "receipts" : "manifest")
              ? {
                  count: 2,
                  digest: coverage,
                  bytes: 888,
                  coverage: l === 3 ? seed.coverage : coverage,
                  windows,
                  revision: a.rev,
                }
              : { ...a.stat, audit: a.audit },
          setLimit: (limit) => {
            assert.ok(!v3);
            a.limit = limit;
          },
          saveProof: () => {},
          saveAudit: () => {},
          call: (route, body) => {
            events.push([step.host, n, route]);
            if (route === "mesh-work/next-index") return next;
            if (route === "mesh-work/probe") {
              if (v3 && a.scanning !== n) {
                a.scanning = n;
                return { level: n, scanned: 1, count: next.count };
              }
              return (a.preview = { ...next, windows });
            }
            if (route === "mesh-work/admit") {
              a.fresh = extension(a.fresh, a.preview);
              a.preview = null;
              return a.fresh;
            }
            assert.equal(step.host, "lab98");
            if (route === "mesh-levels/save") {
              assert.equal(body.request_id.length, 36);
              assert.ok(!issued.has(body.request_id));
              issued.add(body.request_id);
              grants.push(n);
              return { operation: { phase: "committed" } };
            }
            if (route === "mesh-work/verify-windows")
              return { level: n, windows };
            if (route === "mesh-work/targets") {
              a.paused = body.action === "pause";
              return { ...a.status().queue, revision: body.revision + 1 };
            }
            if (
              route === (v3 ? "mesh-work/flight-batch" : "mesh-transforms/jobs")
            ) {
              assert.equal(a.paused, false);
              assert.equal(n, grants.at(-1));
              return {
                job: (a.job = {
                  id: randomUUID(),
                  level: n,
                  namespace: seed.namespace,
                  total: v3 ? 2 - (a.ready[n] ?? 0) : body.count,
                }),
              };
            }
            assert.equal(
              route,
              v3 ? "mesh-work/flight-check" : "mesh-work/audit",
            );
            a.audit = { level: n, revision: a.rev, coverage };
            return {
              passed: true,
              level: n,
              namespace: seed.namespace,
              levels: [{ indexed: 2 }],
            };
          },
          trackJob: (id) => {
            assert.ok(a.paused);
            assert.equal(id, a.job.id);
            a.job = null;
            for (const host of env) {
              host.ready[n] = (host.ready[n] ?? 0) + 1;
              host.rev++;
            }
          },
          ...extra,
        });
      };
      const steps = automaticSteps(ceiling);
      assert.throws(() =>
        flightBudget(env[0].resources, { ...env[0].stat, inodes: 1 }, 1),
      );
      assert.throws(() =>
        flightBudget(env[0].resources, env[0].stat, 1, 1, 9 * 2 ** 30),
      );
      for (const stage of steps) {
        for (const step of stage) {
          if (step.name === "index" && step.level === 4) {
            env[0].resources.free = 10;
            await assert.rejects(run({ ...step, host: "lab98" }), /capacity/);
            env[0].resources.free = 8 * 2 ** 30;
          }
          if (step.name === "extend" && step.host === "lab182") {
            const saved = env[0].preview;
            env[0].preview = null;
            assert.deepEqual(await run(step), {
              issue: "preview-lost",
              retry: true,
            });
            env[0].preview = saved;
          }
          if (step.name === "extend" && step.host === "lab98")
            env[0].preview = null;
          if (step.name === "produce" && step.level === 4) {
            await assert.rejects(
              run(step, {
                trackJob: () => {
                  env[0].job = null;
                },
              }),
              /no-progress/,
            );
            assert.equal(env[0].paused, true);
          }
          if (step.name === "produce" && step.level === 5) {
            env[0].job = {
              id: randomUUID(),
              level: 5,
              namespace: seed.namespace,
            };
            env[0].paused = false;
          }
          let result = await run(step);
          if (v3 && result.issue === "batch-complete") result = await run(step);
          assert.ok(!result.issue, result.issue);
          if (step.name === "produce" || step.name === "extend")
            await run(step);
        }
      }
      assert.deepEqual(
        grants,
        Array.from({ length: ceiling - 2 }, (_, i) => i + 3),
      );
      assert.deepEqual(
        events.filter((e) => e[2] === "mesh-work/admit").map((e) => e[0]),
        Array.from({ length: ceiling - 3 }, () => ["lab182", "lab98"]).flat(),
      );
      assert.equal(
        events.filter(
          (e) =>
            e[2] === (v3 ? "mesh-work/flight-batch" : "mesh-transforms/jobs"),
        ).length,
        (ceiling - 3) * 2,
      );
      assert.deepEqual(
        events
          .filter((e) =>
            ["mesh-work/audit", "mesh-work/flight-check"].includes(e[2]),
          )
          .map((e) => e[1]),
        grants.slice(1),
      );
      assert.ok(
        env.every(
          (e) => e.paused && e.limit === (v3 ? 3 : 5) && e.ready[ceiling] === 2,
        ),
      );
      const compare = steps.at(-1)[1];
      await assert.rejects(
        run(compare, { snapshot: () => ({ issue: "invalid-mesh-03000" }) }),
        /invalid-mesh/,
      );
      env[1].ready[ceiling] = 1;
      assert.equal((await run(compare)).issue, "waiting-replication");
    },
  );

for (const [version, level] of [[2, 4], [3, 10], [3, 34]])
  test(
    "v" + version + " level " + level +
      " manifests check SQLite receipts, served gzip and exact admitted numerical windows",
    async (t) => {
      const v3 = version === 3;
      const { flightSnapshot } =
        await import("../deploy/lab-host/mesh-worker.mjs");
      const base = fs.mkdtempSync(path.join(os.tmpdir(), "auto-snapshot-"));
      const dir = path.join(base, "meshes-v" + version);
      fs.mkdirSync(dir);
      const db = new DatabaseSync(path.join(dir, "inventory.sqlite"));
      t.after(() => {
        db.close();
        fs.rmSync(base, { recursive: true, force: true });
      });
      const code = "03".padEnd(level, "0");
      const { create_window_reader_v3 } =
        await import("@fracto/sdk/terrain/Window.js");
      const { encode_window_mesh } =
        await import("@fracto/sdk/terrain/Cache.js");
      const window = await (
        v3 ? create_window_reader_v3 : create_window_reader
      )({
        source_generation: "remote-default",
        has: (c) => c === code,
        read_tile: () =>
          Array.from({ length: 256 }, () => Array(256).fill([0, 300])),
      })(code);
      const m = window.metadata,
        data = v3
          ? encode_window_mesh(window).compressed
          : gzipSync(pack_terrain_mesh_v2(window)),
        sha = hash(data);
      const coverage = hash(code + "\n"),
        windows = hash(code + " " + m.window_sha256 + "\n");
      const fresh = {
        ...stamp,
        namespace: m.namespace,
        last: level,
        ...(v3 && { schema: 3 }),
        counts: { 3: 2, [level]: 1 },
        extensions: [{ level, coverage, windows }],
      };
      db.exec(
        "CREATE TABLE inventory_values(collection TEXT,key TEXT,value TEXT); CREATE TABLE meshes(code TEXT,level INTEGER,status TEXT,bytes INTEGER,sha256 TEXT,namespace TEXT,neighbor_mask INTEGER,window_sha256 TEXT)",
      );
      const put = db.prepare("INSERT INTO inventory_values VALUES(?,?,?)");
      put.run("meta", "revision", "3");
      put.run("meta", "fresh-v" + version, JSON.stringify(fresh));
      put.run(
        "validations",
        code,
        JSON.stringify({
          version,
          namespace: m.namespace,
          sha256: sha,
          window_sha256: m.window_sha256,
          neighbor_mask: m.neighbor_mask,
        }),
      );
      db.prepare("INSERT INTO meshes VALUES(?,?,'ready',?,?,?,?,?)").run(
        code,
        level,
        data.length,
        sha,
        m.namespace,
        m.neighbor_mask,
        m.window_sha256,
      );
      let file = data,
        wrong = false;
      const request = async (url) => {
        if (url.includes("/admitted-coverage?")) {
          if (level > 10)
            return Response.json({
              namespace: fresh.namespace,
              level,
              shortcodes:
                wrong && url.startsWith(peer) ? "0".repeat(level) : code,
            });
          const bits = Buffer.alloc(65536);
          const index = parseInt(code, 4);
          bits[index >> 3] |= 1 << (index & 7);
          if (wrong && url.startsWith(peer)) bits[0] ^= 1;
          return Response.json({
            namespace: fresh.namespace,
            level,
            bitmap: bits.toString("base64"),
          });
        }
        if (url.includes("/tile_availability?")) {
          const list = new URL(url).searchParams.get("short_codes").split(",");
          return Response.json({
            availability: Object.fromEntries(
              list.map((c) => [
                c,
                c === code && !(wrong && url.startsWith(peer)),
              ]),
            ),
          });
        }
        if (url.endsWith("mesh-production")) {
          const receiver = url.startsWith(peer);
          return Response.json({
            ...p,
            fresh,
            ready: 3,
            assigned_levels: receiver
              ? []
              : Array.from({ length: level - 2 }, (_, i) => i + 3),
            replication: {
              settings: {
                direction: receiver ? "receive" : "send",
                enabled: true,
              },
              stats: { pending: 0, conflicts: 0 },
            },
          });
        }
        assert.ok(new URL(url).pathname.endsWith("/meshes/" + code));
        return new Response(file);
      };
      const snapshot = () =>
        flightSnapshot(level, "manifest", base, request, version);
      const a = await snapshot(),
        b = await verifyReplicas(request, level);
      assert.equal(a.count, 1);
      assert.equal(a.digest, b.sha256);
      assert.equal(a.bytes, data.length);
      assert.equal(a.coverage, coverage);
      assert.equal(a.windows, windows);
      wrong = true;
      await assert.rejects(
        verifyReplicas(request, level),
        /Index differs at 0300|Admitted coverage differs/,
      );
      wrong = false;
      await assert.rejects(verifyReplicas(request, v3 ? 35 : 6));
      file = Buffer.from("bad gzip");
      const receipts = () => flightSnapshot(level, "receipts", base, () => {
        throw Error("automatic comparison must not fetch any file");
      }, version);
      if (v3) {
        const recorded = await receipts();
        for (const key of ["digest", "bytes", "count", "coverage", "windows", "revision"])
          assert.equal(recorded[key], a[key]);
      }
      assert.equal((await snapshot()).issue, "invalid-mesh-" + code);
      file = data;
      if (v3) {
        db.prepare("UPDATE meshes SET sha256=?").run("f".repeat(64));
        assert.equal((await receipts()).issue, "invalid-mesh-" + code);
        db.prepare("UPDATE meshes SET sha256=?").run(sha);
      }
      db.exec("DELETE FROM inventory_values WHERE collection='validations'");
      if (v3) assert.equal((await receipts()).issue, "invalid-mesh-" + code);
      assert.equal((await snapshot()).issue, "invalid-mesh-" + code);
    },
  );

test("equal sized numerical indexes still identify every differing code", async () => {
  const { differingCodes } = await import("../deploy/lab-host/mesh-worker.mjs");
  const available = (only) => (route) => {
    const codes = route.split("=")[1].split(",");
    assert.equal(codes.length, 32);
    return {
      availability: Object.fromEntries(codes.map((c) => [c, c === only])),
    };
  };
  assert.deepEqual(
    await differingCodes(5, available("00001"), available("13333")),
    ["owner-00001", "replica-13333"],
  );
  await assert.rejects(
    differingCodes(4, available("0000"), () => ({})),
    /bad-index-0000/,
  );
});

test("G6 activation requires explicit paired v3 configuration and admits only level 3", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g6-launch-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = randomUUID(),
    binding = hash("pair"),
    proof = hash("inputs");
  const rows = roster.map((r) => ({
    ...r,
    schema: 3,
    profile: { version: 3 },
    run,
    binding,
    proof,
    ceiling: 5,
  }));
  fs.mkdirSync(path.join(dir, "v3"));
  fs.writeFileSync(path.join(dir, "v3", "roster.json"), JSON.stringify(rows));
  fs.writeFileSync(path.join(dir, "roster.json"), JSON.stringify(roster));
  const start = (launch) => {
    const args = [];
    fs.writeFileSync(path.join(dir, "launch.json"), JSON.stringify(launch));
    configure_mesh_launch("fracto-tiles-server", { ...env }, args, dir);
    return args;
  };
  assert.match(
    start({ mode: "fresh-level-3", host: owner, release })[0],
    /^--mesh-v2=/,
  );
  const launch = {
    mode: "fresh-v3",
    host: owner,
    release,
    run,
    binding,
    proof,
    replicaMaxLevel: 3,
  };
  assert.throws(() => start({ ...launch, run: randomUUID() }));
  assert.throws(() => start({ ...launch, replicaMaxLevel: 5 }));
  assert.deepEqual(start(launch), [
    "--mesh-v3=" + [release, run, binding, proof, 3, 5].join(":"),
    "--mesh-roster=" + path.join(dir, "v3", "roster.json"),
  ]);
});
