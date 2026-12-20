import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  flight,
  hash,
  version,
  write,
  workflows,
  repos,
} from "../deploy/lab-host/common.mjs";
import { Journal, roots } from "../deploy/lab-host/jobs.mjs";
import { fingerprint, maintenance } from "../deploy/lab-host/workflow.mjs";
import {
  runningStore,
  verifyEmptyStore,
  freshStep,
  checkStopped,
  stoppedArgs,
  resumeLevel,
  track,
  frozenSummary,
} from "../deploy/lab-host/mesh-worker.mjs";
import { empty } from "../deploy/lab-host/inspect.mjs";
import { pair } from "../scripts/mesh_m3.mjs";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import { TERRAIN_MESH_PROFILE_V2 } from "@fracto/sdk/terrain/Profile.js";
const release = hash("checked"),
  namespace = terrain_namespace({
    source_generation: "remote-default",
    terrain_profile: TERRAIN_MESH_PROFILE_V2,
  }),
  codes = ["010", "011"],
  coverage = hash("010\n011\n");
const hosts = Object.keys(flight),
  [owner, witness] = hosts;
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-h2-"));
  t.after(() => {
    t.closeDb?.();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
function setup(t) {
  const home = fixture(t),
    file = path.join(home, "runs.db");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let now = Date.now();
  const commits = Object.fromEntries(
    repos.map((n) => [n, hash(n).slice(0, 40)]),
  );
  const open = () =>
    new Journal(
      file,
      { release, commits, workflows },
      () => now,
      () => maintenance(home, release, now),
    );
  let journal = open();
  t.closeDb = () => journal.close();
  const registry = {
    agents: Object.fromEntries(
      hosts.map((id) => [
        id,
        { enabled: true, ip: flight[id], cert: hash(id) },
      ]),
    ),
  };
  const call = (a, action, b) => journal.dispatch(a, registry, action, b);
  const poll = (h) =>
    call(h, "poll", {
      version,
      release,
      engine: "ok",
      boot: hash(h),
      busy: false,
    }).workflow;
  hosts.forEach(poll);
  const unlock = () =>
    write(path.join(home, "maintenance.json"), {
      publicKey: publicKey.export({ type: "spki", format: "pem" }),
      release,
      until: now + 86400000,
    });
  let inspection;
  function readiness() {
    inspection = randomUUID();
    call("operator", "run", {
      operation: "mesh.check",
      group: "flight",
      id: inspection,
      release,
    });
    for (const h of hosts) {
      const { job } = call(h, "poll", {
        version,
        release,
        engine: "ok",
        boot: hash(h),
        busy: false,
      });
      const r = empty("ok");
      Object.assign(r, {
        local: commits,
        remote: commits,
        running: commits,
        clean: "ok",
        deployment: "ok",
        image: "ok",
        engine: "ok",
        ready: "ok",
        git: "ok",
        context: "ok",
        marker: "ok",
        mode: "compose",
      });
      Object.assign(r.runtime, {
        session: randomUUID(),
        running: "sha256:" + hash(h),
        record: "sha256:" + hash(h),
        agentNode: "24.12.0",
        windowsNode: "24.12.0",
        imageNode: "22.24.0",
      });
      r.mesh = {
        profile: 1,
        levels: [12],
        idle: true,
        paused: true,
        codes,
        freeze: "mismatch",
        survey: "stale",
        sharing: "ok",
        windows: null,
        current: {
          state: hash(h),
          source: hash(h),
          windows: hash("windows"),
          generator: hash("generator"),
          cold: [],
          invalid: [],
          free: 4 * 2 ** 30,
          reserve: 2 ** 30,
          issues: [],
        },
      };
      call(h, "finish", { id: inspection, lease: job.lease, result: r });
    }
  }
  const plan = (name) =>
    call("operator", "workflow", {
      operation: "mesh." + name,
      ...(name === "prepare" ? { inspection } : {}),
    }).plan;
  const ticket = (p) => ({
    plan: p,
    signature:
      p.operation === "mesh.report"
        ? null
        : sign(null, Buffer.from(JSON.stringify(p)), privateKey).toString(
            "base64",
          ),
  });
  const submit = (b) => call("operator", "submit", b);
  const details = (id) => call("observer", "status", { id });
  const servers = hosts.map(() => randomUUID());
  const job = randomUUID();
  const answer = (p, h, name, stage) => {
    const c = p.context,
      f = c.frozen?.[h];
    const proof = {
      level: 4,
      namespace,
      release,
      previous: coverage,
      coverage: hash("level4"),
      windows: hash("next"),
      count: 10,
    };
    switch (name) {
      case "recheck":
        return { installation: hash(h), member: randomUUID() };
      case "freeze":
      case "report":
        return {
          installation: hash(h),
          member: hash(h),
          image: "sha256:" + hash(h),
          audit: hash("audit"),
          survey: hash("survey"),
          sources: hash("sources"),
          windows: hash("windows"),
          inventory: 34,
          missingSources: 4,
          qualified: true,
          holds: 0,
          outbox: 2,
          paused: true,
          codes,
        };
      case "confirm":
        return f;
      case "rehearse":
      case "restored":
      case "audit":
        return { sha256: hash(h) };
      case "initialize":
        return {
          host: flight[h],
          image: f.image,
          audit: f.audit,
          windows: f.windows,
          roots: codes,
          receipt: {
            server: servers[hosts.indexOf(h)],
            paused: true,
            release,
            source: "remote-default",
            layout: "shortcode",
            first: 3,
            last: 3,
            coverage,
            counts: { 3: 2 },
            namespace,
            missing_roots: roots.filter((x) => !codes.includes(x)),
          },
        };
      case "receipts":
        return c.receipts[h];
      case "arm":
      case "armed":
        return {
          sha256: fingerprint(hosts.map((id) => c.receipts[id].receipt)),
        };
      case "assigned":
      case "verify":
      case "position": {
        const prior =
          p.operation === "mesh.probe" || (name === "position" && h === owner);
        const level = prior ? 3 : p.level;
        return {
          assigned: name === "assigned" || (name === "position" && prior),
          level,
          coverage: level === 3 ? coverage : proof.coverage,
          total: level === 3 ? 2 : 10,
          ready:
            h === witness ||
            level === 4 ||
            p.operation === "mesh.activate" ||
            p.operation === "mesh.assign" ||
            (p.operation === "mesh.begin" && stage === 0)
              ? 0
              : 2,
        };
      }
      case "begin":
      case "track":
        return { job };
      case "probe":
      case "admit":
      case "preview":
      case "resume":
        return proof;
      default:
        return { ok: true };
    }
  };
  function run(op, alter = (n, h, x) => x) {
    const p = plan(op),
      b = ticket(p);
    let r = submit(b);
    const order = [];
    for (let i = 0; !r.done && i < 15; i++) {
      for (const h of hosts) {
        const j = poll(h);
        if (!j) continue;
        const n = r.steps[j.stage].find((s) => s.host === h).name;
        order.push(n + ":" + h);
        const result = alter(n, h, answer(p, h, n, j.stage));
        const msg = { id: p.id, lease: j.lease, stage: j.stage, result };
        assert.equal(call(h, "record", msg).accepted, true);
        assert.equal(call(h, "record", msg).accepted, true);
      }
      r = details(p.id);
    }
    assert.equal(r.done, true);
    assert.deepEqual(submit(b), r);
    return { ...r, order };
  }
  return {
    home,
    readiness,
    unlock,
    call,
    poll,
    plan,
    ticket,
    submit,
    details,
    answer,
    run,
    advance: (ms) => (now += ms),
    restart() {
      journal.close();
      journal = open();
    },
  };
}
test("H2 offline approval signs only the reviewed plan, with no private material in the grant", (t) => {
  const f = setup(t),
    dir = f.home;
  const key = path.join(dir, "approval.key"),
    input = path.join(dir, "plan.json"),
    out = path.join(dir, "approval.json");
  const cli = (...args) =>
    execFileSync(
      process.execPath,
      ["deploy/lab-host/approve-mesh.mjs", ...args],
      { encoding: "utf8", stdio: "pipe" },
    );
  const pub = JSON.parse(cli("keygen", key));
  write(path.join(dir, "maintenance.json"), {
    ...pub,
    release,
    until: Date.now() + 7200000,
  });
  const p = f.plan("freeze");
  write(input, p);
  assert.throws(() => cli("sign", key, input, hash("other"), out));
  cli("sign", key, input, fingerprint(p), out);
  const ticket = JSON.parse(fs.readFileSync(out));
  assert.deepEqual(Object.keys(ticket), ["plan", "signature"]);
  assert.equal(f.submit(ticket).state, "running");
});
test("H2 reports require both frozen hosts and expose only validated evidence", (t) => {
  const f = setup(t);
  const long = f.plan("report");
  long.expires++;
  assert.throws(() => f.submit(f.ticket(long)), /stale-plan/);
  const report = f.run("report", (name, h, x) =>
    h === owner ? x : { ...x, windows: hash("different") },
  );
  assert.equal(report.state, "blocked");
  assert.throws(() => f.plan("rehearse"));
  const valid = f.run("report");
  assert.equal(valid.ok, true);
  assert.equal(valid.context.missing.length, 30);
  const b = f.ticket(f.plan("rehearse"));
  assert.throws(() => f.submit(b));
  f.unlock();
  assert.throws(() => f.call("observer", "submit", b));
  assert.throws(() => f.submit({ ...b, signature: null }));
  assert.throws(() =>
    f.submit({ ...b, plan: { ...b.plan, operation: "mesh.arm" } }),
  );
  assert.throws(() =>
    f.submit(f.ticket({ ...b.plan, previous: hash("wrong") })),
  );
  assert.throws(() => f.submit(f.ticket({ ...b.plan, expires: 0 })));
  f.advance(50000);
  assert.throws(() => f.submit(b));
});
test("H2 coordinator restart, dropped replies, replay, cancellation and hold", (t) => {
  const f = setup(t);
  f.unlock();
  const b = f.ticket(f.plan("freeze")),
    { id } = f.submit(b);
  const j = f.poll(owner);
  f.restart();
  assert.equal(f.poll(owner), undefined);
  const msg = { id, stage: 0, lease: j.lease, result: { ok: true } };
  assert.throws(() => f.call(witness, "record", msg));
  assert.throws(() =>
    f.call(owner, "record", { ...msg, result: { ok: true, token: "private" } }),
  );
  f.call(owner, "record", msg);
  f.restart();
  const page = f.call("observer", "events", { id, after: 0 });
  assert.deepEqual(
    page.events.map((e) => e.actor),
    ["operator", owner, owner],
  );
  assert.ok(!JSON.stringify(page).includes(j.lease));
  f.call(owner, "record", msg);
  assert.deepEqual(
    f.call("observer", "events", { id, after: page.after }).events,
    [],
  );
  assert.throws(() => f.call(owner, "record", { ...msg, result: null }));
  fs.writeFileSync(path.join(f.home, "HOLD"), "");
  assert.equal(f.poll(witness), undefined);
  assert.equal(f.details(id).state, "blocked");
  assert.equal(f.submit(b).state, "blocked");
  const r = f.submit(f.ticket(f.plan("report")));
  assert.equal(f.call("operator", "cancel", { id: r.id }).state, "cancelled");
});
test("H2 offline peer halts barriers and lease expiry never relaunches", (t) => {
  const f = setup(t);
  f.unlock();
  const b = f.ticket(f.plan("freeze")),
    r = f.submit(b);
  f.poll(owner);
  f.advance(46000);
  assert.equal(f.poll(owner), undefined);
  f.advance(3600000);
  f.restart();
  assert.equal(f.details(r.id).state, "uncertain");
  assert.equal(f.poll(owner), undefined);
  assert.equal(f.submit(b).state, "uncertain");
});
test("H2 interrupted arm leaves both installations stopped and denies start", (t) => {
  const f = setup(t);
  f.unlock();
  for (const n of ["report", "rehearse", "initialize"])
    assert.equal(f.run(n).ok, true);
  const r = f.run("arm", (n, h, x) =>
    n === "arm" && h === witness ? null : x,
  );
  assert.equal(r.recovery, "keep-both-stopped-review-disarm");
  f.restart();
  assert.throws(() => f.plan("start"));
  assert.throws(() => f.plan("arm"));
});
test("H2 bad receipts cannot cross the initialization barrier", (t) => {
  const f = setup(t);
  f.unlock();
  for (const n of ["freeze", "rehearse"]) assert.equal(f.run(n).ok, true);
  let server;
  const r = f.run("initialize", (n, h, x) => {
    if (n === "initialize") {
      server ??= x.receipt.server;
      x.receipt.server = server;
    }
    return x;
  });
  assert.equal(r.ok, false);
  assert.throws(() => f.plan("arm"));
  assert.throws(() => f.plan("start"));
});
test("H2 durable two-member workflow, owner batch, witness-first partial admission and recovery", (t) => {
  const f = setup(t);
  f.unlock();
  for (const op of [
    "report",
    "rehearse",
    "initialize",
    "arm",
    "start",
    "assign",
    "begin",
    "audit",
    "probe",
  ]) {
    const r = f.run(op);
    assert.equal(r.ok, true, op);
    if (op === "initialize")
      assert.equal(
        pair(Object.values(r.context.receipts), release)[0].coverage,
        coverage,
      );
    if (op === "begin")
      assert.deepEqual(
        r.order.filter((x) => /^(begin|track):/.test(x)),
        ["begin:lab98", "track:lab98"],
      );
    if (op === "probe")
      assert.deepEqual(r.order.slice(-2), ["probe:lab98", "probe:lab182"]);
  }
  const failed = f.run("admit", (n, h, x) =>
    n === "admit" && h === owner ? null : x,
  );
  assert.equal(failed.state, "uncertain");
  assert.deepEqual(failed.order.slice(-2), ["admit:lab182", "admit:lab98"]);
  f.restart();
  assert.throws(() => f.plan("assign"));
  const r = f.run("resume");
  assert.equal(r.ok, true);
  assert.deepEqual(r.order.slice(0, 3), [
    "position:lab98",
    "position:lab182",
    "resume:lab98",
  ]);
  assert.deepEqual(r.order.slice(3).sort(), ["verify:lab182", "verify:lab98"]);
  assert.equal(f.plan("assign").level, 4);
  assert.throws(() => f.plan("probe"));
});
test("H2 probe mismatch blocks admission", (t) => {
  const f = setup(t);
  f.unlock();
  for (const op of [
    "report",
    "rehearse",
    "initialize",
    "arm",
    "start",
    "assign",
    "begin",
    "audit",
  ])
    f.run(op);
  const r = f.run("probe", (n, h, x) =>
    n === "probe" && h === witness ? { ...x, windows: hash("different") } : x,
  );
  assert.equal(r.ok, false);
  assert.throws(() => f.plan("admit"));
});
test("H2 can audit a complete assignment and cannot resume until outstanding admission has returned", (t) => {
  const f = setup(t);
  f.unlock();
  for (const op of ["report", "rehearse", "initialize", "arm", "start"])
    assert.ok(f.run(op).ok);
  assert.ok(
    f.run("assign", (name, id, x) =>
      name === "assigned" && id === owner ? { ...x, ready: x.total } : x,
    ).ok,
  );
  assert.throws(() => f.plan("begin"), /level-complete/);
  assert.ok(f.run("audit").ok);
  assert.ok(f.run("probe").ok);
  const plan = f.plan("admit"),
    { id } = f.submit(f.ticket(plan));
  const respond = (h, j, name) =>
    f.call(h, "record", {
      id,
      stage: j.stage,
      lease: j.lease,
      result: f.answer(plan, h, name, j.stage),
    });
  for (const h of hosts) respond(h, f.poll(h), "preview");
  respond(witness, f.poll(witness), "admit");
  const pending = f.poll(owner);
  assert.equal(f.call("operator", "cancel", { id }).state, "uncertain");
  assert.throws(() => f.plan("resume"));
  respond(owner, pending, "admit");
  assert.equal(f.plan("resume").level, 4);
});
test("H2 owner recovery checks durable admission before repeating any effect and tracks only its own job", async () => {
  const proof = { level: 4 },
    p = { fresh: { last: 3 } },
    effects = [];
  const run = (op) => {
    effects.push(op);
    if (op === "probe") p.flight_preview = proof;
    else p.fresh = { last: 4, extensions: [proof] };
  };
  for (let n = 0; n < 2; n++) await resumeLevel(4, proof, () => p, run);
  assert.deepEqual(effects, ["probe", "admit"]);
  const job = {
    id: randomUUID(),
    namespace,
    level: 3,
    total: 1,
    processed: 1,
    status: "completed",
  };
  const read = () =>
    track(job.id, 3, namespace, () => ({ job }), Date.now() + 10000);
  assert.deepEqual(await read(), { job: job.id });
  job.status = "failed";
  await assert.rejects(read());
});
test("H2 disposable survey redacts paths and rejects changed live state", async (t) => {
  const dir = fixture(t),
    info = { host: flight.lab98, volumes: { private: "never-return" } },
    live = { inventory: { total: 12 }, paused: true };
  const report = {
    before: live,
    state: { server: "member", roots: codes, outbox: [] },
    audit_sha256: hash("audit"),
    missingSources: 2,
  };
  for (const [n, x] of Object.entries({
    survey: report,
    audit: {},
    sources: { codes, windows: hash("w"), frozen: live },
  }))
    write(path.join(dir, n + ".json"), x);
  const summary = (x) =>
    frozenSummary(
      dir,
      info,
      {},
      {
        loadSurvey: () => ({ report }),
        hashFile: (file) => hash(fs.readFileSync(file)),
      },
      { frozenEvidence() {} },
      x,
    );
  assert.ok(!JSON.stringify(await summary(live)).includes("never-return"));
  await assert.rejects(summary({ ...live, paused: false }));
});

test("P2 requires current paired evidence and separate signed preparation and activation", (t) => {
  const f = setup(t);
  assert.throws(() => f.plan("prepare"));
  f.readiness();
  assert.throws(
    () => f.submit(f.ticket(f.plan("prepare"))),
    /maintenance.json/,
  );
  f.unlock();
  const grant = f.ticket(f.plan("prepare"));
  grant.plan.context.frozen.lab98.windows = hash("replacement");
  assert.throws(() => f.submit(grant), /approval/);
  assert.throws(() => f.plan("activate"));
  const first = f.run("prepare");
  assert.equal(first.ok, true);
  assert.deepEqual(
    first.order,
    ["recheck", "stop", "vacant", "initialize"].flatMap((n) =>
      hosts.map((h) => n + ":" + h),
    ),
  );
  f.restart();
  for (const name of ["start", "arm", "initialize", "assign", "prepare"])
    assert.throws(() => f.plan(name));
  const p = f.plan("activate");
  assert.deepEqual(p.context.receipts, first.context.receipts);
  assert.throws(() => f.submit({ plan: p, signature: null }), /approval/);
  const activated = f.run("activate");
  assert.ok(activated.ok);
  assert.deepEqual(
    activated.order,
    ["receipts", "arm", "armed", "start", "verify"].flatMap((n) =>
      hosts.map((h) => n + ":" + h),
    ),
  );
  assert.equal(f.plan("assign").level, 3);
});
test("P2 expired P1 cannot start preparation", (t) => {
  const f = setup(t);
  f.unlock();
  f.readiness();
  const p = f.ticket(f.plan("prepare"));
  f.advance(300001);
  hosts.forEach(f.poll);
  assert.throws(() => f.submit(p), /fresh-exact/);
});
for (const host of hosts)
  for (const step of ["stop", "vacant", "initialize", "arm", "start"]) {
    test(
      "P2 interrupted " +
        step +
        " on " +
        host +
        " records progress without retry or later work",
      (t) => {
        const f = setup(t);
        f.unlock();
        f.readiness();
        const prepare = !["arm", "start"].includes(step);
        if (!prepare) f.run("prepare");
        const r = f.run(prepare ? "prepare" : "activate", (n, h, x) =>
          n === step && host === h ? null : x,
        );
        assert.equal(r.state, "uncertain");
        assert.equal(
          r.steps[r.stage].find((s) => s.host === host).state,
          "uncertain",
        );
        assert.ok(
          r.steps
            .slice(r.stage + 1)
            .flat()
            .every((s) => s.state === "queued"),
        );
        f.restart();
        assert.deepEqual(
          f.details(r.id),
          Object.fromEntries(Object.entries(r).filter(([k]) => k !== "order")),
        );
        for (const n of ["prepare", "activate", "assign"])
          assert.throws(() => f.plan(n));
      },
    );
  }
test("P2 offline source and vacancy checks reject substitutions, occupied destinations and low disk", () => {
  const f = {
    codes,
    source: hash("source"),
    windows: hash("windows"),
    generator: hash("gen"),
    required: 100,
  };
  const current = {
    ...f,
    free: 100,
    generation: "gen-3",
    invalid: [],
    cold: [],
    issues: [],
    store: null,
  };
  assert.equal(checkStopped(f, current), "gen-3");
  for (const patch of [
    { codes: [] },
    { windows: hash("other") },
    { generator: null },
    { source: hash("rotated") },
    { store: hash("existing") },
    { free: 99 },
    { invalid: ["010"] },
    { cold: ["011"] },
    { issues: ["source-changed"] },
    { generation: "../v1" },
  ])
    assert.throws(() => checkStopped(f, { ...current, ...patch }));
  assert.throws(() =>
    checkStopped(f, { ...current, store: hash("edited") }, hash("created")),
  );
  const args = stoppedArgs({
    volumes: {
      tiles: "numerical",
      index: "level-index",
      configuration: "private",
    },
    image: "local",
  });
  const mounts = args.filter((a) => a.startsWith("type=volume"));
  assert.equal(mounts.length, 2);
  assert.ok(
    mounts.every((m) => m.includes(",readonly,") && !m.includes("private")),
  );
  assert.ok(args.includes("--network=none") && args.includes("--pull=never"));
});

test("P2 worker checks local evidence across stop, creates once and refuses store substitution before arming", async (t) => {
  const f = setup(t);
  f.unlock();
  f.readiness();
  const plan = f.plan("prepare");
  const info = {
    host: flight[owner],
    id: hash("container"),
    image: "sha256:" + hash(owner),
    minimum: 1,
    volumes: { tiles: "tiles", index: "index", configuration: "configuration" },
  };
  const root = f.home;
  fs.mkdirSync(path.join(root, "config"));
  const local = {
    id: randomUUID(),
    boot_id: randomUUID(),
    revision: 1,
    membership_revision: "v1",
    busy: false,
    pending: false,
    membership_pending: false,
  };
  const live = { paused: true, workers: { active: 0, waiting: 0 } };
  const expected = plan.context.frozen[owner];
  expected.state = fingerprint([
    info.id,
    live,
    [local.boot_id, local.revision, local.membership_revision],
  ]);
  const get = async (port, route) =>
    ({
      "mesh-levels/status": { local },
      "mesh-sync/peers": { peers: ["http://" + flight[witness] + ":3000"] },
      "mesh-sharing/status": {
        settings: { enabled: false },
        stats: { active: 0 },
      },
    })[route];
  const input = {
    codes,
    windows: expected.windows,
    source: expected.source,
    generator: expected.generator,
    issues: [],
    invalid: [],
    cold: [],
    free: expected.required,
    generation: "active",
    store: null,
  };
  let stopped = false,
    created = 0;
  const tools = {
    installation: () => info,
    live: async () => live,
    offline: () => assert.ok(stopped),
  };
  const m3 = {
    inspect: () => {},
    initArgs: (i, r, g) => {
      assert.equal(g, "active");
      return ["init"];
    },
    pair,
  };
  const service = (action) => {
    assert.equal(action, "stop");
    stopped = true;
  };
  const docker = (action, ...args) => {
    if (action === "init") {
      assert.ok(stopped);
      created++;
      input.store = hash("new store");
      return JSON.stringify(f.answer(plan, owner, "initialize").receipt);
    }
    assert.equal(action, stopped ? "run" : "exec");
    return JSON.stringify(input);
  };
  const step = (name, p = plan) =>
    freshStep({
      home: f.home,
      ticket: { host: owner, plan: p },
      name,
      tools,
      m3,
      info,
      guard: () => {},
      docker,
      service,
      root,
      get,
    });
  const record = await step("recheck");
  write(path.join(root, "step-" + plan.id + "-0.json"), { result: record });
  input.codes = ["010"];
  await assert.rejects(step("stop"), /p1-coverage-changed/);
  input.codes = codes;
  local.busy = true;
  await assert.rejects(step("stop"));
  assert.equal(stopped, false);
  local.busy = false;
  await step("stop");
  input.store = hash("occupied");
  await assert.rejects(step("vacant"));
  await assert.rejects(step("initialize"));
  assert.equal(created, 0);
  input.store = null;
  await step("vacant");
  input.windows = hash("changed");
  await assert.rejects(step("initialize"));
  input.windows = expected.windows;
  const proof = await step("initialize");
  assert.equal(created, 1);
  await assert.rejects(step("initialize"));
  const context = structuredClone(plan.context);
  Object.assign(context.frozen[owner], record);
  context.preparation = plan.id;
  context.receipts = {
    [owner]: proof,
    [witness]: f.answer(plan, witness, "initialize"),
  };
  const activate = {
    ...plan,
    id: randomUUID(),
    operation: "mesh.activate",
    context,
  };
  assert.deepEqual(await step("receipts", activate), proof);
  input.store = hash("replaced");
  await assert.rejects(step("arm", activate), /changed-store/);
  assert.equal(created, 1);
  assert.deepEqual(fs.readdirSync(path.join(root, "config")), []);
});

test("P2 fixed offline probe rebuilds level-3 windows without the v1 journal or network", (t) => {
  const base = fixture(t);
  const index = path.join(base, "index"),
    tiles = path.join(base, "tiles");
  const dir = path.join(index, "generations", "first", "manifest", "indexed");
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(tiles);
  fs.writeFileSync(path.join(index, "CURRENT"), "first");
  fs.writeFileSync(path.join(index, "generations", "first", "COMPLETE"), "");
  write(path.join(dir, "packet_manifest.json"), {
    packet_files: ["level3.json"],
    tile_count: 1,
  });
  write(path.join(dir, "level3.json"), {
    level: 3,
    columns: [{ left: -1, tiles: [{ short_code: "030", bottom: 0.5 }] }],
  });
  const tile = Array.from({ length: 256 }, () => Array(256).fill([1, 20]));
  fs.writeFileSync(path.join(tiles, "030.gz"), gzipSync(JSON.stringify(tile)));
  const env = {
    ...process.env,
    FRACTO_TILE_INDEX_DIR: index,
    FRACTO_TILE_DATA_DIR: tiles,
    FRACTO_TILE_SOURCE_MODE: "remote-cache",
  };
  delete env.FRACTO_TILE_INDEX_GENERATION_DIR;
  const run = (code) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", code], {
      encoding: "utf8",
      env,
      windowsHide: true,
      stdio: "pipe",
    })
      .trim()
      .split("\n")
      .at(-1);
  run(
    "import {build_tile_index_cache} from '@fracto/sdk/FractoTileIndexCache.js';build_tile_index_cache()",
  );
  const probe = () =>
    JSON.parse(
      run(
        stoppedArgs({ volumes: { tiles: "tiles", index: "index" } })
          .at(-1)
          .replaceAll("/var/lib/fracto", base.replaceAll("\\", "/")),
      ),
    );
  const actual = probe();
  assert.deepEqual(actual.codes, ["030"]);
  assert.equal(actual.generation, "first");
  assert.ok(actual.generator && actual.windows && actual.source);
  assert.deepEqual(actual.issues, []);
  assert.deepEqual(fs.readdirSync(tiles), ["030.gz"]);
  fs.mkdirSync(path.join(tiles, "meshes-v2"));
  assert.throws(probe, /occupied-or-unsafe-store/);
});
test("P2 verifies HTTP inventory against the empty v2 database and level policy, never v1", async (t) => {
  const base = fixture(t);
  fs.mkdirSync(path.join(base, "meshes"));
  fs.writeFileSync(path.join(base, "meshes", "inventory.sqlite"), "legacy");
  await assert.rejects(runningStore(base));
  const dir = path.join(base, "meshes-v2");
  fs.mkdirSync(dir);
  const sql = new DatabaseSync(path.join(dir, "inventory.sqlite"));
  const roster = hosts.map(() => ({ server: randomUUID() }));
  const epoch = randomUUID(),
    stamp = { namespace, coverage, release },
    server = roster[1].server;
  try {
    sql.exec(
      "CREATE TABLE inventory_values(collection,key,value); CREATE TABLE meshes(code); CREATE TABLE mesh_level_claims(level)",
    );
    const add = (c, k, v) =>
      sql
        .prepare("INSERT INTO inventory_values VALUES(?,?,?)")
        .run(c, k, JSON.stringify(v));
    for (const [k, v] of Object.entries({
      schema: 2,
      epoch,
      "fresh-v2": stamp,
      "flight-owner": roster[0].server,
      "fresh-members": roster.map((r) => r.server).sort(),
    }))
      add("meta", k, v);
    add("mesh-production-settings", "policy-v1", {
      server_id: server,
      levels: [],
    });
    add("mesh-targets", namespace, {
      paused: true,
      targets: [{ id: "flight", first: 3, last: 3, region: null }],
    });
  } finally {
    sql.close();
  }
  const actual = await runningStore(base);
  const verify = (patch) =>
    verifyEmptyStore(
      { ...actual, ...patch },
      { total: 0, namespace, inventory_epoch: epoch },
      stamp,
      roster,
      server,
    );
  verify({});
  for (const patch of [
    { epoch: randomUUID() },
    { empty: false },
    { members: [] },
    { levels: [3] },
    { server: randomUUID() },
    { queue: { paused: false } },
  ])
    assert.throws(() => verify(patch));
  assert.equal(
    fs.readFileSync(path.join(base, "meshes", "inventory.sqlite"), "utf8"),
    "legacy",
  );
});
