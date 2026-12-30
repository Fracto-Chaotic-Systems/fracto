import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { withdrawPreflight } from "../scripts/withdraw_v3_preflight.mjs";
import { reconcile } from "../scripts/reconcile_v3_deployment.mjs";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  marker,
  flight,
  hash,
  version,
  write,
  workflows,
  repos,
} from "../deploy/lab-host/common.mjs";
import {
  bundleVersion,
  predecessors,
  signApplication,
  contract,
  meshAuthority,
} from "../deploy/lab-host/listener.mjs";
import { Journal, roots } from "../deploy/lab-host/jobs.mjs";
import {
  activationOrigin, preparationOrigin, preparedApplication,
  pausedStartup,
  planSteps,
  cleanRelease,
  meshApproval,
  fingerprint,
  maintenance,
} from "../deploy/lab-host/workflow.mjs";
import {
  verifyLocalStart,
  cleanLevel3,
  cleanAdapter,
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
import {
  launchGate,
  replicaInventory,
  submitLevel,
  pair,
} from "../scripts/mesh_m3.mjs";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import { TERRAIN_MESH_PROFILE_V3 } from "@fracto/sdk/terrain/Profile.js";
const operator = generateKeyPairSync("rsa", { modulusLength: 3072 });
const release = hash("checked"),
  namespace = terrain_namespace({
    source_generation: "remote-default",
    terrain_profile: TERRAIN_MESH_PROFILE_V3,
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
const app = {
  fracto: "2c26f2242faf9ad0b9943e679e17ded7cdf378dd",
  "fracto-data-server": "8e3b64271bf017f3568dd0673ffce10bb641d251",
  "fracto-asset-server": "74791d4f482705f15e48a2eb0bb4b994dc369bb4",
  "fracto-admin-server": "f5df1710a69cf0e16d9184acce8a4ee85745f2bc",
  "fracto-ui": "fff808f425134f9891b0d2791ea594628e29844d",
  "fracto-tiles-server": "8a0d6bccafad4f21654847ad7c8e47852532bdac",
  "fracto-ai-server": "de4f190c367d2dcd1e2630a0ad8c5cfcc4c9e8c2",
};
const publisher = generateKeyPairSync("rsa", { modulusLength: 3072 });
function applicationProof(commits) {
  return signApplication(commits, publisher.privateKey.export({ type: "pkcs8", format: "pem" }));
}
function setup(t, clean = false) {
  const home = fixture(t),
    file = path.join(home, "runs.db");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let now = Date.now();
  const commits = Object.fromEntries(
    repos.map((n) => [n, hash(n).slice(0, 40)]),
  );
  if (clean)
    Object.assign(commits, app, { fracto: hash("enrolled").slice(0, 40) });
  const remote = { ...app, fracto: hash("signed").slice(0, 40) };
  const catalog = {
    release: clean ? marker(commits) : release,
    commits,
    workflows: clean ? [] : workflows,
  };
  const tools = {
    bundle: hash("tools"),
    tools: marker(remote),
    source: remote.fracto,
    enrollment: catalog.release,
  };
  const sessions = Object.fromEntries(hosts.map((h) => [h, randomUUID()]));
  const identity = { tools, policy: meshAuthority };
  const open = () => {
    const instance = new Journal(
      file,
      catalog,
      () => now,
      () => maintenance(home, release, now),
    );
    if (clean) {
      instance.work.gate = () => ({ clean: identity, key: operator.publicKey,
        publisher: publisher.publicKey.export({format:"jwk"}),
        applicationRecord: () => ({application: marker(remote)}) });
      instance.work.clean = () => instance.work.gate().clean;
    }
    return instance;
  };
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
  let listenerDigest = tools.bundle;
  let listenerVersion = bundleVersion;
  let trust = (h) => ({
    authority: fingerprint(identity),
    image: "sha256:" + hash(h),
  });
  const heartbeat = (h) => ({
    version,
    release: catalog.release,
    engine: "ok",
    boot: hash(h),
    ...(clean && {
      session: sessions[h],
      meshTrust: trust(h),
      agentNode: "24.12.0",
      listener: {
        info: {
          version: listenerVersion,
          session: sessions[h],
          digest: listenerDigest,
          contract,
        },
        readiness: "approval-required",
        receipt: null,
      },
    }),
    busy: false,
  });
  const poll = (h) => call(h, "poll", heartbeat(h)).workflow;
  hosts.forEach(poll);
  const unlock = () =>
    write(path.join(home, "maintenance.json"), {
      publicKey: publicKey.export({ type: "spki", format: "pem" }),
      release,
      until: now + 86400000,
    });
  let inspection;
  function readiness(change = () => {}) {
    inspection = randomUUID();
    call("operator", "run", {
      operation: "mesh.check",
      group: "flight",
      id: inspection,
      release: catalog.release,
    });
    for (const h of hosts) {
      const { job } = call(h, "poll", heartbeat(h));
      const r = empty("ok");
      Object.assign(r, {
        local: clean ? app : commits,
        remote: clean ? remote : commits,
        running: clean ? app : commits,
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
        session: sessions[h],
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
      change(r);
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
        : clean
          ? sign(
              "sha256",
              Buffer.from(JSON.stringify(meshApproval(p))),
              operator.privateKey,
            ).toString("base64")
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
            release: p.release,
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
    identity,
    readiness,
    catalog,
    remote,
    registry,
    report: () => journal.report(journal.load(inspection)),
    useGate: (gate) => {
      journal.work.gate = gate;
      journal.work.clean = () => gate().clean;
    },
    unlock,
    call,
    poll,
    plan,
    ticket,
    submit,
    details,
    answer,
    run,
    resumeObserved(run, observed) {
      return journal.dispatch("operator",registry,"workflow",{operation:"mesh.v3",control:"resume",run},observed);
    },
    recoveryPlan(digest, observed) {
      journal.listener = {
        acceptsFrozenHead: () => false,
        available: () => ({ target: { digest } }),
        plan: () => ({ ok: true }),
      };
      try {
        return journal.dispatch(
          "operator",
          registry,
          "listenerplan",
          { digest },
          observed,
        );
      } finally {
        delete journal.listener;
      }
    },
    useTrust(fn) {
      trust = fn;
      hosts.forEach(poll);
    },
    setBundle(value, activeVersion = bundleVersion) {
      listenerVersion = activeVersion;
      listenerDigest = value;
      hosts.forEach(poll);
    },
    reconnect() {
      for (const id of hosts) sessions[id] = randomUUID();
      hosts.forEach(poll);
    },
    advance: (ms) => (now += ms),
    restart() {
      journal.close();
      journal = open();
    },
  };
}
test("mesh-only clean start pins two paired inspections and separates each decision", (t) => {
  const f = setup(t, true);
  f.readiness();
  const g = f.identity;
  assert.throws(() => f.plan("prepare"), /repeat-paired/);
  f.readiness();
  const p = f.plan("prepare");
  assert.equal(p.release, cleanRelease);
  assert.equal(p.context.authority, fingerprint(g));
  for (const patch of [
    { level: 4 },
    { release: hash("wrong") },
    { operation: "mesh.freeze" },
    { members: { ...p.members, lab98: hash("another") } },
  ])
    assert.throws(() => f.submit(f.ticket({ ...p, ...patch })));
  assert.throws(() => f.plan("activate"));
  for (const op of ["prepare", "activate", "assign", "begin", "audit"]) {
    const result = f.run(op);
    assert.ok(result.ok, op);
  }
  assert.throws(() => f.plan("probe"), /outside-mesh-authority/);
  assert.throws(() => f.plan("prepare"));
});
test("mesh-only recovery binds the signed 1.10.0 start and can only verify both running stores", async (t) => {
  const f = setup(t, true);
  const next = f.identity.tools;
  const old = activationOrigin(f.identity);
  f.remote.fracto = old.tools.source;
  assert.equal(marker(f.remote), old.tools.tools);
  f.identity.tools = old.tools;
  f.setBundle(old.tools.bundle);
  f.readiness();
  f.readiness();
  f.run("prepare");
  const original = f.plan("activate");
  const recheck = (id = original.id) =>
    f.call("operator", "workflow", {
      operation: "mesh.activate",
      reverify: id,
    });
  assert.throws(() => recheck());
  let r = f.submit(f.ticket(original));
  for (const [stage, group] of r.steps.entries()) {
    const batch = hosts.map((h) => f.poll(h));
    for (const [j, h] of hosts.entries()) {
      const name = group[j].name;
      if (name === "verify" && j) assert.throws(() => recheck());
      const result =
        name === "verify" ? null : f.answer(original, h, name, stage);
      f.call(h, "record", {
        id: original.id,
        stage,
        lease: batch[j].lease,
        result,
      });
      write(path.join(f.home, "step-" + original.id + "-" + stage + ".json"), {
        id: original.id,
        stage,
        result,
      });
    }
  }
  assert.equal(f.details(original.id).state, "uncertain");
  f.identity.tools = next;
  assert.throws(
    () => f.setBundle(old.tools.bundle, "1.10.0"),
    /invalid-request/,
  );
  f.setBundle(hash("prior"), predecessors[0]);
  const head = { plan: original, state: "uncertain" };
  const probe = (patch = {}) =>
    pausedStartup(head, async (url) => {
      const { server, paused, ...fresh } =
        original.context.receipts[owner].receipt;
      const data = url.endsWith("mesh_inventory")
        ? {
            namespace: fresh.namespace,
            inventory_epoch: randomUUID(),
            total: 0,
            invalid: 0,
            stale: 0,
            ready: 0,
            levels: [],
          }
        : {
            enabled: true,
            fresh,
            job: null,
            assigned_levels: [],
            assignment_pending: false,
            workers: { active: 0, waiting: 0 },
            queue: {
              paused,
              targets: [{ id: "flight", first: 3, last: 3, region: null }],
              run: null,
              counting: false,
              scanning: null,
            },
          };
      return { ok: true, json: async () => ({ ...data, ...patch }) };
    });
  for (const patch of [
    { queue: { paused: false } },
    { assigned_levels: [3] },
    { job: {} },
    { total: 1 },
    { fresh: {} },
    { workers: { active: 1 } },
  ])
    await assert.rejects(probe(patch));
  const observed = await probe();
  assert.equal(observed, original.id);
  const info = (id) => ({
    authority: fingerprint(old),
    image: "sha256:" + hash(id),
  });
  f.useTrust(info);
  assert.throws(() => f.recoveryPlan(next.bundle));
  assert.throws(() => f.recoveryPlan(next.bundle, randomUUID()));
  assert.throws(() => f.recoveryPlan(hash("wrong"), observed));
  // The exceptional supervised handoff was restricted to 1.10.2.
  assert.throws(
    () => f.recoveryPlan(next.bundle, observed),
    /mesh-maintenance/,
  );
  f.useTrust((id) => ({ ...info(id), image: "sha256:" + hash("wrong") }));
  assert.throws(() => f.recoveryPlan(next.bundle, observed));
  f.useTrust((id) => ({ ...info(id), authority: fingerprint(f.identity) }));
  f.setBundle(next.bundle);
  f.advance(3700000);
  f.restart();
  f.reconnect();
  assert.throws(() => f.plan("assign"));
  assert.throws(() => f.plan("activate"));
  assert.throws(() => recheck(randomUUID()));
  next.trust = hash("changed-pin");
  assert.throws(() => recheck());
  delete next.trust;
  const { plan, steps } = recheck();
  assert.deepEqual(steps, [hosts.map((host) => ({ host, name: "verify" }))]);
  assert.equal(plan.context.reverify, original.id);
  assert.equal(plan.context.authority, fingerprint(f.identity));
  assert.notEqual(
    plan.context.frozen[owner].session,
    original.context.frozen[owner].session,
  );
  assert.throws(() => verifyLocalStart(f.home, plan, witness));
  write(path.join(f.home, "fresh-" + plan.context.preparation + ".json"), {
    proof: plan.context.receipts[witness],
    store: hash("db"),
  });
  verifyLocalStart(f.home, plan, witness);
  assert.throws(() => verifyLocalStart(f.home, plan, owner));
  assert.throws(() =>
    f.submit(
      f.ticket({
        ...plan,
        context: { ...plan.context, reverify: randomUUID() },
      }),
    ),
  );
  const ticket = f.ticket(plan);
  assert.deepEqual(
    f.submit(ticket).steps.map((g) => g.map((s) => s.name)),
    [["verify", "verify"]],
  );
  for (const h of hosts) {
    const j = f.poll(h);
    assert.equal(j.stage, 0);
    assert.equal(planSteps(j.plan)[0][0].name, "verify");
    f.call(h, "record", {
      id: plan.id,
      stage: 0,
      lease: j.lease,
      result: f.answer(plan, h, "verify", 0),
    });
  }
  assert.ok(f.details(plan.id).ok);
  assert.equal(f.details(original.id).state, "uncertain");
  assert.throws(() => recheck());
  for (const op of ["assign", "begin", "audit"]) assert.ok(f.run(op).ok);
});
test("mesh-only enrollment survives time and restarts, but evidence, signatures and sessions must be fresh", (t) => {
  const f = setup(t, true);
  f.readiness();
  const grant = f.identity;
  f.readiness();
  const old = f.ticket(f.plan("prepare"));
  assert.throws(
    () => f.submit(f.ticket({ ...old.plan, expires: old.plan.expires + 1 })),
    /approval-required/,
  );
  f.advance(30 * 86400000);
  f.restart();
  f.reconnect();
  assert.throws(() => f.submit(old));
  assert.throws(() => f.plan("prepare"));
  f.readiness();
  assert.throws(() => f.plan("prepare"), /repeat-paired/);
  f.readiness();
  assert.equal(f.plan("prepare").context.authority, fingerprint(grant));
  f.reconnect();
  assert.throws(() => f.plan("prepare"), /session-changed/);
  f.readiness();
  assert.throws(() => f.plan("prepare"), /repeat-paired/);
  f.readiness();
  assert.ok(f.run("prepare").ok);
  const activation = f.ticket(f.plan("activate"));
  f.reconnect();
  assert.throws(() => f.submit(activation), /stale-plan/);
  f.advance(7 * 86400000);
  f.reconnect();
  assert.throws(() => f.submit(activation));
  assert.ok(f.run("activate").ok);
  for (const op of ["assign", "begin", "audit"]) {
    f.advance(86400000);
    f.reconnect();
    assert.ok(f.run(op).ok);
  }
  assert.throws(() => f.plan("probe"), /outside-mesh-authority/);
});
test("mesh-only central plan rejects changed inputs, listeners, revoked members and old consent", (t) => {
  const f = setup(t, true);
  f.readiness();
  f.readiness();
  const plan = f.plan("prepare");
  const ticket = f.ticket(plan);
  const hostsReport = () => f.call("operator", "hosts", {});
  assert.equal(hostsReport().hold, "read-only");
  assert.equal(hostsReport().meshAuthority.state, "approval-required");
  assert.deepEqual(
    hostsReport().meshAuthority.operations,
    meshAuthority.operations,
  );
  f.registry.agents[owner].enabled = false;
  assert.equal(hostsReport().meshAuthority.state, "blocked");
  assert.throws(() => f.submit(ticket));
  f.registry.agents[owner].enabled = true;
  f.setBundle(hash("different"));
  assert.equal(hostsReport().meshAuthority.state, "blocked");
  assert.throws(() => f.submit(ticket), /listener-changed/);
  f.setBundle(f.identity.tools.bundle);
  f.useTrust((id) =>
    id === witness
      ? null
      : { authority: fingerprint(f.identity), image: "sha256:" + hash(id) },
  );
  assert.equal(
    hostsReport().meshAuthority.hosts.find((x) => x.id === witness).state,
    "blocked",
  );
  assert.throws(() => f.submit(ticket), /mesh-authority-unavailable/);
  f.useTrust((id) => ({
    authority: fingerprint(f.identity),
    image: "sha256:" + hash(id),
  }));
  const changed = structuredClone(plan);
  changed.context.frozen.lab98.generator = hash("different");
  assert.throws(() => f.submit(f.ticket(changed)), /outside-mesh-authority/);
  const legacy = structuredClone(plan);
  legacy.context.consent = hash("old");
  assert.throws(() => f.submit(f.ticket(legacy)), /outside-mesh-authority/);
  for (let i = 0; i < 2; i++)
    f.readiness((r) => {
      r.mesh.current.windows = hash("different");
    });
  assert.throws(() => f.submit(ticket));
  const updated = f.plan("prepare");
  assert.notEqual(updated.context.inputs, plan.context.inputs);
  assert.throws(
    () => f.submit({ ...ticket, plan: updated }),
    /approval-required/,
  );
  f.submit(f.ticket(updated));
  f.reconnect();
  assert.equal(f.details(updated.id).state, "blocked");
});
test("mesh-only clean start rejects altered tools, image drift and stale evidence", (t) => {
  const f = setup(t, true);
  f.readiness();
  f.readiness((r) => {
    r.runtime.record = r.runtime.running = "sha256:" + hash("changed");
  });
  assert.throws(() => f.plan("prepare"));
  f.readiness();
  assert.throws(() => f.plan("prepare"));
  f.readiness();
  f.plan("prepare");
  f.advance(300001);
  assert.throws(() => f.plan("prepare"));
});
test("mesh-only installed bundles verify central approval without consent files on both agents", async (t) => {
  const f = setup(t, true);
  const { initialize, approve, request, accept } =
    await import("../deploy/lab-host/enroll.mjs");
  const { scripts, operations } = await import("../deploy/lab-host/common.mjs");
  const { buildArtifact, stage, verifyArtifact, files } =
    await import("../deploy/lab-host/listener.mjs");
  const root = f.home;
  const child = (n) => {
    const d = path.join(root, n);
    fs.mkdirSync(d);
    return d;
  };
  const home = child("coord"),
    issuer = child("issuer");
  const { authority } = initialize(home, issuer, "127.0.0.1", 9443, {
    ...f.catalog,
    workflows,
    version,
    operations,
    scripts: Object.fromEntries(scripts.map((n) => [n, hash(n)])),
  });
  const keys = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const publisher = keys.publicKey.export({ format: "jwk" });
  const archive = Object.fromEntries(
    files.map((n) => [
      n,
      fs.readFileSync(path.resolve("deploy/lab-host", n), "utf8"),
    ]),
  );
  const bundle = buildArtifact(
    archive,
    f.remote,
    keys.privateKey.export({ format: "pem", type: "pkcs8" }),
  );
  const { digest } = verifyArtifact(bundle, publisher);
  const install = (dir) => {
    write(path.join(dir, "listener-keys.json"), {
      scope: "listener-only",
      release: f.catalog.release,
      publisher,
      approver: operator.publicKey.export({ format: "jwk" }),
    });
    write(path.join(dir, "watchdog.json"), { at: Date.now() });
    fs.writeFileSync(path.join(dir, "HOLD"), "frozen");
    stage(dir, bundle, publisher);
    write(path.join(dir, "active.json"), { digest });
  };
  install(home);
  const agents = {};
  for (const id of hosts) {
    const dir = (agents[id] = child(id)),
      req = dir + ".req",
      file = req + ".grant";
    approve(
      home,
      issuer,
      req,
      request(dir, id, flight[id], req).fingerprint,
      file,
    );
    accept(dir, file, authority);
    install(dir);
    fs.mkdirSync(path.join(dir, ".git"));
    write(path.join(dir, ".git", "fracto-build.json"), {
      commits: app,
      image: "sha256:" + hash(id),
    });
    write(path.join(dir, "machine.json"), { root: dir });
  }
  const load = (dir, n) =>
    import(pathToFileURL(path.join(dir, "versions", digest, n + ".mjs")));
  const net = await load(home, "network"),
    flow = await load(home, "workflow");
  const operatorFile = path.join(home, "listener-operator.key");
  fs.writeFileSync(
    operatorFile,
    operator.privateKey.export({ format: "pem", type: "pkcs8" }),
  );
  const registry = JSON.parse(
    fs.readFileSync(path.join(home, "registry.json")),
  );
  Object.assign(f.registry.agents, registry.agents);
  f.useTrust((id) => flow.meshHeartbeat(agents[id]));
  f.setBundle(digest);
  f.useGate(() => flow.cleanGate(home));
  const collect = () => {
    f.readiness();
    return f.report();
  };
  const single = collect();
  await assert.rejects(
    net.pairedMeshInspection(home, () => single),
    /repeat-paired/,
  );
  const id = await net.pairedMeshInspection(home, collect);
  const plan = f.plan("prepare");
  assert.equal(plan.context.inspection, id);
  assert.equal(
    f.call("operator", "hosts", {}).meshAuthority.state,
    "approval-required",
  );
  const review = fingerprint(plan);
  assert.equal(net.meshOffer, undefined);
  assert.equal(net.meshConsent, undefined);
  await assert.rejects(
    net.confirmMeshOnly(home, plan.operation, plan, hash("wrong")),
    /confirmation-required/,
  );
  await assert.rejects(
    net.confirmMeshOnly(home, plan.operation, plan, async () => ""),
    /confirmation-required/,
  );
  const ticket = await net.confirmMeshOnly(home, plan.operation, plan, review);
  const wrongDomain = sign(
    "sha256",
    Buffer.from(JSON.stringify(plan)),
    operator.privateKey,
  ).toString("base64");
  const wrongSigner = sign(
    "sha256",
    Buffer.from(JSON.stringify(meshApproval(plan))),
    keys.privateKey,
  ).toString("base64");
  assert.throws(
    () => f.submit({ ...ticket, signature: wrongDomain }),
    /approval-required/,
  );
  assert.equal(f.submit(ticket).state, "running");
  for (const id of hosts) {
    const dir = agents[id],
      cli = await load(dir, "network"),
      worker = await load(dir, "mesh-worker");
    const task = {
      ...ticket,
      host: id,
      stage: 0,
      job: null,
      lease: randomUUID(),
    };
    assert.equal(fs.existsSync(path.join(dir, "mesh-only.json")), false);
    assert.equal(fs.existsSync(path.join(dir, "listener-operator.key")), false);
    await assert.rejects(
      cli.confirmMeshOnly(dir, plan.operation, plan, review),
      /coordinator-required/,
    );
    for (const signature of [wrongDomain, wrongSigner]) {
      assert.throws(
        () => worker.checkTicket(dir, { ...task, signature }),
        /approval-required/,
      );
    }
    assert.equal(worker.checkTicket(dir, task).name, "recheck");
    assert.throws(() => worker.checkTicket(dir, { ...task, signature: "" }));
    const record = path.join(dir, ".git", "fracto-build.json");
    const build = JSON.parse(fs.readFileSync(record));
    for (const drift of [
      { image: "sha256:" + hash("other") },
      { commits: f.remote },
    ]) {
      write(record, { ...build, ...drift });
      assert.throws(() => worker.checkTicket(dir, task), /application-changed/);
    }
    write(record, build);
    for (const legacy of ["mesh-only.json", "mesh-only.key"]) {
      const file = path.join(dir, legacy);
      fs.writeFileSync(file, "legacy");
      assert.throws(() => worker.checkTicket(dir, task), /mesh-only-held/);
      fs.unlinkSync(file);
    }
    fs.writeFileSync(path.join(dir, "CLEAN-STOP"), "");
    assert.throws(() => worker.checkTicket(dir, task), /mesh-only-held/);
    assert.equal(flow.meshHeartbeat(dir), null);
  }
  fs.writeFileSync(path.join(home, "CLEAN-STOP"), "");
  assert.equal(f.call("operator", "hosts", {}).meshAuthority.state, "blocked");
  f.poll(owner);
  assert.equal(f.details(plan.id).state, "blocked");
  fs.unlinkSync(path.join(home, "CLEAN-STOP"));
  // A genuine publisher signature alone does not delegate mesh operations.
  const { seal, unseal } = await import("../deploy/lab-host/runtime.mjs");
  const manifest = unseal(bundle.packet, publisher);
  delete manifest.meshAuthority;
  const unsignedPolicy = {
    archive,
    packet: seal(
      manifest,
      keys.privateKey.export({ format: "pem", type: "pkcs8" }),
    ),
  };
  const alternate = verifyArtifact(unsignedPolicy, publisher).digest;
  const dir = agents[owner];
  fs.unlinkSync(path.join(dir, "CLEAN-STOP"));
  stage(dir, unsignedPolicy, publisher);
  write(path.join(dir, "active.json"), { digest: alternate });
  const limited = await import(
    pathToFileURL(path.join(dir, "versions", alternate, "workflow.mjs"))
  );
  assert.throws(() => limited.cleanGate(dir), /wrong-mesh-tools/);
  assert.equal(limited.meshHeartbeat(dir), null);
  fs.appendFileSync(path.join(home, "versions", digest, "workflow.mjs"), " ");
  assert.throws(() => flow.cleanGate(home), /installed-integrity/);
});
test("mesh-only adapter arms a vacant bind once and P3 submits only level 3 on the owner", async (t) => {
  const f = setup(t, true);
  f.readiness();
  f.readiness();
  const plan = f.plan("prepare"),
    frozen = plan.context.frozen[owner];
  const [a, b] = hosts.map((h) => f.answer(plan, h, "initialize"));
  const info = { host: a.host, image: a.image };
  const config = path.join(f.home, "config");
  fs.mkdirSync(config);
  const bind = {
    Source: config,
    Destination: "/app/config",
    Type: "bind",
    RW: false,
  };
  const m3 = cleanAdapter(
    f.home,
    { pair, launchGate, replicaInventory, submitLevel, checkInstall: () => {} },
    { offline: () => {} },
    () => JSON.stringify([{ Mounts: [bind] }]),
    () => {},
  );
  m3.inspect(info);
  bind.Source = f.home;
  assert.throws(() => m3.inspect(info), /config-bind/);
  bind.Source = config;
  assert.throws(() =>
    m3.armPair(a, { ...b, windows: hash("mixed") }, info, cleanRelease),
  );
  m3.armPair(a, b, info, cleanRelease);
  assert.throws(() => m3.armPair(a, b, info, cleanRelease), /already-armed/);
  const roster = JSON.parse(
    fs.readFileSync(path.join(config, "mesh-m3", "roster.json")),
  );
  const { server, paused, ...fresh } = roster[0];
  const queue = {
    paused,
    targets: [{ id: "flight", first: 3, last: 3, region: null }],
    revision: 1,
  };
  const p = {
    fresh,
    queue,
    enabled: true,
    workers: { active: 0, waiting: 0 },
    assigned_levels: [],
    performance: { resources: { free: 5 * 2 ** 30, reserve: 2 ** 30 } },
  };
  const other = structuredClone(p);
  const local = {
    id: server,
    revision: 2,
    group_id: "flight-" + cleanRelease,
    members: roster.map((r) => r.server).sort(),
    membership_revision: "rev",
    levels: [],
    effective_levels: [],
  };
  const policy = {
    local,
    members: [{ ...local, id: roster[1].server, reachable: true }],
  };
  const inventory = { namespace, total: 0, ready: 0, levels: [] };
  const job = randomUUID(),
    calls = [];
  const get = async (port, route, ip, body) => {
    if (route === "mesh-sharing/status" || route === "mesh-sync/peers")
      throw Error("legacy replication router is absent on fresh v2");
    if (route === "mesh-levels/save") {
      assert.deepEqual(body.levels, [3]);
      return { operation: { phase: "committed" } };
    }
    if (route === "mesh-work/targets") {
      calls.push(body.action);
      return {
        ...queue,
        revision: body.revision + 1,
        paused: body.action === "pause",
      };
    }
    if (route === "mesh-transforms/jobs") {
      assert.equal(body.level, 3);
      return { job: { id: job, level: 3, total: 2, namespace } };
    }
    return {
      "mesh-production": p,
      mesh_inventory: inventory,
      "mesh-levels/status": policy,
      "mesh-sync/peers": { peers: ["http://" + flight[witness] + ":3000"] },
      "mesh-sharing/status": {
        settings: { enabled: false },
        stats: { active: 0 },
      },
      "mesh-work/audit": {
        passed: true,
        level: 3,
        namespace,
        levels: [{ indexed: 2 }],
      },
    }[route];
  };
  let audit;
  const run = (name, sample) =>
    cleanLevel3({
      name,
      host: owner,
      roster,
      m3,
      frozen,
      guard: () => {},
      sample,
      get,
      peerRequest: async () => ({ ok: true, json: async () => other }),
      saveAudit: (x) => (audit = x),
    });
  await run("verify");
  inventory.namespace = "wrong";
  await assert.rejects(run("verify"));
  inventory.namespace = namespace;
  other.workers.active = 1;
  await assert.rejects(run("assign"), /peer-not-paused/);
  other.workers.active = 0;
  assert.ok((await run("assign")).ok);
  local.levels = local.effective_levels = p.assigned_levels = [3];
  const input = {
    ...frozen,
    free: frozen.required,
    cold: [],
    issues: [],
    invalid: [],
  };
  await assert.rejects(
    run("begin", () => ({ ...input, windows: hash("changed") })),
    /inputs-changed/,
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(await run("begin", () => input), { job });
  assert.deepEqual(calls, ["resume", "pause"]);
  await assert.rejects(run("audit"));
  Object.assign(inventory, {
    total: 2,
    ready: 2,
    levels: [{ level: 3, ready: 2 }],
  });
  assert.equal((await run("audit")).sha256, fingerprint(audit));
  other.ready = 1;
  await assert.rejects(run("audit"));
  other.replication = {
    settings: {
      enabled: true,
      direction: "receive",
      revision: "flight",
      maxLevel: 3,
    },
  };
  assert.equal((await run("audit")).sha256, fingerprint(audit));
  other.ready = 3;
  await assert.rejects(run("audit"));
});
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
test("v3 worker watchdog follows progress independently of the production authorization", async () => {
  const { workerWatchdog } = await import("../deploy/lab-host/agent.mjs");
  const { EventEmitter } = await import("node:events");
  const child = new EventEmitter();
  const plan = { operation: "mesh.auto", context: { scope: { v3: {} } }, expires: null };
  let refreshes = 0;
  const schedule = (_, ms) => ({ ms, refresh() { refreshes++; } });
  const timer = workerWatchdog(child, plan, () => {}, schedule);
  assert.equal(timer.ms, 86400000);
  child.emit("message", "unrelated");
  assert.equal(refreshes, 0);
  child.emit("message", "progress");
  assert.equal(refreshes, 1);
  assert.equal(plan.expires, null);
  const timed = new EventEmitter();
  const expired = { ...plan, operation: "mesh.v3", expires: Date.now() - 1 };
  assert.equal(workerWatchdog(timed, expired, () => {}, schedule).ms, 1);
  assert.equal(timed.listenerCount("message"), 0);
});

test("continuous v3 tracking follows progress and detects a stalled batch without a run deadline", async () => {
  let now = 0;
  const job = { id: randomUUID(), namespace, level: 11, status: "running", processed: 0, total: 500 };
  const follow = (advance, until = null) => track(
    job.id, job.level, namespace, () => ({ job }), until,
    async () => { now += 1800000; advance(); }, () => now,
  );
  await assert.rejects(follow(() => {}, 1), /job-timeout/);
  await assert.rejects(follow(() => {}), /job-stalled/);
  assert.deepEqual(await follow(() => {
    if (++job.processed === job.total) job.status = "completed";
  }), { job: job.id });
  assert.ok(now > 7 * 86400000);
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
  const dirty = new DatabaseSync(path.join(dir, "inventory.sqlite"));
  try {
    dirty.exec(
      "CREATE TABLE mesh_outbox(code); INSERT INTO mesh_outbox VALUES ('010')",
    );
    assert.equal((await runningStore(base)).empty, false);
  } finally {
    dirty.close();
  }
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

function autoLab(t) {
  const f = setup(t, true);
  const operation = "mesh.auto";
  const scope = {
    namespace: "a".repeat(32),
    owner: "lab98",
    ceiling: 5,
    application: hash("running-app"),
  };
  f.useTrust((h) => ({
    authority: fingerprint(f.identity),
    application: scope.application,
    image: "sha256:" + hash(h),
  }));
  const draft = (s = scope) =>
    f.call("operator", "workflow", { operation, scope: s }).plan;
  const ctl = (control) =>
    f.call("operator", "workflow", { operation, control });
  const record = (ticket, result) =>
    f.call(ticket.host, "record", {
      id: ticket.plan.id,
      stage: ticket.stage,
      lease: ticket.lease,
      result,
    });
  return { ...f, draft, ctl, record, scope };
}
test("a v2 automatic plan still needs a finite deadline", (t) => {
  const f = autoLab(t);
  const plan = f.draft();
  assert.ok(Number.isSafeInteger(plan.expires));
  assert.throws(() => f.submit(f.ticket({ ...plan, expires: null })));
  f.submit(f.ticket(plan));
  f.advance(86400001);
  assert.equal(f.details(plan.id).state, "uncertain");
  assert.equal(f.details(plan.id).issue, "deadline");
});

test("automatic flight uses one signed run, survives a coordinator restart and rejects drift and over-limit work", (t) => {
  const f = autoLab(t);
  for (const patch of [
    { ceiling: 6 },
    { ceiling: 3 },
    { owner: witness },
    { application: hash("wrong") },
  ])
    assert.throws(() => f.draft({ ...f.scope, ...patch }));
  const plan = f.draft();
  const ticket = f.ticket(plan);
  assert.throws(() => f.submit({ ...ticket, plan: { ...plan, level: 4 } }));
  f.submit(ticket);
  assert.equal(f.ctl("status").state, "running");
  f.ctl("pause");
  assert.equal(f.poll(owner), undefined);
  f.restart();
  assert.equal(f.ctl("status").context.paused, true);
  f.ctl("resume");
  const lost = f.poll(owner);
  f.record(lost, { issue: "peer-offline", retry: true });
  assert.ok(f.record(lost, { issue: "peer-offline", retry: true }).accepted);
  assert.equal(f.poll(owner), undefined);
  f.advance(3000);
  const retry = f.poll(owner);
  assert.notEqual(retry.lease, lost.lease);
  const result = {
    count: 20,
    digest: hash("manifest"),
    revision: hash("rev"),
    bytes: 400,
    job: null,
  };
  f.record(retry, result);
  const second = f.poll(witness);
  f.record(second, { ...result, digest: hash("different") });
  assert.ok(
    f.record(second, { ...result, digest: hash("different") }).accepted,
  );
  assert.equal(f.ctl("status").context.paused, true);
  assert.match(f.ctl("status").issue, /mismatch/);
  f.ctl("resume");
  for (let i = 0; i < 60 && !f.details(plan.id).done; i++) {
    for (const id of hosts) {
      const w = f.poll(id);
      if (!w) continue;
      const step = planSteps(plan)[w.stage].find((s) => s.host === id);
      f.record(w, {
        ...result,
        job: step.name === "produce" ? randomUUID() : null,
      });
    }
  }
  const done = f.details(plan.id);
  assert.equal(done.state, "succeeded");
  assert.equal(done.context.replica.level, 5);
  assert.equal(done.context.audit.level, 5);
  assert.deepEqual(
    done.steps
      .flat()
      .filter((s) => s.name === "produce")
      .map((s) => [s.host, s.level]),
    [
      [owner, 4],
      [owner, 5],
    ],
  );
});
test("automatic flight stops at an accepted level and prevents a second run", (t) => {
  const f = autoLab(t),
    p = f.draft();
  f.submit(f.ticket(p));
  assert.throws(() => f.draft());
  f.ctl("stop-after-level");
  let lostPreview = false;
  for (let i = 0; i < 40 && !f.details(p.id).done; i++) {
    for (const h of hosts) {
      const w = f.poll(h);
      if (w && !lostPreview && planSteps(p)[w.stage][0].name === "extend") {
        f.record(w, { issue: "preview-lost", retry: true });
        lostPreview = true;
        assert.equal(f.ctl("status").stage, w.stage - 2);
        f.advance(3000);
        continue;
      }
      if (w)
        f.record(w, {
          count: 1,
          digest: hash("ok"),
          revision: hash("rev"),
          bytes: 1,
          job: null,
        });
    }
  }
  assert.ok(lostPreview);
  assert.equal(f.ctl("status").context.replica.level, 4);
  assert.equal(f.ctl("status").state, "succeeded");
});

import { v3Step } from "../deploy/lab-host/mesh-worker.mjs";
import { TERRAIN_MESH_PROFILE_V3 } from "@fracto/sdk/terrain/Profile.js";
const v3Profile = hash(JSON.stringify(TERRAIN_MESH_PROFILE_V3));
test("v3 pairs the signed release and pauses on disagreement before preparing, confirming and withdrawing", (t) => {
  const f = setup(t, true),
    operation = "mesh.v3",
    run = randomUUID();
  const scope = {
    action: "prepare",
    run,
    namespace: "a".repeat(32),
    owner,
    first: 3,
    ceiling: 5,
    application: f.identity.tools.tools,
    profile: v3Profile,
  };
  f.useTrust((h) => ({
    authority: fingerprint(f.identity),
    application: scope.application,
    image: "sha256:" + hash(h),
  }));
  const draft = (patch = {}) =>
    f.call("operator", "workflow", { operation, scope: { ...scope, ...patch } })
      .plan;
  const ctl = (control, id = run) =>
    f.call("operator", "workflow", {
      operation,
      control,
      ...(control === "status" ? {} : { run: id }),
    });
  for (const patch of [
    { action: "start" },
    { ceiling: 6 },
    { owner: witness },
    { profile: hash("v2") },
    { application: hash("other") },
    { action: "rollback" },
  ])
    assert.throws(() => draft(patch));
  const members = hosts.map(() => randomUUID());
  function pair(prepared = false, mismatch = false) {
    for (const [j, h] of hosts.entries()) {
      const w = f.poll(h);
      assert.ok(w);
      const result = {
        baseline: hash("v2"),
        proof: hash(mismatch ? h : "v3"),
        local: hash(h),
        binding: hash("bound"),
        profile: v3Profile,
        bytes: 100,
        reserve: 200,
        server: prepared ? members[j] : null,
        namespace: prepared ? "b".repeat(32) : null,
      };
      f.call(h, "record", {
        id: w.plan.id,
        stage: w.stage,
        lease: w.lease,
        result,
      });
    }
  }
  f.submit(f.ticket(draft({ action: "check" })));
  pair();
  assert.equal(ctl("status").context.outcome, "checked-v3-inputs");
  const plan = draft();
  f.submit(f.ticket(plan));
  assert.throws(() => ctl("pause", randomUUID()));
  ctl("pause");
  f.restart();
  assert.equal(f.poll(owner), undefined);
  ctl("resume");
  pair(false, true);
  assert.match(ctl("status").issue, /mismatch/);
  assert.equal(f.poll(owner), undefined);
  ctl("resume");
  ctl("stop-after-level");
  pair();
  pair(true);
  pair(true);
  assert.equal(ctl("status").context.outcome, "paused-v3-siblings");
  assert.throws(() => draft({ action: "rollback", run: randomUUID() }));
  f.submit(f.ticket(draft({ action: "rollback" })));
  pair();
  assert.equal(ctl("status").context.outcome, "v2-retained");
});
test("v3 worker pins numerical coverage independently of legacy output and local revisions before sibling initialization", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "g6-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const scope = {
    run: randomUUID(),
    namespace: "a".repeat(32),
    profile: v3Profile,
    action: "prepare",
  };
  const plan = {
    id: randomUUID(),
    release: hash("release"),
    context: { scope },
    members: {},
  };
  const ref = (level) => ({
    level,
    windows: hash("w" + level),
    coverage: hash("c" + level),
  });
  const p = {
    enabled: true,
    v3_preparation: 1,
    fresh: {
      namespace: scope.namespace,
      last: 5,
      source: "fixture",
    },
    workers: { active: 0, waiting: 0 },
    queue: { paused: true },
    repairs: { total: 0 },
    replication: {
      settings: {
        enabled: true,
        maxLevel: 5,
        direction: "send",
        revision: "flight",
      },
      stats: { pending: 0, active: 0, retrying: 0, conflicts: 0 },
    },
  };
  const i = {
    revision: 2,
    inventory_epoch: "epoch",
    profile: { version: 2 },
    ready: 0,
  };
  const levels = [3, 4, 5],
    sources = levels.map((n) => hash("s" + n)),
    actions = [];
  const server = randomUUID();
  const step = (name) =>
    v3Step({
      home,
      host: owner,
      plan,
      name,
      guard() {},
      m3: { launchGate() {} },
      roster: [ref(3)],
      launch: { ...ref(3), replicaMaxLevel: 5 },
      read: async () => ({ p, i, policy: { local: { revision: 1 } } }),
      snapshot: () => assert.fail("legacy data read"),
      invoke: async ({ action, binding }) => {
        actions.push(action);
        return {
          sources,
          windows: levels.map((n, j) => ({
            ...ref(n),
            count: [20, 64, 206][j],
          })),
          coverage: levels.map((n) => ref(n).coverage),
          proof: hash("v3"),
          profile: v3Profile,
          budget: { outputs: 100 },
          receipt: {
            namespace: "b".repeat(32),
            server,
            binding,
            run: scope.run,
            release: plan.release,
            paused: true,
            proof: hash("v3"),
          },
        };
      },
    });
  p.replication.stats.active = 1;
  await assert.rejects(step("v3-probe"), /quiescent/);
  p.replication.stats.active = 0;
  sources[2] = null;
  await assert.rejects(step("v3-probe"), /sources/);
  sources[2] = hash("s5");
  await step("v3-probe");
  i.revision++;
  await assert.rejects(step("v3-initialize"), /changed/);
  i.revision--;
  assert.ok(actions.every((a) => a === "probe"));
  assert.equal((await step("v3-initialize")).server, server);
  await step("v3-confirm");
  scope.action = "rollback";
  await step("v3-rollback");
  assert.equal(actions.at(-1), "probe");
  assert.ok(
    JSON.parse(fs.readFileSync(path.join(home, "v3-" + scope.run + ".json")))
      .withdrawn,
  );
});

import { cleanScripts } from "../deploy/lab-host/inspect.mjs";
test("G6 launcher matches the listener pin", () =>
  cleanScripts(path.resolve(import.meta.dirname, ".."), "v3"));

import {
  v3DeployIdle,
  v3ReleaseSources,
} from "../deploy/lab-host/mesh-worker.mjs";
test("v3 deployment confirms the replica before the owner and allows withdrawal only during paused preflight", (t) => {
  const f = setup(t, true),
    operation = "mesh.v3",
    previous = hash("old-app");
  f.remote.fracto = hash("new-root").slice(0,40);
  f.remote["fracto-tiles-server"] = hash("new-service").slice(0,40);
  assert.notEqual(marker(f.remote), f.identity.tools.tools);
  const scope = {
    action: "deploy",
    run: randomUUID(),
    namespace: "a".repeat(32),
    owner,
    first: 3,
    ceiling: 5,
    application: marker(f.remote),
    applicationProof: applicationProof(f.remote),
    previous,
    profile: v3Profile,
  };
  const images = (h) => "sha256:" + hash(h);
  const trust = (h) => ({
    authority: fingerprint(f.identity),
    image: images(h),
    application: previous,
  });
  f.useTrust(trust);
  const draft = (patch = {}) =>
    f.call("operator", "workflow", { operation, scope: { ...scope, ...patch } })
      .plan;
  for (const patch of [
    { applicationProof: undefined },
    { applicationProof: applicationProof({...f.remote, fracto: f.identity.tools.source}) },
    { previous: hash("other") },
    { application: hash("wrong") },
    { owner: witness },
    { ceiling: 6 },
    { command: "custom" },
  ])
    assert.throws(() => draft(patch));
  const plan = draft();
  const original = f.remote.fracto;
  f.remote.fracto = hash("later-push").slice(0,40);
  assert.throws(() => draft(), /application-release-changed/);
  assert.throws(() => f.submit(f.ticket(plan)), /application-release-changed/);
  f.remote.fracto = original;
  f.submit(f.ticket(plan));
  // Once submitted, the original signed record survives a publication and restart.
  f.remote.fracto = hash("later-push").slice(0,40);
  const record = (w, patch = {}) =>
    f.call(w.host, "record", {
      id: plan.id,
      stage: w.stage,
      lease: w.lease,
      result: {
        application: previous,
        image: images(w.host),
        namespace: scope.namespace,
        paused: true,
        ...patch,
      },
    });
  const a = f.poll(owner);
  assert.throws(() => record(a, { paused: false }));
  record(a);
  assert.equal(f.poll(owner), undefined);
  record(f.poll(witness));
  const building = hosts.map(h => f.poll(h));
  assert.deepEqual(building.map(s => s.stage), [1, 1]);
  const built = h => ({ application: scope.application, image: images("new-" + h) });
  assert.throws(() => record(building[0]));
  record(building[0], built(building[0].host));
  assert.equal(f.poll(building[0].host), undefined);
  record(building[1], built(building[1].host));
  f.restart();
  assert.equal(f.poll(witness), undefined);
  f.useTrust(h => ({...trust(h), ...built(h)}));
  // useTrust polls both hosts. Recover the replica dispatch lost on this poll.
  f.advance(60001);
  assert.equal(f.poll(owner), undefined);
  const b = f.poll(witness);
  assert.equal(b.stage, 2);
  record(b, built(witness));
  const c = f.poll(owner);
  assert.equal(c.stage, 3);
  record(c, built(owner));
  assert.equal(f.details(plan.id).context.outcome, "deployed-paused");

  verifyPreflightWithdrawal(f, plan, draft, built);
});

function verifyPreflightWithdrawal(f, prior, draft, built) {
  const propose = () => draft({
    previous: prior.release, application: marker(f.remote),
    applicationProof: applicationProof(f.remote), run: randomUUID(),
  });
  const next = propose();
  f.submit(f.ticket(next));
  const db = new DatabaseSync(path.join(f.home, "runs.db"));
  try {
    const withdraw = () => withdrawPreflight(db, next.id, true);
    assert.throws(withdraw, /expected-paused-preflight/);
    const record = (w, result) => f.call(w.host, "record", {
      id: next.id, stage: w.stage, lease: w.lease, result,
    });
    const a = f.poll(owner), b = f.poll(witness);
    record(a, { issue: "mesh-not-quiescent", retry: false });
    assert.throws(withdraw, /preflight-active-or-complete/);
    record(b, { ...built(witness), namespace: next.context.scope.namespace, paused: true });
    f.remote.fracto = hash("next-release").slice(0, 40);
    assert.throws(propose, /unresolved-operation/);
    assert.equal(withdrawPreflight(db, next.id).prior, prior.id);
    assert.throws(() => withdrawPreflight(db, prior.id, true), /head-changed/);
    const raw = () => db.prepare("SELECT body FROM workflows WHERE id=?").get(next.id).body;
    const saved = raw();
    for (const alter of [
      r => { r.stage = 1; },
      r => { r.plan.context.scope.action = "activate"; },
      r => { r.plan.previous = hash("wrong"); },
      r => { r.steps[1][0].lease = randomUUID(); },
      r => { r.steps[2][0].state = "succeeded"; },
      r => { r.steps[0][0].state = "succeeded"; },
    ]) {
      const changed = JSON.parse(saved);
      alter(changed);
      const save = db.prepare("UPDATE workflows SET body=? WHERE id=?");
      save.run(JSON.stringify(changed), next.id);
      assert.throws(withdraw);
      save.run(saved, next.id);
    }
    db.exec("CREATE TRIGGER deny_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit-failure'); END");
    assert.throws(withdraw, /audit-failure/);
    assert.equal(raw(), saved);
    db.exec("DROP TRIGGER deny_event");
    assert.equal(withdraw().prior, prior.id);
    assert.throws(withdraw, /head-changed/);
    assert.equal(JSON.parse(raw()).state, "withdrawn");
    assert.deepEqual(JSON.parse(raw()).steps, JSON.parse(saved).steps);
    assert.equal(db.prepare("SELECT action FROM events WHERE run=? ORDER BY seq DESC LIMIT 1")
      .get(next.id).action, "mesh.v3/withdrawn/preflight");
    f.restart();
    assert.equal(f.poll(owner), undefined);
    const replacement = propose();
    assert.equal(replacement.previous, next.previous);
    f.submit(f.ticket(replacement));
    assert.equal(f.poll(owner).stage, 0);
  } finally {
    db.close();
  }
}
test("signed v3 deployment rejects a wrong tag, dirty checkout, active production or an old application after restart", () => {
  const remote = Object.fromEntries(
    repos.map((n) => [n, hash(n).slice(0, 40)]),
  );
  const state = {
    git: "ok",
    deployment: "ok",
    clean: "ok",
    marker: "ok",
    remote,
  };
  const target = hash(
    JSON.stringify(
      Object.keys(remote)
        .sort()
        .map((n) => [n, remote[n]]),
    ),
  );
  v3ReleaseSources(state, target, remote.fracto);
  for (const patch of [
    { clean: "dirty" },
    { marker: "missing" },
    { remote: { ...remote, fracto: hash("x").slice(0, 40) } },
    { remote: { ...remote, "fracto-tiles-server": hash("x").slice(0, 40) } },
  ])
    assert.throws(() =>
      v3ReleaseSources({ ...state, ...patch }, target, remote.fracto),
    );
  const p = {
    enabled: true,
    queue: { paused: true },
    fresh: { last: 5, namespace: "ns" },
    workers: { active: 0, waiting: 0 },
    replication: {
      settings: { maxLevel: 5 },
      stats: { pending: 0, active: 0, retrying: 0, conflicts: 0 },
    },
  };
  v3DeployIdle(p, "ns", false);
  assert.throws(() => v3DeployIdle(p, "ns", true));
  p.v3_preparation = 1;
  v3DeployIdle(p, "ns", true);
  for (const patch of [
    { job: {} },
    { queue: { paused: false } },
    { assignment_pending: true },
    { fresh: { last: 6, namespace: "ns" } },
  ])
    assert.throws(() => v3DeployIdle({ ...p, ...patch }, "ns", true));
});

import {checkScopedSubmission} from "../deploy/lab-host/network.mjs";
test("the listener-only HTTP submission gate recognizes enrolled v3 deployment and readiness",()=>{
 for(const action of ["deploy","check"]){
 const plan={operation:"mesh.v3",context:{scope:{action},authority:hash("enrollment")}};
 assert.doesNotThrow(()=>checkScopedSubmission(plan));
 assert.throws(()=>checkScopedSubmission({...plan,context:{}}),/listener-only/);
 assert.throws(()=>checkScopedSubmission({...plan,operation:"release.update"}),/listener-only/);
 }
 assert.throws(()=>checkScopedSubmission(null),/listener-only/);
});

test("listener uses independent loopback sockets across blocking inspections", async (t) => {
  const { createServer } = await import("node:http");
  const { api } = await import("../deploy/lab-host/inspect.mjs");
  const requests = [];
  const server = createServer((req, res) => {
    requests.push([req.method, req.headers.connection, req.socket]);
    req.resume();
    res.end("{}");
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  for (const body of [undefined, {}, undefined])
    await api(server.address().port, "test", "127.0.0.1", body);
  assert.deepEqual(requests.map(([method, header]) => [method, header]),
    [["GET", "close"], ["POST", "close"], ["GET", "close"]]);
  assert.equal(new Set(requests.map(r => r[2])).size, 3);
});

test("paused sibling recovery retains the signed plan and requires both updated listeners before dispatch", (t) => {
  const f = setup(t, true), next = f.identity.tools;
  const old = preparationOrigin(f.identity);
  f.identity.tools = old.tools;
  const scope = {
    action: "prepare", run: randomUUID(), namespace: "a".repeat(32),
    owner, first: 3, ceiling: 5, application: preparedApplication, profile: v3Profile,
  };
  const trust = (identity, image = hash(owner)) => (h) => ({
    authority: fingerprint(identity), application: scope.application,
    image: "sha256:" + (h === owner ? image : hash(h)),
  });
  f.useTrust(trust(old));
  f.setBundle(old.tools.bundle);
  const control = control => f.call("operator", "workflow", {
    operation: "mesh.v3", control, run: scope.run,
  });
  const plan = f.call("operator", "workflow", { operation: "mesh.v3", scope }).plan;
  f.submit(f.ticket(plan));
  const members = hosts.map(() => randomUUID());
  function complete(h, ready = false, failed = false) {
    const w = f.poll(h);
    assert.deepEqual(w.plan, plan);
    f.call(h, "record", {
      id: plan.id, stage: w.stage, lease: w.lease,
      result: failed ? { issue: "service-unavailable", retry: true } : {
        baseline: hash("v2"), proof: hash("v3"), local: hash(h),
        binding: hash("bound"), profile: v3Profile, bytes: 100, reserve: 200,
        server: ready ? members[hosts.indexOf(h)] : null,
        namespace: ready ? "b".repeat(32) : null,
      },
    });
  }
  for (const h of hosts) complete(h);
  complete(witness, true);
  complete(owner, false, true);
  assert.throws(() => f.recoveryPlan(next.bundle));
  control("pause");
  f.identity.tools = next;
  f.restart();
  f.setBundle(old.tools.bundle, "1.14.0");
  assert.throws(() => f.recoveryPlan(hash("other")));
  f.useTrust(trust(old, hash("changed")));
  assert.throws(() => f.recoveryPlan(next.bundle));
  f.useTrust(trust(old));
  assert.ok(f.recoveryPlan(next.bundle).ok);
  control("resume");
  assert.equal(f.poll(owner), undefined);
  f.setBundle(next.bundle);
  f.useTrust(trust(f.identity));
  complete(owner, true);
  for (const h of hosts) complete(h, true);
  assert.equal(f.details(plan.id).context.outcome, "paused-v3-siblings");
});

for (const recover of [false, true])
  test(
    "v3 activation requires both verified receipts, recovery=" + recover,
    (t) => {
      const f = setup(t, true),
        application = preparedApplication;
      const currentTools = f.identity.tools,
        previous = preparationOrigin(f.identity);
      if (recover) {
        f.identity.tools = previous.tools;
        f.setBundle(previous.tools.bundle);
      }
      const scope = {
        action: "prepare",
        run: randomUUID(),
        namespace: "a".repeat(32),
        owner,
        first: 3,
        ceiling: 5,
        application,
        profile: v3Profile,
      };
      const draft = (action, patch = {}) =>
        f.call("operator", "workflow", {
          operation: "mesh.v3",
          scope: { ...scope, action, ...patch },
        }).plan;
      f.useTrust((h) => ({
        authority: fingerprint(f.identity),
        application,
        image: "sha256:" + hash(h),
      }));
      assert.throws(() => draft("activate"));
      const prep = draft("prepare"),
        members = hosts.map(() => randomUUID());
      f.submit(f.ticket(prep));
      function record(h, w, result) {
        return f.call(h, "record", {
          id: w.plan.id,
          lease: w.lease,
          stage: w.stage,
          result,
        });
      }
      for (let n = 0; n < 3; n++)
        for (const h of hosts)
          record(h, f.poll(h), {
            baseline: hash("input"),
            local: hash(h),
            binding: hash("bound"),
            proof: hash("proof"),
            bytes: 100,
            reserve: 200,
            profile: v3Profile,
            server: n ? members[hosts.indexOf(h)] : null,
            namespace: n ? "b".repeat(32) : null,
          });
      assert.throws(() => draft("activate", { run: randomUUID() }));
      const plan = draft("activate");
      assert.equal(plan.context.prepared.plan, prep.id);
      assert.deepEqual(plan.context.prepared.members, members);
      const altered = structuredClone(plan);
      altered.context.prepared.members.reverse();
      assert.throws(() => f.submit(f.ticket(altered)));
      f.submit(f.ticket(plan));
      const steps = planSteps(plan);
      assert.deepEqual(
        steps.map((group) => group.map((s) => s.host)),
        [hosts, hosts, [witness], [owner], hosts],
      );
      assert.deepEqual(
        steps.map((group) => group[0].name),
        ["v3-arm", "v3-stop", "v3-select", "v3-select", "v3-verify"],
      );
      for (const j of recover ? [0, 1, 3, 2, 4] : [0, 1, 2, 3, 4]) {
        const group = steps[j];
        if (recover && j === 3) {
          record(witness, f.poll(witness), {
            issue: "expected-empty-paused-v3",
            retry: false,
          });
          f.identity.tools = currentTools;
          f.restart();
          f.useTrust((h) => ({
            authority: plan.context.authority,
            application,
            image: "sha256:" + hash(h),
          }));
          f.setBundle(previous.tools.bundle, "1.14.0");
          const resume = (digest) => f.resumeObserved(scope.run, digest);
          assert.throws(() => resume(hash("other-plan")));
          assert.equal(f.poll(owner), undefined);
          resume(fingerprint(plan));
          assert.equal(f.poll(witness), undefined);
        }
        if (j === 2) {
          f.restart();
          assert.equal(f.poll(owner), undefined);
        }
        for (const { name, host } of group) {
          const w = f.poll(host);
          assert.equal(w.stage, j);
          const result = {
            stage: name,
            server: members[hosts.indexOf(host)],
            namespace: "b".repeat(32),
            proof: hash("proof"),
            paused: true,
            empty: true,
          };
          assert.throws(() => record(host, w, { ...result, empty: false }));
          record(host, w, result);
        }
      }
      assert.equal(
        f.details(plan.id).context.outcome,
        "active-v3-empty-paused",
      );
      assert.throws(() => draft("rollback"));
      if (recover) return;
      const replica = hash("replica-release");
      const target = f.identity.tools.tools;
      const trust = h => ({
        authority: fingerprint(f.identity),
        application: h === owner ? application : replica,
        image: "sha256:" + hash(h),
      });
      f.useTrust(trust);
      const populated = { replica, proof: hash("proof"), files: hash("files") };
      const deploy = patch => draft("deploy", {
        namespace: "b".repeat(32), previous: application, application: target,
        applicationProof: applicationProof(f.remote), populated, ...patch,
      });
      assert.throws(() => deploy({run: randomUUID()}));
      assert.throws(() => deploy({populated: {...populated, replica: application}}));
      assert.throws(() => deploy({populated: {...populated, proof: hash("other")}}));
      assert.throws(() => deploy({namespace: scope.namespace}));
      const rolling = {...populated,operatorPaused:false,replicaPaused:false,
        readyFloor:{lab98:20,lab182:20},replicaFiles:hash("peer"),
        indexes:{lab98:[3,11,13],lab182:[3,12]}};
      assert.deepEqual(deploy({populated:rolling}).context.scope.populated.indexes,rolling.indexes);
      for (const levels of [[],[3,3],[3,35],[3,12,4]]) {
        assert.throws(()=>deploy({populated:{...rolling,indexes:{...rolling.indexes,lab98:levels}}}));
      }
      const update = deploy();
      assert.ok(Number.isSafeInteger(update.expires));
      assert.throws(() => f.submit(f.ticket({...update, expires: null})));
      f.submit(f.ticket(update));
      const response = (h, updated) => ({
        application: updated ? target : trust(h).application,
        image: updated ? "sha256:" + hash("new-" + h) : trust(h).image,
        namespace: update.context.scope.namespace, paused: true,
      });
      for (const h of hosts) record(h, f.poll(h), response(h, false));
      const builds = hosts.map(h => f.poll(h));
      f.useTrust(h => ({...trust(h),application:target,image:response(h,true).image}));
      for (const build of builds) record(build.host, build, response(build.host, true));
      assert.equal(f.poll(owner), undefined);
      record(witness, f.poll(witness), response(witness, true));
      record(owner, f.poll(owner), response(owner, true));
      assert.equal(f.details(update.id).context.outcome, "deployed-paused");
      f.useTrust(h => ({...trust(h),application:target,image:response(h,true).image}));
      const automatic = patch => f.call("operator","workflow",{
        operation:"mesh.auto",scope:{namespace:update.context.scope.namespace, owner,
          application:target, ceiling:34, v3:{run:scope.run,proof:populated.proof,release:application}, ...patch},
      }).plan;
      for (const patch of [{ceiling:35},{ceiling:3},{namespace:scope.namespace},{v3:undefined}])
        assert.throws(()=>automatic(patch));
      const auto = automatic();
      assert.equal(auto.expires, null);
      const control = control => f.call("operator", "workflow", {
        operation: "mesh.auto", control,
      });
      assert.throws(() => f.submit(f.ticket({...auto, expires: Date.now() + 1000})));
      f.submit(f.ticket(auto));
      // Let time pass during production and again during an operator pause.
      f.advance(8 * 86400000);
      f.restart();
      assert.equal(control("status").state, "running");
      assert.equal(control("status").expires, null);
      control("pause");
      f.advance(60 * 86400000);
      f.restart();
      f.reconnect();
      assert.equal(control("status").context.paused, true);
      assert.equal(f.poll(owner), undefined);
      control("resume");
      let batches=0;
      for(const group of planSteps(auto)) {
        for (const s of group) {
          if (s.name === "produce") {
            assert.equal(s.host,owner);
            record(owner,f.poll(owner),{issue:"batch-complete",retry:true});
            batches++;
          }
          record(s.host, f.poll(s.host), {count:1, bytes:4, digest:hash("level"+s.level), revision:hash("rev"), job:null});
        }
      }
      assert.equal(batches,31);
      assert.equal(f.details(auto.id).context.replica.level,34);
      assert.equal(f.details(auto.id).state,"succeeded");
    },
  );

test("paused v3 switch preserves v2 launch evidence and reconciles lost stop and start replies", async (t) => {
  const { activationFiles, switchPausedV3, verifyPausedV3 } =
    await import("../deploy/lab-host/mesh-worker.mjs");
  const config = fs.mkdtempSync(path.join(os.tmpdir(), "v3-select-"));
  t.after(() => fs.rmSync(config, { recursive: true, force: true }));
  const original = {
    mode: "fresh-level-3",
    host: flight[owner],
    replicaMaxLevel: 5,
  };
  write(path.join(config, "launch.json"), original);
  const profile = { version: 3 },
    release = hash("release"),
    roster = [{}, {}],
    pins = {};
  const scope = {
    action: "activate",
    run: randomUUID(),
    namespace: "a".repeat(32),
    profile: fingerprint(profile),
  };
  const prepared = {
    members: hosts.map(() => randomUUID()),
    plan: randomUUID(),
    namespace: "b".repeat(32),
    binding: fingerprint([
      scope.run,
      release,
      pins,
      roster,
      scope.profile,
      scope.namespace,
    ]),
    proof: hash("ok"),
  };
  const plan = { context: { scope, prepared }, release, members: pins };
  const saved = {
    confirmed: true,
    plan: prepared.plan,
    receipt: {
      schema: 3,
      server: prepared.members[0],
      paused: true,
      namespace: prepared.namespace,
      proof: prepared.proof,
      binding: prepared.binding,
      source: "remote-default",
      release,
      run: scope.run,
      profile,
      first: 3,
      last: 3,
      ceiling: 5,
      counts: { 3: 20 },
    },
  };
  const files = activationFiles(plan, owner, saved, roster);
  assert.throws(() => activationFiles(plan, witness, saved, roster));
  assert.throws(() =>
    activationFiles(plan, owner, { ...saved, withdrawn: true }, roster),
  );
  assert.throws(() => activationFiles(plan, owner, saved, []));
  assert.deepEqual(
    files.roster.map((r) => r.server),
    prepared.members,
  );
  const events = [];
  let running = true;
  const step = (name) =>
    switchPausedV3({
      name,
      config,
      original,
      files,
      installed: () => running,
      guard() {},
      preflight() {
        events.push("check");
      },
      stop() {
        events.push("stop");
        running = false;
      },
      start() {
        events.push("start");
        running = true;
      },
      verify() {
        events.push("verified");
      },
    });
  await assert.rejects(step("v3-select"));
  await step("v3-arm");
  await assert.rejects(step("v3-select"));
  for (const name of [
    "v3-stop",
    "v3-stop",
    "v3-select",
    "v3-select",
    "v3-verify",
  ])
    await step(name);
  assert.deepEqual(events, [
    "check",
    "check",
    "stop",
    "start",
    "verified",
    "verified",
    "verified",
  ]);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(config, "launch.json"))),
    files.launch,
  );
  write(path.join(config, "v3", "roster.json"), []);
  await assert.rejects(step("v3-verify"), /changed-v3-roster/);
  const zero = { ready: 0, stale: 0, invalid: 0 };
  const p = {
    ...zero,
    fresh: files.stamp,
    assignment_pending: false,
    queue: { paused: true },
    workers: { active: 0, waiting: 0 },
    enabled: true,
    assigned_levels: [],
    replication: {
      settings: { maxLevel: 3, direction: "send" },
      stats: { pending: 0, active: 0, retrying: 0, conflicts: 0 },
    },
  };
  const i = {
    ...zero,
    total: 0,
    inventory_epoch: "epoch",
    namespace: prepared.namespace,
    profile,
  };
  verifyPausedV3({ p, i }, files.stamp, true);
  const replica = {
    ...p,
    assignment_pending: true,
    replication: {
      ...p.replication,
      settings: { ...p.replication.settings, direction: "receive" },
    },
  };
  const server = prepared.members[1];
  const hold = {
    id: server,
    group_id: "flight-" + release,
    hold: "mesh_policy_starting",
    pending: false,
    membership_pending: false,
    busy: false,
    migration: "new",
    members: null,
    membership_revision: null,
    levels: [],
    effective_levels: [],
  };
  const verifyHold = (local) =>
    verifyPausedV3({ p: replica, i }, files.stamp, false, local, server);
  verifyHold(hold);
  for (const change of [
    { pending: true },
    { membership_pending: true },
    { busy: true },
    { hold: "conflict" },
    { levels: [3] },
    { id: randomUUID() },
    { members: prepared.members },
    { effective_levels: [3] },
  ])
    assert.throws(() => verifyHold({ ...hold, ...change }));
  assert.throws(() => verifyHold(undefined));
  for (const patch of [
    { assigned_levels: [3] },
    { job: {} },
    { queue: { paused: false } },
    { ready: 1 },
  ])
    assert.throws(() =>
      verifyPausedV3({ p: { ...p, ...patch }, i }, files.stamp, true),
    );
  assert.throws(() =>
    verifyPausedV3({ p, i: { ...i, total: 1 } }, files.stamp, true),
  );
  assert.throws(() => verifyPausedV3({ p, i }, files.stamp, false));
});

test("populated v3 deployment checks every file and rejects stale or changing inventory", async () => {
  const { populatedFiles } = await import("../deploy/lab-host/workflow.mjs");
  const stamp = {schema: 3, run: randomUUID(), proof: hash("proof"), last: 3,
    namespace: "ns", missing_roots: Array.from({length: 12}, (_, i) => i.toString(4).padStart(3, "0"))};
  const inv = {profile: {version: 3}, namespace: "ns", total: 20, ready: 20, revision: 20, inventory_epoch: "epoch"};
  let changed = false, calls = 0;
  const request = async url => {
    if (url.endsWith("mesh_inventory")) return Response.json(inv);
    calls++;
    return new Response(changed && url.includes("/133?") ? "other" : url);
  };
  const read = () => populatedFiles("10.0.0.98", stamp, request);
  const first = await read();
  assert.equal(calls, 20);
  changed = true;
  assert.notEqual(await read(), first);
  inv.stale = 1;
  await assert.rejects(read, /expected-complete/);
  inv.stale = 0;
  await assert.rejects(populatedFiles("10.0.0.98", stamp, async url => {
    if (url.includes("/meshes/")) inv.revision++;
    return request(url);
  }), /inventory-changed/);
  const p = {enabled: true, fresh: stamp, ready: 20, workers: {active: 0, waiting: 0},
    queue: {paused: true, targets: [{id:"flight", first:3, last:3, region:null}]},
    replication: {settings:{maxLevel:3},stats:{pending:0,active:0,retrying:0,conflicts:0}}};
  const verify = () => v3DeployIdle(p, "ns", true, {run: stamp.run, populated: {proof: stamp.proof}});
  verify();
  p.queue.targets[0].last = 4;
  assert.throws(verify);
  p.queue.targets[0].last = 3;
  p.replication.stats.pending = 1;
  assert.throws(verify);
});

test("operator handoff closes at a verified level boundary and refuses in-flight work",async()=>{
const {finishBoundary}=await import("../scripts/mesh_ui_handoff.mjs");
const stamp={schema:3,namespace:"n",run:"r",proof:"p",last:7,counts:{3:20,4:64,5:206,6:602,7:1913}};
const r={plan:{id:"id",context:{scope:{namespace:"n",v3:stamp}}},state:"running",stage:0,context:{paused:true,replica:{level:6,count:602}},steps:[[{level:7,name:"granted",state:"queued"}],[{level:7,name:"produce",state:"queued"}]]};
const work={head:()=>r,current:()=>r,save:()=>{}};
const finish=()=>finishBoundary(work,"id",stamp);
r.steps[1][0].state="running";
assert.throws(finish);
r.steps[1][0].state="queued";
r.context.paused=false;
assert.throws(finish);
r.context.paused=true;
assert.equal(finish().level,7);
assert.equal(r.context.stopAfter,6);
assert.equal(r.context.outcome,"operator-handoff");
assert.throws(finish);
const p={enabled:true,fresh:stamp,ready:892,workers:{active:0,waiting:0},queue:{paused:true,targets:[{id:"flight",first:7,last:7,region:null}]},replication:{settings:{maxLevel:7},stats:{pending:0,active:0,retrying:0,conflicts:0}}};
const verify=()=>v3DeployIdle(p,"n",false,{run:"r",populated:{proof:"p"}});
verify();
p.ready++;
assert.throws(verify);
});

test("operator deployment requires the entire admitted level and idle queues on both hosts", async () => {
  const {populatedFiles, validateStep} = await import("../deploy/lab-host/workflow.mjs");
  const fresh = {schema:3, namespace:"n", run:"r", proof:"p", last:4, counts:{3:20,4:64}};
  const scope = {action:"deploy",namespace:"n",run:"r",populated:{operatorPaused:false,proof:"p"}};
  const p = {enabled:true, fresh, ready:84, workers:{active:0,waiting:0},
    queue:{paused:true,targets:[{id:"flight",first:4,last:4,region:null}]},
    replication:{settings:{maxLevel:4},stats:{pending:0,active:0,retrying:0,conflicts:0}}};
  v3DeployIdle(p,"n",false,scope,"lab182");
  const verify = () => v3DeployIdle(p,"n",true,scope,"lab98");
  assert.throws(verify);
  p.v3_operator = true;
  p.queue = {paused:false,targets:[{id:"default",first:3,last:34,region:null}]};
  verify();
  for (const [obj,key,value] of [[p,"ready",20],[p,"job",{}],[p,"assignment_pending",true],
    [p.queue,"paused",true],[p.queue,"scanning",true],[p.workers,"active",1],
    [p.workers,"waiting",1],[p.replication.stats,"retrying",1]]) {
    const prior = obj[key];
    obj[key] = value;
    assert.throws(verify);
    obj[key] = prior;
  }
  const plan = {operation:"mesh.v3",release:"release",context:{scope}};
  const receipt = {application:"release",namespace:"n",image:"sha256:"+"a".repeat(64),paused:false};
  validateStep(plan,{name:"v3-deploy",host:"lab98"},receipt);
  assert.throws(() => validateStep(plan,{name:"v3-deploy",host:"lab182"},receipt));
  scope.populated.replicaPaused = false;
  validateStep(plan,{name:"v3-deploy",host:"lab182"},receipt);
  p.queue.run = {finished:true,processed:0,total:0};
  v3DeployIdle(p,"n",true,scope,"lab182");
  verify();
  p.queue.run.finished = false;
  assert.throws(verify);
  p.queue.run = null;
  scope.populated.replicaPaused = true;
  assert.throws(() => v3DeployIdle(p,"n",true,scope,"lab182"));
  assert.throws(() => validateStep(plan,{name:"v3-deploy",host:"lab182"},receipt));
  verify();
  const inventory = {namespace:"n",profile:{version:3},ready:84,total:84,compressed_bytes:2000,
    levels:[{level:3,ready:20},{level:4,ready:64}]};
  const read = async () => ({ok:true,json:async()=>inventory});
  await populatedFiles("10.0.0.98",fresh,read,true);
  await assert.rejects(populatedFiles("10.0.0.98",fresh,read));
  inventory.levels[1].ready--;
  await assert.rejects(populatedFiles("10.0.0.98",fresh,read,true));
});

test("idle operator deployment preserves sparse and partial work per host", async () => {
  const {populatedFiles} = await import("../deploy/lab-host/workflow.mjs");
  const fresh = {schema:3, namespace:"n", run:"r", proof:"p", last:5, counts:{3:20,4:64,5:206}};
  const scope = {run:"r",populated:{operatorPaused:false,replicaPaused:false,replicaFiles:"a".repeat(64),proof:"p"}};
  const p = {enabled:true, fresh, ready:24, workers:{active:0,waiting:0}, assigned_levels:[5], v3_operator:true,
    queue:{paused:false,targets:[{id:"default",first:3,last:34,region:null}]},
    replication:{settings:{maxLevel:5},stats:{pending:0,active:0,retrying:0,conflicts:0}}};
  const inventory = {namespace:"n",profile:{version:3},ready:24,total:24,
    levels:[{level:3,ready:20,compressed_bytes:1000},{level:5,ready:4,compressed_bytes:500}]};
  const read = () => populatedFiles("10.0.0.98",fresh,async()=>({ok:true,json:async()=>inventory}),true,p);
  const before = await read();
  for (const host of ["lab98","lab182"]) {
    v3DeployIdle(p,"n",true,scope,host);
    assert.throws(()=>v3DeployIdle({...p,job:{}},"n",true,scope,host));
  }
  inventory.levels.reverse();
  assert.equal(await read(),before);
  p.assigned_levels = [];
  assert.notEqual(await read(),before);
  p.assigned_levels = [5];
  inventory.levels[0].compressed_bytes++;
  assert.notEqual(await read(),before);
  inventory.levels[0].ready++;
  await assert.rejects(read());
  inventory.levels = [];
  inventory.total = inventory.ready = p.ready = 0;
  assert.notEqual(await read(),before);
  inventory.invalid = 1;
  await assert.rejects(read());
});

test("operator cutover preserves a parked batch while replication advances", async () => {
  const {populatedFiles} = await import("../deploy/lab-host/workflow.mjs");
  const fresh = {schema:3, namespace:"n", run:"r", proof:"p", last:11, counts:{11:200}};
  const scope = {run:"r",populated:{operatorPaused:false,replicaPaused:false,
    readyFloor:{lab98:24,lab182:20},replicaFiles:"a".repeat(64),proof:"p"}};
  const job = {id:randomUUID(),namespace:"n",paused:true,status:"running",target_id:"default",
    distributed:true,level:11,leased:0,clients:0,total:100,processed:24};
  const p = {enabled:true, fresh, ready:24, workers:{active:0,waiting:0}, assigned_levels:[11], v3_operator:true,
    job, queue:{paused:false,targets:[{id:"default",first:3,last:34,region:null}],
      scanning:{id:"default",level:11},run:{finished:false,processed:24,total:200}},
    replication:{settings:{maxLevel:11},stats:{pending:40000,active:32,retrying:40,conflicts:0}}};
  const verify = () => v3DeployIdle(p,"n",true,scope,"lab98");
  verify();
  for (const [key,value] of Object.entries({paused:false,leased:1,clients:1,level:10,target_id:"repair"})) {
    const original = job[key];
    job[key] = value;
    assert.throws(verify);
    job[key] = original;
  }
  p.blocks = {writing:1};
  assert.throws(verify);
  p.blocks.writing = 0;
  delete p.job;
  verify();
  p.workers.active = 1;
  assert.throws(verify);
  p.workers.active = 0;
  p.job = job;
  p.replication.stats.conflicts = 1;
  assert.throws(verify);
  p.replication.stats.conflicts = 0;
  const inventory = {namespace:"n",profile:{version:3},ready:24,total:24,
    levels:[{level:11,ready:24,compressed_bytes:1000}]};
  const read = () => populatedFiles("10.0.0.98",fresh,async()=>({ok:true,json:async()=>inventory}),true,p,24);
  const before = await read();
  inventory.ready = inventory.total = inventory.levels[0].ready = 28;
  assert.equal(await read(),before);
  p.ready = 28;
  assert.equal(await read(),before);
  job.processed++;
  assert.notEqual(await read(),before);
  inventory.ready = inventory.total = inventory.levels[0].ready = 23;
  await assert.rejects(read());
  delete scope.populated.readyFloor;
  assert.throws(verify);
});

test("paired cutover allows only additive peer indexes, including a delivery between reads", async () => {
  const {populatedFiles} = await import("../deploy/lab-host/workflow.mjs");
  const stamp = {schema:3,namespace:"n",last:12,counts:{3:20,12:100}};
  const p = {ready:20,assigned_levels:[12],queue:{paused:false,targets:[]},v3_operator:true};
  const indexes = {lab98:[3,13],lab182:[3,12]};
  const i = {namespace:"n",profile:{version:3},ready:20,total:20,
    levels:[{level:3,ready:20,compressed_bytes:120}]};
  const newer = {...stamp,last:13,counts:{...stamp.counts,13:200}};
  const read = (s, pin=indexes) => populatedFiles(flight.lab182,s,async url => ({
    ok:true,json:async()=>url.endsWith("mesh-production")?{fresh:newer}:i
  }),true,p,20,pin);
  const expected = await read(stamp);
  assert.equal(await read(newer), expected);
  i.levels.push({level:13,ready:1,compressed_bytes:30});
  i.ready = i.total = 21;
  assert.equal(await read(stamp),expected);
  assert.equal(await read(newer),expected);
  assert.notEqual(await read(newer,null),expected);
  assert.notEqual(await read({...newer,counts:{...newer.counts,12:101}}),expected);
  await assert.rejects(read({...newer,counts:{3:20,13:200}}));
  await assert.rejects(read({...newer,last:14,counts:{...newer.counts,14:100}}));
  await assert.rejects(read({...newer,last:12}));
  i.levels[1].ready = 201;
  i.total = i.ready = 221;
  await assert.rejects(read(newer));
});

test("supervised final hold reconciliation verifies the running release and preserves live jobs and evidence", async t => {
  const {candidateSteps,populatedFiles} = await import("../deploy/lab-host/workflow.mjs");
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE workflows(id TEXT PRIMARY KEY,body TEXT);
    CREATE TABLE workflow_head(slot INTEGER PRIMARY KEY,id TEXT);
    CREATE TABLE events(at INTEGER,actor TEXT,run TEXT,action TEXT)`);
  const id = randomUUID(), commits = Object.fromEntries(repos.map(n=>[n,hash(n).slice(0,40)]));
  const release = marker(commits), run = randomUUID(), namespace = "b".repeat(32);
  const built = {lab98:"sha256:"+hash("98"),lab182:"sha256:"+hash("182")};
  const hosts = Object.keys(flight).map(id=>({id,online:true,meshTrust:{application:release,image:built[id]}}));
  const populated = {readyFloor:{lab98:20,lab182:20},proof:hash("proof"),operatorPaused:false,replicaPaused:false};
  const scope = {action:"deploy",application:release,applicationProof:applicationProof(commits),run,namespace,populated};
  const live = {};
  const health = {status:"ready",build_info:{repositories:Object.fromEntries(
    Object.entries(commits).map(([name,revision])=>[name,{revision,dirty:false}]))}};
  const request = async url => {
    const {hostname,pathname} = new URL(url);
    return {ok:true,json:async()=>pathname.endsWith("healthz")?health:
      pathname.endsWith("mesh-production")?live[hostname]:{
        namespace,profile:{version:3},ready:20,total:20,levels:[{level:3,ready:20,compressed_bytes:20}]}};
  };
  for (const [host,ip] of Object.entries(flight)) {
    const level = host==="lab98"?13:12;
    const fresh = {schema:3,namespace,run,proof:populated.proof,last:level,counts:{3:20,[level]:100}};
    const p = live[ip] = {fresh,enabled:true,v3_operator:true,assigned_levels:[level],ready:20,
      queue:{paused:false,targets:[]},replication:{settings:{direction:"both"},stats:{conflicts:0}}};
    populated[host==="lab98"?"files":"replicaFiles"] = await populatedFiles(ip,fresh,request,true,p,20);
    fresh.last = 13;
    fresh.counts[25-level] = 101;
    p.job = {namespace,level,id:randomUUID()};
  }
  const issue = "lab98-v3-deploy-changed-mesh-inventory";
  const steps = candidateSteps("deploy").map((group,i)=>group.map(s=>({...s,...(i===3?
    {state:"queued",attempts:[{issue:"changed-mesh-inventory"}]}:
    {state:"succeeded",result:{image:built[s.host]}})})));
  const r = {plan:{id,release,operation:"mesh.v3",context:{scope}},state:"running",stage:3,
    context:{scope,built,paused:true,deployed:{lab182:built.lab182}},issue,steps};
  const original = JSON.stringify(r);
  db.prepare("INSERT INTO workflows VALUES(?,?)").run(id,original);
  db.prepare("INSERT INTO workflow_head VALUES(1,?),(2,?)").run(id,id);
  const body = ()=>db.prepare("SELECT body FROM workflows").get().body;
  const checkRun = (apply=true,read=request)=>reconcile(db,id,{
    publisher:publisher.publicKey.export({format:"jwk"}),hosts,request:read,apply});
  await checkRun(false);
  assert.equal(body(),original);
  hosts[0].online = false;
  await assert.rejects(checkRun(),/unexpected-build/);
  hosts[0].online = true;
  health.status = "starting";
  await assert.rejects(checkRun(),/not ready/);
  health.status = "ready";
  live[flight.lab98].fresh.counts[13]++;
  await assert.rejects(checkRun(),/unexplained-inventory-change/);
  live[flight.lab98].fresh.counts[13]--;
  db.exec("CREATE TRIGGER rejectEvent BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'event failed'); END");
  await assert.rejects(checkRun(),/event failed/);
  assert.equal(body(),original);
  db.exec("DROP TRIGGER rejectEvent");
  await assert.rejects(checkRun(true,async url=>{
    db.exec("UPDATE workflows SET body=body||' '");
    return request(url);
  }),/workflow-changed/);
  await checkRun();
  const after = JSON.parse(body());
  assert.deepEqual(after.plan,r.plan);
  assert.equal(after.state,"succeeded");
  assert.deepEqual(after.context.deployed,built);
  assert.equal(after.reconciliation.evidence.lab98.job,live[flight.lab98].job.id);
  assert.deepEqual(after.steps[3][0].attempts,steps[3][0].attempts);
  assert.equal(db.prepare("SELECT count(*) n FROM events").get().n,1);
  await assert.rejects(checkRun(),/expected-final-inventory-hold/);
});
