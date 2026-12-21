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
