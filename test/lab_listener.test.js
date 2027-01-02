import test from "node:test";
import { createRequire } from "node:module";
import { agent, dockerUI, overlayUI, runUI } from "../deploy/lab-host/agent.mjs";
import { uiCommand } from "../deploy/lab-host/network.mjs";
import { uiTicket, uiLimit } from "../deploy/lab-host/release.mjs";
import { createServer } from "node:net";
import { once } from "node:events";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import {
  version,
  catalogCheck,
  operations,
  workflows,
  repos,
  marker,
  scripts,
  flight,
  hash,
  pin,
  read,
  write,
} from "../deploy/lab-host/common.mjs";
import {
  initialize,
  openPairing,
  pairAgent,
  pairingProfile,
  request,
  approve,
  accept,
} from "../deploy/lab-host/enroll.mjs";
import {
  seal,
  unseal,
  manifestId,
  releaseEvent,
} from "../deploy/lab-host/runtime.mjs";
import {
  buildArtifact,
  files,
  verifyArtifact,
  readApplication,
  verifyApplication,
  installed,
  routineTarget,
  stage,
  current,
  compatible,
  contract,
  bundleVersion,
} from "../deploy/lab-host/listener.mjs";
import {
  describe,
  localRecord,
  heldIdle,
  liveCheck,
  listenerUpdateCheck,
  report,
} from "../deploy/lab-host/listener-fleet.mjs";
import {
  authorizeListener,
  coordinator,
  client,
} from "../deploy/lab-host/network.mjs";
import { watchdog, watchdogCheck } from "../deploy/lab-host/listener-watch.mjs";
import { Journal } from "../deploy/lab-host/jobs.mjs";
import { prepareBundle } from "../scripts/listener_release.js";
import {
  finish_publication,
  listener_update_home,
  update_managed_listener,
} from "../scripts/push_repositories.js";

const source = path.resolve("deploy/lab-host");
const archive = Object.fromEntries(
  files.map((f) => [f, fs.readFileSync(path.join(source, f), "utf8")]),
);
const commits = Object.fromEntries(repos.map((n) => [n, hash(n).slice(0, 40)]));
const release = marker(commits);
const catalog = {
  version,
  operations,
  workflows,
  commits,
  release,
  scripts: Object.fromEntries(scripts.map((n) => [n, hash(n)])),
};
test("the signed enrollment catalog retains only the known retired digest as metadata", () => {
  const name = "qualify-mesh.mjs";
  const original = {
    ...catalog.scripts,
    [name]: "8c18450e7573ed84fe14986173feb93aa09f8879c4b5b647e6305b6746d3eb4f",
  };
  assert(!scripts.includes(name));
  assert.equal(catalogCheck(catalog), catalog);
  assert.deepEqual(catalogCheck({...catalog, scripts: original}).scripts, original);
  for (const patch of [{[name]: hash("changed")}, {extra: hash("unknown")}])
    assert.throws(() => catalogCheck({...catalog, scripts: {...original, ...patch}}));
});
function keys() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 3072,
  });
  return {
    pub: publicKey.export({ format: "jwk" }),
    key: privateKey.export({ format: "pem", type: "pkcs8" }),
  };
}
const pub = keys(),
  app = keys(),
  pins = { publisher: pub.pub, approver: app.pub };
function temp(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-h3a-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}
const child = (base, name) => {
  const d = path.join(base, name);
  fs.mkdirSync(d);
  return d;
};
test("Windows hidden task host waits for each fixed role and propagates exit codes", {
  skip: process.platform !== "win32",
}, (t) => {
  const dir = child(temp(t), "listener space & punctuation");
  for (const entry of ["labctl.mjs", "listener-watch.mjs"]) {
    fs.writeFileSync(path.join(dir, entry), [
      'import fs from "node:fs";',
      'import assert from "node:assert/strict";',
      'const role = process.argv[3] ?? "watch";',
      entry === "labctl.mjs"
        ? "assert.deepEqual(process.argv.slice(2), [import.meta.dirname, role]);"
        : "assert.equal(process.argv.length, 2);",
      'if (fs.existsSync("listen")) {',
      '  const server = (await import("node:net")).createServer();',
      '  server.listen(+fs.readFileSync("listen","utf8"),"127.0.0.1",()=>fs.writeFileSync("bound",process.pid+" "+server.address().port));',
      '  setTimeout(()=>process.exit(1),45000);',
      '} else setTimeout(() => { fs.writeFileSync("result", role); process.exitCode = 37; }, 100);',
    ].join("\n"));
  }
  execFileSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-File",
    path.resolve("test/fixtures/lab_hidden.ps1"), source, dir,
  ], { windowsHide: true, timeout: 60000 });
});
test("signed tool publication reuses application-only pushes and retries immutable artifacts", (t) => {
  const root = temp(t),
    dir = child(root, "publisher"),
    home = child(root, "control");
  fs.writeFileSync(path.join(dir, "listener.key"), pub.key);
  const first = prepareBundle(dir, archive, commits);
  assert.equal(first.publish(home), "available");
  assert.equal(first.meta.version, "1.19.5");
  assert.deepEqual(first.meta.predecessors, ["1.19.3"]);
  assert.equal(first.meta.windowsNode, ">=22.16.0 <23 || >=24.12.0 <25");
  const changed = seal(
    { ...unseal(first.artifact.packet, pub.pub), windowsNode: ">=22" },
    pub.key,
  );
  assert.throws(
    () => verifyArtifact({ ...first.artifact, packet: changed }, pub.pub),
    /incompatible-manifest/,
  );
  const next = prepareBundle(dir, archive, {
    ...commits,
    fracto: "a".repeat(40),
  });
  assert.equal(next.meta.digest, first.meta.digest);
  assert.equal(next.publish(home), "unchanged");
  const rootOnly = readApplication(home, pub.pub);
  assert.equal(rootOnly.application, marker({...commits, fracto: "a".repeat(40)}));
  assert.equal(readApplication(home, pub.pub, release).application, release);
  const revisions = {...commits, fracto: "a".repeat(40), "fracto-tiles-server": "b".repeat(40)};
  const service = prepareBundle(dir, archive, revisions);
  assert.equal(service.publish(home), "unchanged");
  assert.equal(service.meta.digest, first.meta.digest);
  const current = readApplication(home, pub.pub);
  assert.equal(current.application, marker(revisions));
  assert.deepEqual(readApplication(home, pub.pub, rootOnly.application), rootOnly);
  assert.throws(() => verifyApplication(current.applicationProof, app.pub));
  assert.throws(() => verifyApplication(current.applicationProof, pub.pub, release));
  assert.throws(() => verifyApplication(first.artifact.packet, pub.pub));
  const record = unseal(current.applicationProof, pub.pub);
  for (const patch of [{commits}, {tag:"main"}, {kind:"listener"}, {command:"custom"}])
    assert.throws(() => verifyApplication(seal({...record, ...patch}, pub.key), pub.pub));
  write(path.join(home,"applications","latest.json"), {...current.applicationProof, signature:"bad"});
  assert.throws(() => readApplication(home, pub.pub));
  assert.equal(service.publish(home), "unchanged");
  assert.deepEqual(readApplication(home, pub.pub), current);
  assert.throws(
    () => prepareBundle(dir, { ...archive, "agent.mjs": "changed" }, commits),
    /version-already-used/,
  );
  assert.throws(() => verifyArtifact(first.artifact, app.pub));
  for (const patch of [{ "agent.mjs": "altered" }, { "../escape": "bad" }])
    assert.throws(() =>
      verifyArtifact(
        { ...first.artifact, archive: { ...archive, ...patch } },
        pub.pub,
      ),
    );
  const info = {
    contract,
    version: "1.19.3",
    session: randomUUID(),
    digest: hash("prior"),
  };
  assert.ok(compatible(first.meta, info));
  assert.equal(
    describe({ ...info, version: "1.0.0" }, first.meta),
    "incompatible",
  );
  assert.equal(
    describe({ ...info, version: bundleVersion }, first.meta),
    "integrity-failure",
  );
});
async function lab(t, get) {
  let journal;
  t.after(() => journal?.close());
  const root = temp(t),
    home = child(root, "coordinator"),
    issuer = child(root, "issuer");
  const { authority } = initialize(home, issuer, "127.0.0.1", 9443, catalog);
  const homes = { coordinator: home },
    sessions = {};
  for (const [id, ip] of Object.entries(flight)) {
    const agent = (homes[id] = child(root, id)),
      req = path.join(root, id + ".req"),
      grant = req + ".grant";
    approve(home, issuer, req, request(agent, id, ip, req).fingerprint, grant);
    accept(agent, grant, authority);
    write(path.join(agent, "machine.json"), {});
    sessions[id] = randomUUID();
  }
  const registry = read(path.join(home, "registry.json"));
  // Build a real adjacent-version fixture and import the active code on restart.
  const oldArchive = {
    ...archive,
    "listener.mjs": archive["listener.mjs"]
      .replace('predecessors = ["1.19.3"]', 'predecessors = ["1.19.2"]')
      .replace('bundleVersion = "1.19.5"', 'bundleVersion = "1.19.3"'),
  };
  const prior = buildArtifact(oldArchive, commits, pub.key);
  prior.packet = seal(
    {
      ...unseal(prior.packet, pub.pub),
      version: "1.19.3",
      predecessors: ["1.19.2"],
    },
    pub.key,
  );
  const before = manifestId(prior.packet);
  for (const dir of Object.values(homes)) {
    write(path.join(dir, "listener-keys.json"), pins);
    write(path.join(dir, "watchdog.json"), { at: Date.now() });
    write(path.join(dir, "listener-window.json"), {
      h3: true,
      freeze: false,
      release,
      until: Date.now() + 7200000,
    });
    stage(dir, prior, pub.pub);
    write(path.join(dir, "active.json"), { digest: before });
  }
  const publisher = child(root, "publisher");
  fs.writeFileSync(path.join(publisher, "listener.key"), pub.key);
  const bundle = prepareBundle(publisher, archive, commits);
  bundle.publish(home);
  const target = bundle.meta.digest;
  const moduleAt = (id) =>
    import(
      pathToFileURL(
        path.join(
          homes[id],
          "versions",
          current(homes[id]),
          "listener-fleet.mjs",
        ),
      )
    );
  async function restart() {
    journal?.close();
    const { ListenerFleet } = await moduleAt("coordinator");
    journal = new Journal(path.join(home, "jobs.sqlite"), catalog);
    journal.listener = new ListenerFleet(home, catalog);
    journal.listener.attach(journal.db);
  }
  await restart();
  const call = (action, data = {}, id = "operator") =>
    journal.dispatch(id, registry, action, data);
  async function poll(id) {
    const client = await moduleAt(id),
      session = sessions[id];
    const answer = call(
      "poll",
      {
        version,
        release,
        engine: "ok",
        busy: false,
        session,
        agentNode: "22.19.0",
        boot: hash(id),
        listener: client.report(homes[id], session, release),
      },
      id,
    );
    if (answer.listener) {
      if (get) await client.listenerUpdateCheck(homes[id], catalog, get);
      client.localAction(homes[id], id, session, catalog, answer.listener);
    }
    return answer;
  }
  const cycle = async () => {
    for (const id of Object.keys(flight)) await poll(id);
  };
  await cycle();
  const draft = () => call("listenerplan", { digest: target }).plan;
  const start = (plan = draft()) =>
    call("listenerstart", { ticket: seal(plan, app.key) });
  const changes = [];
  async function step(live = async (dir, app) => { if (get) await watchdogCheck(dir, app, get); }) {
    await cycle();
    for (const [id, dir] of Object.entries(homes)) {
      if (localRecord(dir)?.state !== "pending") continue;
      await watchdog(
        dir,
        (a) => {
          if (a === "Start") changes.push(id);
        },
        live,
      );
      assert.equal(localRecord(dir).state, "waiting");
      if (id === "coordinator") await restart();
      else sessions[id] = randomUUID();
    }
  }
  return {
    homes,
    bundle,
    restart,
    sessions,
    home,
    call,
    draft,
    start,
    step,
    changes,
    target,
    before,
    cycle,
    registry,
    setHead: (operation, state) => {
      journal.work.head = () => ({ plan: { operation }, state });
    },
  };
}
async function heldLab(t) {
  const f = await lab(t, async (port, route) => {
    assert.equal(port, 3001);
    assert.equal(route, "readyz");
    return { status: "ready" };
  });
  for (const dir of Object.values(f.homes)) {
    fs.unlinkSync(path.join(dir, "listener-window.json"));
    fs.writeFileSync(path.join(dir, "HOLD"), "frozen");
    write(path.join(dir, "listener-keys.json"), {
      ...pins,
      scope: "listener-only",
      release,
    });
  }
  fs.writeFileSync(path.join(f.home, "listener-operator.key"), app.key);
  await f.cycle();
  return f;
}
test("automatic listener handoff requires a fresh check and the managed local inbox", async (t) => {
  const root = temp(t),
    home = child(root, "FractoLabH1");
  const env = { LOCALAPPDATA: root, FRACTO_LISTENER_INBOX: home, FRACTO_AUTO_DEPLOY: "0" };
  const select = (extra = {}) => listener_update_home(true, {}, { ...env, ...extra });
  assert.equal(select(), undefined);
  write(path.join(home, "listener-keys.json"), pins);
  assert.equal(select(), undefined);
  write(path.join(home, "listener-keys.json"), { ...pins, scope: "listener-only", release });
  assert.equal(select(), home);
  assert.equal(select({ FRACTO_LISTENER_AUTO_UPDATE: "0" }), undefined);
  assert.equal(select({ LOCALAPPDATA: home }), undefined);
  assert.equal(listener_update_home(false, {}, env), undefined);
  assert.equal(listener_update_home(true, undefined, env), undefined);
  assert.throws(() => select({ FRACTO_LISTENER_AUTO_UPDATE: "maybe" }));
  const calls = [];
  const listener = { meta: { version: bundleVersion }, publish: () => calls.push("publish") };
  const finish = (checked, event, settings = env) =>
    finish_publication(
      "refs/tags/fracto-checked/" + release,
      event,
      listener,
      checked,
      settings,
      async (dir, bundle) => {
        assert.equal(dir, home);
        assert.equal(bundle, listener);
        calls.push("update");
        return "updated";
      },
    );
  await finish(false);
  await finish(true, undefined, { ...env, FRACTO_LISTENER_AUTO_UPDATE: "0" });
  await assert.rejects(
    finish(true, {
      publish() {
        throw Error("failed");
      },
    }),
    /publication pending/,
  );
  await assert.rejects(
    finish(true, undefined, { ...env, FRACTO_AUTO_DEPLOY: "1" }),
    /conflicting-application/,
  );
  assert.deepEqual(calls, Array(4).fill("publish"));
  calls.length = 0;
  await finish(true);
  assert.deepEqual(calls, ["publish", "update"]);
  calls.length = 0;
  listener.published = true;
  listener.meta.release = hash("older-application");
  await finish(true);
  assert.deepEqual(calls, ["publish"]);
  listener.meta.release = release;
  await finish(true);
  assert.deepEqual(calls, ["publish", "publish", "update"]);
});

test("automatic listener handoff survives coordinator restart, verifies the fleet and skips current tools", async (t) => {
  const f = await heldLab(t);
  f.setHead("mesh.freeze", "succeeded");
  const actions = [];
  let disconnect = true;
  const send = (action, data) => {
    actions.push(action);
    if (action === "status" && disconnect && f.changes.length) {
      disconnect = false;
      throw Object.assign(Error("restart"), { code: "ECONNREFUSED" });
    }
    return f.call(action, data);
  };
  const run = () =>
    update_managed_listener(f.home, f.bundle, send, async () => {
      assert.ok(actions.length < 35);
      await f.step();
    });
  assert.equal(await run(), "updated");
  assert.equal(disconnect, false);
  assert.deepEqual(f.changes, ["coordinator", "lab98", "lab182"]);
  assert.equal(actions.filter((a) => a === "listenerstart").length, 1);
  assert.ok(actions.every((a) => ["hosts", "listenerplan", "listenerstart", "status"].includes(a)));
  for (const dir of Object.values(f.homes)) {
    assert.equal(current(dir), f.target);
    assert.equal(fs.readFileSync(path.join(dir, "HOLD"), "utf8"), "frozen");
    assert.equal(fs.existsSync(path.join(dir, "deployment.json")), false);
  }
  actions.length = 0;
  assert.equal(await run(), "current");
  assert.deepEqual(actions, ["hosts"]);
});

test("automatic listener handoff refuses changed trust, targets, sessions, holds and partial fleets", async (t) => {
  const f = await heldLab(t);
  const attempt = (mutate, bundle = f.bundle) =>
    update_managed_listener(f.home, bundle, (action, data) => {
      assert.ok(["hosts", "listenerplan"].includes(action));
      const result = structuredClone(f.call(action, data));
      mutate(action, result);
      return result;
    });
  const corrupt = structuredClone(f.bundle.artifact);
  corrupt.archive["agent.mjs"] += " ";
  await assert.rejects(
    attempt(() => {}, { ...f.bundle, artifact: corrupt }),
    /artifact-integrity/,
  );
  const modified = buildArtifact({ ...archive, "listener-watch.mjs": "changed" }, commits, pub.key);
  await assert.rejects(
    attempt(() => {}, { artifact: modified, meta: verifyArtifact(modified, pub.pub) }),
    /independent-review/,
  );
  for (const change of [
    (l) => (l.state = "blocked"),
    (l) => (l.state = "running"),
    (l) => l.hosts.pop(),
    (l) => (l.hosts[1].readiness = "watchdog-offline"),
    (l) => (l.hosts[2].status = "unknown"),
    (l) => (l.hosts[1].installed.digest = f.target),
    (l) => (l.available.digest = hash("other")),
  ])
    await assert.rejects(
      attempt((a, r) => {
        if (a === "hosts") change(r.listener);
      }),
      /listener/,
    );
  for (const change of [
    (p) => (p.hosts[1].session = randomUUID()),
    (p) => p.hosts.pop(),
    (p) => (p.target = hash("wrong")),
  ])
    await assert.rejects(
      attempt((a, r) => {
        if (a === "listenerplan") {
          change(r.plan);
          r.digest = hash(JSON.stringify(r.plan));
        }
      }),
      /listener-plan-changed/,
    );
  fs.writeFileSync(path.join(f.home, "LISTENER-HOLD"), "");
  await assert.rejects(
    attempt(() => {}),
    /offline-held/,
  );
  assert.deepEqual(f.changes, []);
});

test("automatic listener handoff stops on a blocked run without reissuing the ticket", async (t) => {
  const f = await heldLab(t);
  let starts = 0;
  await assert.rejects(
    update_managed_listener(
      f.home,
      f.bundle,
      (a, b) => {
        if (a === "listenerstart") starts++;
        const response = f.call(a, b);
        if (a === "status") return { ...response, done: true, state: "blocked", ok: false };
        return response;
      },
      async () => {},
    ),
    /listener-handoff-blocked/,
  );
  assert.equal(starts, 1);
  assert.deepEqual(f.changes, []);
});

test("supervised task recovery requires a signed all-current plan and preserves the blocked run", async (t) => {
  const f = await heldLab(t);
  const old = f.draft();
  f.start(old);
  f.call("listenerfailure", { id: old.id }, "lab98");
  const status = () => f.call("status", { id: old.id });
  assert.equal(status().state, "blocked");
  for (const [host, dir] of Object.entries(f.homes)) {
    stage(dir, f.bundle.artifact, pub.pub);
    write(path.join(dir, "listener-local.json"), {
      host,
      id: old.id,
      state: "recovered",
      at: Date.now(),
    });
  }
  await f.cycle();
  assert.throws(() => f.start(), /reconcile-recovered-fleet/);
  for (const dir of Object.values(f.homes))
    write(path.join(dir, "active.json"), { digest: f.target });
  for (const id of Object.keys(flight)) f.sessions[id] = randomUUID();
  await f.restart();
  const receipt = path.join(f.homes.lab182, "listener-local.json");
  const correct = read(receipt);
  write(receipt, { ...correct, id: randomUUID() });
  await f.cycle();
  assert.throws(() => f.start(), /reconcile-recovered-fleet/);
  write(receipt, correct);
  await f.cycle();
  const plan = f.draft();
  const ticket = authorizeListener(f.home, plan, hash(JSON.stringify(plan)));
  const result = f.call("listenerstart", { ticket });
  assert.ok(result.ok && result.done);
  assert.ok(result.hosts.every((h) => h.state === "current"));
  assert.equal(status().state, "blocked");
  assert.deepEqual(f.changes, []);
});

test("U1/U3 central approval updates held listeners in order without opening production", async (t) => {
  const f = await heldLab(t);
  f.setHead("mesh.initialize", "succeeded");
  assert.throws(f.draft);
  f.setHead("mesh.freeze", "blocked");
  assert.throws(f.draft);
  f.setHead("mesh.freeze", "succeeded");
  const p = f.draft(),
    review = hash(JSON.stringify(p));
  assert.equal(p.scope, "listener-only");
  assert.throws(() => authorizeListener(f.home, p, hash("wrong")));
  assert.throws(() =>
    authorizeListener(f.home, { ...p, target: hash("other") }, review),
  );
  assert.throws(() => f.start({ ...p, scope: undefined }));
  const ticket = authorizeListener(f.home, p, review);
  assert.throws(() => f.call("listenerstart", { ticket }, "observer"));
  f.call("listenerstart", { ticket });
  const status = async () => {
    for (let i = 0; i < 24; i++) {
      await f.step();
      const r = f.call("status", { id: p.id });
      if (r.done) return r;
    }
  };
  assert.ok((await status()).ok);
  assert.deepEqual(f.changes, ["coordinator", "lab98", "lab182"]);
  for (const dir of Object.values(f.homes)) {
    assert.equal(current(dir), f.target);
    assert.equal(fs.readFileSync(path.join(dir, "HOLD"), "utf8"), "frozen");
    assert.ok(!fs.existsSync(path.join(dir, "deployment.json")));
  }
  assert.equal(f.call("hosts").hold, "read-only");
});
test("listener-only agent and watchdog ignore live production but preserve maintenance and health checks", async (t) => {
  const f = await heldLab(t), dir = f.homes.lab98;
  const previous = process.env.ProgramData;
  process.env.ProgramData = temp(t);
  t.after(() => {
    if (previous === undefined) delete process.env.ProgramData;
    else process.env.ProgramData = previous;
  });
  const maintenance = path.join(child(process.env.ProgramData, "FractoRuntime"), "maintenance.json");
  const production = {
    enabled: true, job: { level: 11 }, assignment_pending: true,
    workers: { active: 3, waiting: 1 },
    queue: { paused: false, run: { finished: false }, scanning: 11, counting: true },
  };
  const calls = [];
  const get = async (port, route, ip) => {
    calls.push([port, route, ip]);
    return route === "mesh-production" ? production : { status: "ready" };
  };
  for (const gate of [listenerUpdateCheck, watchdogCheck]) {
    calls.length = 0;
    await gate(f.home, catalog, get);
    await gate(dir, catalog, get);
    assert.deepEqual(calls, [[3001, "readyz", flight.lab98]]);
    await assert.rejects(gate(dir, catalog, async () => ({ status: "starting" })));
    write(maintenance, {});
    await assert.rejects(gate(dir, catalog, get));
    fs.unlinkSync(maintenance);
  }
  await assert.rejects(liveCheck(dir, catalog, get), /work-active/);
  write(path.join(dir, "listener-keys.json"), pins);
  for (const gate of [listenerUpdateCheck, watchdogCheck])
    await assert.rejects(gate(dir, catalog, get), /work-active/);
});
test("U1 retains strict idle checks, stop switches, stale watchers and privileged bootstrap protections", async (t) => {
  const f = await heldLab(t),
    dir = f.homes.lab98;
  const p = {
    enabled: true,
    job: null,
    assignment_pending: false,
    workers: { active: 0, waiting: 0 },
    queue: { paused: true, run: null, scanning: null, counting: false },
  };
  const get = async (port, route) =>
    route === "mesh-production" ? p : { status: "ready" };
  await liveCheck(dir, catalog, get);
  const finished = { ...p, v3_operator:true, queue:{...p.queue,run:{finished:true,total:0,processed:0}} };
  assert.equal(heldIdle(finished), true);
  assert.equal(heldIdle({...finished,v3_operator:false}), false);
  assert.equal(heldIdle({...finished,workers:{active:1,waiting:0}}), false);
  finished.queue.run.total = 1;
  assert.equal(heldIdle(finished), false);
  for (const change of [
    { job: {} },
    { assignment_pending: true },
    { workers: { active: 1, waiting: 0 } },
    { queue: { ...p.queue, run: {} } },
    { queue: { ...p.queue, paused: undefined } },
  ])
    assert.equal(heldIdle({ ...p, ...change }), false);
  for (const name of [
    "LISTENER-HOLD",
    "deployment.json",
    "maintenance.json",
    "outbox.json",
  ]) {
    fs.writeFileSync(path.join(dir, name), "{}");
    await f.cycle();
    assert.throws(f.draft);
    fs.unlinkSync(path.join(dir, name));
  }
  await f.cycle();
  const before = installed(dir, current(dir)),
    target = verifyArtifact(
      read(path.join(f.home, "available", f.target + ".json")),
      pub.pub,
    );
  for (const name of [
    "listener-watch.mjs",
    "listener-launch.mjs",
    "install.ps1",
    "listener-task.ps1",
    "boot-id.ps1",
  ]) {
    assert.throws(() =>
      routineTarget(before, {
        ...target,
        files: { ...target.files, [name]: hash("tamper") },
      }),
    );
  }
  const plan = f.draft();
  f.start(plan);
  fs.writeFileSync(path.join(dir, "LISTENER-HOLD"), "");
  await f.cycle();
  assert.equal(f.call("status", { id: plan.id }).state, "blocked");
  assert.deepEqual(f.changes, []);
  fs.unlinkSync(path.join(dir, "HOLD"));
  await assert.rejects(liveCheck(dir, catalog, get));
});
test("U3 an unacknowledged held coordinator restores the prior signed version once", async (t) => {
  const f = await heldLab(t);
  f.start();
  for (let i = 0; i < 12 && !f.changes.length; i++) await f.step();
  const r = localRecord(f.home),
    calls = [];
  assert.equal(r.state, "waiting");
  await watchdog(f.home, (a) => calls.push(a), assert.fail, r.deadline + 1);
  await watchdog(f.home, (a) => calls.push(a), assert.fail, r.deadline + 2);
  assert.deepEqual(calls, ["Stop", "Start"]);
  assert.equal(current(f.home), f.before);
  assert.equal(localRecord(f.home).state, "rolled-back");
  assert.ok(fs.existsSync(path.join(f.home, "HOLD")));
});
test(
  "U4 Windows Enroll starts the managed limited agent and watchdog from one pairing ZIP",
  { skip: process.platform !== "win32" },
  async (t) => {
    let server, window;
    t.after(async () => {
      if (window) {
        window.close();
        await window.done;
      }
      if (server) await new Promise((resolve) => server.close(resolve));
    });
    const root = temp(t),
      home = child(root, "control"),
      issuer = child(root, "issuer"),
      tools = child(root, "tools");
    const host = "127.0.0.2",
      ip = "127.0.0.1";
    const freePort = async () => {
      const s = createServer();
      s.listen(0, host);
      await once(s, "listening");
      const port = s.address().port;
      await new Promise((resolve) => s.close(resolve));
      return port;
    };
    const port = await freePort();
    initialize(home, issuer, host, port, catalog);
    fs.writeFileSync(path.join(home, "HOLD"), "");
    const keys = { ...pins, scope: "listener-only", release };
    write(path.join(home, "listener-keys.json"), keys);
    server = coordinator(home);
    server.listen(port, host);
    await once(server, "listening");
    const pairing = await freePort();
    const mock = {
      ...archive,
      "sync-node.ps1": "param($Checkout)",
      "enroll.mjs": archive["enroll.mjs"].replace(
        "const pairingPort = 9444;",
        "const pairingPort = " + pairing + ";",
      ),
      "install.ps1": archive["install.ps1"].replaceAll(
        "-ScheduledTask",
        "-FixtureTask",
      ),
    };
    const artifact = buildArtifact(mock, commits, pub.key);
    write(path.join(home, "active.json"), {
      digest: stage(home, artifact, pub.pub).digest,
    });
    const profile = pairingProfile(home, { spare: ip }, bundleVersion);
    const members = path.join(root, "members.json");
    write(members, profile.members);
    execFileSync(
      process.execPath,
      [path.join(source, "enroll.mjs"), "profile", home, tools, members],
      { stdio: "pipe" },
    );
    window = await openPairing(
      home,
      issuer,
      profile,
      (entry) => entry.id === "spare" && entry.ip === ip,
      { port: pairing },
    );
    const script = path.join(root, "join.ps1");
    fs.writeFileSync(
      script,
      String.raw`
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$env:LOCALAPPDATA="$PSScriptRoot\user"
New-Item -ItemType Directory -Path "$env:LOCALAPPDATA\checkout\.git" -Force | Out-Null
$global:running=$false
$global:watch=$false
function Get-FixtureTask {if($global:running){[pscustomobject]@{Actions=@($global:action);State='Running';Principal=@{UserId=$env:USERNAME;RunLevel='Limited';LogonType='Interactive'}}}}
function New-FixtureTaskAction {param($Execute,$Argument,$WorkingDirectory) @{Execute=$Execute;Arguments=$Argument;WorkingDirectory=$WorkingDirectory}}
function New-FixtureTaskPrincipal {param($RunLevel) if($RunLevel -ne 'Limited'){throw 'Elevated'}; 'limited'}
function New-FixtureTaskTrigger {'timer'}
function New-FixtureTaskSettingsSet {'settings'}
function Register-FixtureTask {param($Action) if($Action.Arguments -like '* watch'){$global:watch=$true}else{$global:action=$Action}}
function Start-FixtureTask {$global:running=$true}
function Start-Sleep {}
& "$PSScriptRoot\tools\install.ps1" Enroll -Checkout "$env:LOCALAPPDATA\checkout" -Context fixture
if(!$global:watch -or !$global:running){throw 'Missing tasks'}
`,
    );
    const { stdout } = await promisify(execFile)(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-File", script],
      { windowsHide: true, timeout: 30000 },
    );
    assert.match(stdout, /Running agent/);
    const agent = path.join(root, "user", "FractoLabH1");
    assert.equal(current(agent), current(home));
    assert.ok(fs.existsSync(path.join(agent, "HOLD")));
    assert.ok(!fs.existsSync(path.join(agent, "listener-operator.key")));
  },
);
test("U4 enrollment binds the held authority and signed bundle to code verification and mutual TLS", async (t) => {
  let server, window;
  t.after(async () => {
    if (window) {
      window.close();
      await window.done;
    }
    if (server) await new Promise((resolve) => server.close(resolve));
  });
  const root = temp(t),
    home = child(root, "control"),
    issuer = child(root, "issuer"),
    dir = child(root, "agent");
  const portServer = createServer();
  portServer.listen(0, "127.0.0.1");
  await once(portServer, "listening");
  const port = portServer.address().port;
  await new Promise((resolve) => portServer.close(resolve));
  initialize(home, issuer, "127.0.0.1", port, catalog);
  const bundle = buildArtifact(archive, commits, pub.key);
  const keys = { ...pins, scope: "listener-only", release };
  for (const folder of [home, dir]) {
    fs.writeFileSync(path.join(folder, "HOLD"), "");
    write(path.join(folder, "listener-keys.json"), keys);
    write(path.join(folder, "active.json"), {
      digest: stage(folder, bundle, pub.pub).digest,
    });
  }
  server = coordinator(home);
  server.listen(port, "127.0.0.1");
  await once(server, "listening");

  const id = "spare",
    ip = "127.0.0.2",
    profile = pairingProfile(home, { [id]: ip }, bundleVersion);
  let code,
    count = 0;
  window = await openPairing(
    home,
    issuer,
    profile,
    (entry) => {
      count++;
      return entry.code === code;
    },
    { port: 0 },
  );

  const join = (p) =>
    pairAgent(
      dir,
      p,
      id,
      ip,
      (entry) => {
        code = entry.code;
      },
      window.port,
    );
  const { listener, ...stripped } = profile;
  assert.ok(listener);
  await assert.rejects(join(stripped), /listener-binding/);
  await assert.rejects(
    join({ ...profile, listener: hash("different") }),
    /listener-binding/,
  );
  await join(profile);
  assert.equal(count, 1);
  const probe = await client(dir, "agent")("probe", { version, release });
  assert.equal(probe.listenerPins, hash(JSON.stringify(keys)));
  assert.equal(probe.authenticated, true);
  const operator = client(home, "operator");
  for (const action of ["runtimestart", "releasestart", "rebootstart"])
    await assert.rejects(operator(action, {}));
  assert.equal((await operator("hosts")).hold, "read-only");
  assert.ok(!fs.existsSync(path.join(dir, "listener-operator.key")));
});
test(
  "U2/U4 Windows conversion preserves identity, rolls back and produces a pinned enrollment package",
  { skip: process.platform !== "win32" },
  (t) => {
    const root = temp(t),
      tools = child(root, "tools"),
      admin = child(root, "operator"),
      client = child(root, "client"),
      home = child(admin, "FractoLabH1"),
      agent = child(client, "FractoLabH1"),
      issuer = child(root, "issuer");
    const { authority } = initialize(home, issuer, "127.0.0.1", 9443, catalog);
    const req = path.join(root, "req"),
      grant = req + ".grant";
    approve(
      home,
      issuer,
      req,
      request(agent, "lab98", flight.lab98, req).fingerprint,
      grant,
    );
    accept(agent, grant, authority);
    write(path.join(agent, "machine.json"), { survey: "preserved" });
    // The supervised recovery below is specific to the 1.6.4 installer.
    const mock = {
      ...archive,
      "listener.mjs": archive["listener.mjs"]
        .replace('predecessors = ["1.19.3"]', 'predecessors = ["1.6.3"]')
        .replace('bundleVersion = "1.19.5"', 'bundleVersion = "1.6.4"'),
      "listener-launch.mjs": archive["listener-launch.mjs"].replace(
        "await liveCheck(base, policy(base).catalog);",
        "check(process.env.FIXTURE_IDLE === 'yes', 'busy-fixture');",
      ),
    };
    assert.ok(mock["listener-launch.mjs"].includes("busy-fixture"));
    for (const f of ["install.ps1", "listener-task.ps1"]) {
      mock[f] = mock[f]
        .replaceAll("=Get-LabListenerPair ", "=Get-FixturePair ")
        .replaceAll("-ScheduledTask", "-FixtureTask")
        .replaceAll(
          /^( +)Confirm-LabConnection$/gm,
          "$1Test-FixtureConnection",
        );
      assert.ok(!mock[f].includes("-ScheduledTask"));
    }
    const artifact = buildArtifact(mock, commits, pub.key);
    artifact.packet = seal(
      { ...unseal(artifact.packet, pub.pub), version: "1.6.4", predecessors: ["1.6.3"] },
      pub.key,
    );
    for (const [file, data] of Object.entries(mock))
      fs.writeFileSync(path.join(tools, file), data);
    write(path.join(tools, "bundle.json"), artifact);
    write(path.join(tools, "catalog.json"), catalog);
    const keyfile = path.join(root, "publisher.json");
    write(keyfile, pub.pub);
    for (const dir of [home, agent]) {
      fs.writeFileSync(path.join(dir, "HOLD"), "frozen");
      for (const f of files)
        fs.writeFileSync(
          path.join(dir, f),
          f === "labctl.mjs" ? "prior" : mock[f],
        );
    }
    const preserve = () => [
      ...[
        "agent.key",
        "agent.crt",
        "identity.json",
        "machine.json",
        "policy.json",
        "HOLD",
      ].map((f) => hash(fs.readFileSync(path.join(agent, f)))),
      ...["registry.json", "policy.json", "server.key", "HOLD"].map((f) =>
        hash(fs.readFileSync(path.join(home, f))),
      ),
    ];
    const initial = preserve();
    const run = (base, ...args) =>
      execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", ...args],
        {
          env: { ...process.env, LOCALAPPDATA: base, FIXTURE_IDLE: "yes" },
          windowsHide: true,
          stdio: "pipe",
          encoding: "utf8",
          timeout: 30000,
        },
      );
    const convert = (base, src, ...args) =>
      run(
        base,
        "-File",
        path.resolve("test/fixtures/lab_convert.ps1"),
        "-Source",
        src,
        ...args,
      );
    assert.match(
      convert(admin, tools, "-Publisher", keyfile),
      /PASS coordinator/,
    );
    const zip = path.join(root, "pair.zip"),
      pair = path.join(root, "pair");
    run(
      admin,
      "-File",
      path.join(tools, "install.ps1"),
      "PairPackage",
      "-OutputFile",
      zip,
    );
    run(
      admin,
      "-Command",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('" +
        zip.replaceAll("'", "''") +
        "','" +
        pair.replaceAll("'", "''") +
        "')",
    );
    assert.ok(!fs.readdirSync(pair).some((f) => f.endsWith(".key")));
    const pins = read(path.join(pair, "listener-keys.json"));
    assert.equal(pins.scope, "listener-only");
    assert.deepEqual(pins, read(path.join(home, "listener-keys.json")));
    const launcher = path.join(pair, "listener-launch.mjs");
    const validate = () =>
      execFileSync(
        process.execPath,
        [launcher, "validate", pair, path.join(pair, "listener-keys.json")],
        { stdio: "pipe" },
      );
    validate();
    write(path.join(pair, "listener-keys.json"), {
      ...pins,
      approver: app.pub,
    });
    assert.throws(validate);
    write(path.join(pair, "listener-keys.json"), pins);
    assert.match(convert(client, pair, "-Rollback"), /Rolled back/);
    assert.equal(
      fs.readFileSync(path.join(agent, "labctl.mjs"), "utf8"),
      "prior",
    );
    assert.ok(!fs.existsSync(path.join(agent, "listener-keys.json")));
    assert.match(convert(client, pair), /PASS agent/);
    assert.equal(current(agent), current(home));
    assert.equal(
      report(agent, randomUUID(), release).readiness,
      "approval-required",
    );
    assert.deepEqual(preserve(), initial);
    assert.throws(() => convert(client, pair));
    // Simulate a signed preceding listener with the legacy direct Node tasks.
    const previous = buildArtifact(mock, commits, pub.key);
    previous.packet = seal(
      {
        ...unseal(previous.packet, pub.pub),
        version: "1.6.3",
        predecessors: ["1.6.2"],
      },
      pub.key,
    );
    const prior = stage(agent, previous, pub.pub);
    write(path.join(agent, "active.json"), { digest: prior.digest });
    const watcher = path.join(agent, "listener-watch.mjs");
    fs.writeFileSync(watcher, "// legacy watchdog");
    const block = path.join(agent, "LISTENER-HOLD");
    fs.writeFileSync(block, "");
    assert.throws(() => convert(client, tools, "-Refresh"), /Check holds/);
    fs.unlinkSync(block);
    assert.match(
      convert(client, tools, "-Refresh", "-Rollback"),
      /Rolled back/,
    );
    assert.equal(current(agent), prior.digest);
    assert.equal(fs.readFileSync(watcher, "utf8"), "// legacy watchdog");
    assert.match(convert(client, tools, "-Refresh"), /PASS agent visible listener and hidden watchdog/);
    assert.deepEqual(fs.readFileSync(watcher), fs.readFileSync(path.join(tools, "listener-watch.mjs")));
    assert.equal(current(agent), current(home));
    assert.deepEqual(preserve(), initial);
    assert.throws(() => convert(client, tools, "-Refresh"));

    // A supervised bootstrap refresh may bridge the interrupted 1.6.2
    // handoff only with matching signed source, staged bundle and receipt.
    const old = buildArtifact(mock, commits, pub.key);
    old.packet = seal(
      {
        ...unseal(old.packet, pub.pub),
        version: "1.6.2",
        predecessors: ["1.6.1"],
      },
      pub.key,
    );
    const before = manifestId(old.packet);
    const recoveryId = randomUUID();
    const hosts = [home, agent].map((dir, i) => ({
      id: i ? "lab98" : "coordinator",
      session: randomUUID(),
      version: "1.6.2",
      before,
      cert: pin(
        fs.readFileSync(path.join(dir, i ? "agent.crt" : "server.crt")),
      ),
    }));
    const plan = {
      id: recoveryId,
      scope: "listener-only",
      operation: "listener.update",
      hosts,
      release,
      policy: hash(
        JSON.stringify(read(path.join(home, "policy.json")).catalog),
      ),
      target: prior.digest,
      expires: Date.now() + 600000,
      rollback: "once",
    };
    const ticket = seal(
      plan,
      fs.readFileSync(path.join(home, "listener-operator.key")),
    );
    for (const [i, dir] of [home, agent].entries()) {
      const base = i ? client : admin;
      stage(dir, old, pub.pub);
      stage(dir, previous, pub.pub);
      write(path.join(dir, "active.json"), { digest: before });
      write(path.join(dir, "watchdog.json"), { at: Date.now() });
      const local = path.join(dir, "listener-local.json");
      const receipt = {
        id: recoveryId,
        host: hosts[i].id,
        before,
        target: prior.digest,
        at: Date.now(),
        state: i ? "staged" : "blocked",
        ticket,
      };
      write(local, receipt);
      const repair = (id, ...args) =>
        convert(base, tools, "-Refresh", "-RecoverRun", id, ...args);
      assert.throws(() => convert(base, tools, "-Refresh"), /Unresolved/);
      assert.throws(() => repair(randomUUID()), /Unexpected recovery/);
      write(local, { ...receipt, state: "switching" });
      assert.throws(() => repair(recoveryId), /Unexpected recovery/);
      write(local, { ...receipt, target: before });
      assert.throws(() => repair(recoveryId), /wrong-recovery-ticket/);
      write(local, receipt);
      assert.match(repair(recoveryId, "-Rollback"), /Rolled back/);
      assert.equal(current(dir), before);
      assert.deepEqual(read(local), receipt);
      assert.match(repair(recoveryId), /PASS/);
      assert.equal(current(dir), manifestId(artifact.packet));
      assert.equal(read(local).state, "recovered");
      assert.equal(read(local).id, recoveryId);
      assert.deepEqual(preserve(), initial);
    }
  },
);
test("H3a checks holds and approvals, stages the entire roster and switches once in order", async (t) => {
  const f = await lab(t);
  const windowPath = path.join(f.home, "listener-window.json"),
    window = read(windowPath);
  write(windowPath, { ...window, h3: false });
  assert.throws(f.draft);
  write(windowPath, window);
  const hold = path.join(f.home, "HOLD");
  fs.writeFileSync(hold, "");
  assert.throws(f.draft);
  assert.equal(localRecord(f.home), null);
  fs.unlinkSync(hold);
  const watch = path.join(f.homes.lab98, "watchdog.json");
  write(watch, { at: 0 });
  await f.cycle();
  assert.equal(
    f.call("hosts").listener.hosts.find((x) => x.id === "lab98").readiness,
    "watchdog-offline",
  );
  assert.throws(f.draft);
  write(watch, { at: Date.now() });
  await f.cycle();
  const p = f.draft();
  assert.throws(() => f.start({ ...p, expires: Date.now() - 1 }));
  assert.throws(() => f.start({ ...p, hosts: p.hosts.slice(0, -1) }));
  assert.throws(() => f.call("listenerstart", { ticket: seal(p, pub.key) }));
  assert.throws(() =>
    f.call("listenerstart", { ticket: seal(p, app.key) }, "observer"),
  );
  f.start(p);
  assert.throws(() =>
    f.call("run", {
      operation: "host.inspect",
      group: "lab",
      release,
      id: randomUUID(),
    }),
  );
  for (let i = 0; i < 24; i++) {
    await f.step();
    const status = f.call("status", { id: p.id });
    if (status.done) {
      assert.ok(status.ok, JSON.stringify(status));
      break;
    }
  }
  assert.deepEqual(f.changes, ["coordinator", "lab98", "lab182"]);
  assert.equal(f.start(p).ok, true);
  assert.equal(f.start().ok, true);
  assert.deepEqual(read(path.join(f.home, "registry.json")), f.registry);
  for (const dir of Object.values(f.homes)) {
    assert.equal(current(dir), f.target);
    assert.equal(localRecord(dir).state, "complete");
  }
});
test("H3a shortened authorization blocks a signed rollout before switching", async (t) => {
  const f = await lab(t),
    p = f.draft();
  f.start(p);
  const file = path.join(f.home, "listener-window.json");
  write(file, { ...read(file), until: p.expires - 10000 });
  await f.cycle();
  assert.equal(f.call("status", { id: p.id }).state, "blocked");
  assert.deepEqual(f.changes, []);
});
test("H3a watchdog checks the applied application while retaining the original operation catalog", async (t) => {
  const f = await lab(t);
  const revisions = { ...commits, fracto: "a".repeat(40) },
    node = "22.24.0";
  const event = releaseEvent(
    revisions,
    {
      node,
      agent: version,
      helper: "1.0.0",
      build: "node:" + node + "-bookworm@sha256:" + hash("build"),
      runtime: "node:" + node + "-bookworm-slim@sha256:" + hash("runtime"),
      msi: { arch: "x64", publisher: "OpenJS Foundation", sha256: hash("msi") },
    },
    pub.key,
    node,
  );
  const approval = seal(
    {
      operation: "release.update",
      release: marker(revisions),
      manifest: manifestId(event),
    },
    app.key,
  );
  for (const home of Object.values(f.homes)) {
    write(path.join(home, "deployment.json"), pins);
    write(path.join(home, "applied-release.json"), { approval, event });
  }
  const plan = f.draft();
  assert.equal(plan.release, release);
  f.start(plan);
  const observed = [];
  for (let i = 0; i < 24 && !f.call("status", { id: plan.id }).done; i++) {
    await f.step(async (_home, active) => observed.push(active.release));
  }
  assert.deepEqual(observed, Array(3).fill(marker(revisions)));
  assert.ok(f.call("status", { id: plan.id }).ok);
});
test("lost canary rolls back only once, blocks second agent and requires a fresh plan", async (t) => {
  const f = await lab(t),
    p = f.draft();
  f.start(p);
  for (let i = 0; i < 18 && f.changes.length < 2; i++) await f.step();
  const agent = f.homes.lab98;
  const calls = [];
  for (let i = 0; i < 2; i++)
    await watchdog(agent, (a) => calls.push(a), undefined, Date.now() + 300001);
  assert.deepEqual(calls, ["Stop", "Start"]);
  assert.equal(current(agent), f.before);
  await f.cycle();
  assert.equal(f.call("status", { id: p.id }).state, "blocked");
  assert.equal(current(f.homes.lab182), f.before);
  assert.equal(f.start(p).state, "blocked");
  const resume = f.start();
  for (let i = 0; i < 24 && !f.call("status", { id: resume.id }).done; i++)
    await f.step();
  assert.equal(f.call("status", { id: resume.id }).ok, true);
  assert.deepEqual(f.changes, ["coordinator", "lab98", "lab98", "lab182"]);
});
test("watchdog rechecks holds and never starts a pending handoff during freeze", async (t) => {
  const f = await lab(t);
  f.start();
  for (let i = 0; i < 10 && localRecord(f.home)?.state !== "pending"; i++)
    await f.cycle();
  fs.writeFileSync(path.join(f.home, "HOLD"), "");
  const calls = [];
  await watchdog(f.home, (a) => calls.push(a));
  assert.deepEqual(calls, []);
  assert.equal(current(f.home), f.before);
  assert.equal(localRecord(f.home).state, "blocked");
});
test("failed coordinator recovery locks the run without attempting either agent", async (t) => {
  const f = await lab(t);
  const p = f.draft();
  f.start(p);
  for (let i = 0; i < 10 && !f.changes.length; i++) await f.step();
  const calls = [];
  for (let i = 0; i < 2; i++)
    await watchdog(
      f.home,
      (a) => {
        calls.push(a);
        throw Error("task unavailable");
      },
      undefined,
      Date.now() + 300001,
    );
  assert.deepEqual(calls, ["Stop"]);
  assert.equal(localRecord(f.home).state, "blocked");
  await f.cycle();
  assert.equal(f.call("status", { id: p.id }).state, "blocked");
  assert.deepEqual(f.changes, ["coordinator"]);
  assert.throws(() => f.start(), /local-recovery/);
});
test(
  "signed Windows bootstrap keeps state separate, detects changed executable and registers no live task",
  { skip: process.platform !== "win32" },
  (t) => {
    const base = temp(t),
      dir = child(base, "bundle"),
      issuer = path.join(base, "issuer");
    for (const f of files) fs.writeFileSync(path.join(dir, f), archive[f]);
    const artifact = buildArtifact(archive, commits, pub.key);
    write(path.join(dir, "bundle.json"), artifact);
    write(path.join(dir, "catalog.json"), catalog);
    const keyfile = path.join(base, "keys.json");
    const run = (...args) =>
      execFileSync(
        "powershell.exe",
        [
          "-NonInteractive",
          "-NoProfile",
          "-File",
          path.join(dir, "install.ps1"),
          ...args,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, LOCALAPPDATA: base },
          stdio: "pipe",
          windowsHide: true,
        },
      );
    write(keyfile, { publisher: app.pub, approver: app.pub });
    assert.throws(() => run("DryRun", "-ListenerKeys", keyfile));
    assert.equal(fs.existsSync(path.join(base, "FractoLabH1")), false);
    write(keyfile, pins);
    assert.match(run("DryRun", "-ListenerKeys", keyfile), /1\.2\.0/);
    const deployFile = path.join(base, "deployment.json");
    const deployment = {
      ...pins,
      mode: "coupled",
      h3: true,
      h3a: false,
      freeze: false,
      until: 0,
    };
    write(deployFile, deployment);
    assert.throws(
      () =>
        run(
          "DryRun",
          "-ListenerKeys",
          keyfile,
          "-DeploymentPolicy",
          deployFile,
        ),
      /acceptance required/,
    );
    const autoPolicy = {
      ...deployment,
      h3a: true,
      h4: false,
      until: 3,
      automation: {
        schedule: true,
        reboot: false,
        group: "lab",
        hosts: ["lab98", "lab182"],
        start: 1,
        end: 2,
      },
    };
    const dry = () =>
      run("DryRun", "-ListenerKeys", keyfile, "-DeploymentPolicy", deployFile);
    write(deployFile, autoPolicy);
    assert.throws(dry, /H4 acceptance/);
    write(deployFile, { ...autoPolicy, h4: true });
    assert.match(dry(), /1\.2\.0/);
    write(deployFile, { ...deployment, freeze: true });

    assert.equal(
      JSON.parse(
        run(
          "Initialize",
          "-Address",
          "127.0.0.1",
          "-Issuer",
          issuer,
          "-ListenerKeys",
          keyfile,
          "-DeploymentPolicy",
          deployFile,
        ),
      ).release,
      release,
    );
    const home = path.join(base, "FractoLabH1");
    run("ApprovalKeys");
    const publicKeys = ["routine", "reboot", "patch"].map((role) =>
      read(path.join(home, role + ".key.pub.json")),
    );
    assert.equal(new Set(publicKeys.map((k) => k.n)).size, 3);
    assert.throws(() => run("ApprovalKeys"), /Key already exists/);
    const automatic = {
      ...autoPolicy,
      h4: true,
      automation: {
        ...autoPolicy.automation,
        schedule: false,
        automatic: true,
        routine: publicKeys[0],
      },
    };
    write(deployFile, automatic);
    assert.match(dry(), /1\.2\.0/);
    automatic.automation.routine = pins.publisher;
    write(deployFile, automatic);
    assert.throws(dry, /Separate public routine key/);
    assert.equal(current(home), manifestId(artifact.packet));
    assert.equal(read(path.join(home, "deployment.json")).freeze, true);
    assert.ok(report(home, randomUUID()).info.digest);
    fs.appendFileSync(
      path.join(home, "versions", current(home), "agent.mjs"),
      "// drift",
    );
    assert.equal(report(home, randomUUID()).info.error, "integrity");
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [path.join(home, "labctl.mjs"), home, "hosts"],
          { stdio: "pipe" },
        ),
      /installed-integrity/,
    );
  },
);

const assetName = "MeshTilePreview-DG0jkBp3.js";
const require = createRequire(import.meta.url);
test("ui.apply, verify and undo reach only the selected agent and survive lost replies", async (t) => {
  const root = fs.realpathSync(temp(t));
  const home = child(root, "coordinator"),
    worker = child(root, "worker");
  const issuer = child(root, "issuer");
  const { authority } = initialize(home, issuer, "127.0.0.1", 9443, catalog);
  const req = path.join(root, "request"),
    grant = req + ".grant";
  approve(
    home,
    issuer,
    req,
    request(worker, "lab98", flight.lab98, req).fingerprint,
    grant,
  );
  accept(worker, grant, authority);
  for (const dir of [home, worker]) {
    write(path.join(dir, "listener-keys.json"), {
      ...pins,
      scope: "listener-only",
      release,
    });
    fs.writeFileSync(path.join(dir, "HOLD"), "frozen");
  }
  fs.writeFileSync(path.join(home, "listener-operator.key"), app.key);
  const artifact = buildArtifact(archive, commits, pub.key);
  stage(worker, artifact, pub.pub);
  write(path.join(worker, "active.json"), { digest: manifestId(artifact.packet) });
  const registry = read(path.join(home, "registry.json"));
  const journal = new Journal(":memory:", catalog);
  t.after(() => journal.close());
  journal.uiKey = app.pub;
  const call = (actor, action, data = {}) =>
    journal.dispatch(actor, registry, action, data);
  const dir = child(child(root, "dist"), "assets"),
    asset = path.join(dir, assetName);
  const original = "console.log('before')",
    next = "console.log('after')";
  fs.writeFileSync(asset, original);
  const input = path.join(root, "updated.js");
  fs.writeFileSync(input, next);
  let executions = 0,
    drop = true;
  const poll = agent(
    worker,
    (action, data) => {
      if (action === "uiresult" && drop) {
        drop = false;
        assert.throws(() => call("operator", action, data));
        assert.throws(() => call("lab98", action, { ...data, current: hash("lie") }));
        throw Error("lost reply");
      }
      return call("lab98", action, data);
    },
    undefined,
    (plan, content, ip) =>
      runUI(
        plan,
        content,
        ip,
        (request) => {
          executions++;
          return overlayUI(root, request, require);
        },
        (url) => {
          if (plan.file === "index.html") {
            assert.equal(url,"http://10.0.0.98:3000/");
            return new Response(fs.readFileSync(path.join(root,"dist","index.html")));
          }
          assert.equal(url, "http://10.0.0.98:3000/assets/" + assetName);
          return new Response(fs.readFileSync(asset));
        },
      ),
  );
  await poll();
  const send = async (action, data) => {
    if (action === "uistart") {
      assert.throws(() => call("observer", action, data));
      assert.throws(() => call("lab98", action, data));
      const plan = uiTicket(data, app.pub, release);
      assert.throws(() =>
        call("operator", action, {
          ...data,
          ticket: seal({ ...plan, session: randomUUID() }, app.key),
        }),
      );
      const reply = call("operator", action, data);
      assert.throws(() => call("operator", action, data));
      if (drop) await assert.rejects(poll(), /lost reply/);
      await poll();
      return reply;
    }
    return call("operator", action, data);
  };
  const run = (op, ...flags) =>
    uiCommand(home, send, op, "lab98", [assetName, ...flags]);
  const applied = await run("ui.apply", hash(original), input);
  assert.equal(executions, 1);
  assert.equal(applied.current, hash(next));
  assert.equal(applied.backup, hash(original));
  assert.equal(fs.readFileSync(asset, "utf8"), next);
  assert.equal((await run("ui.verify", hash(next))).ok, true);
  assert.equal((await run("ui.apply", hash("stale"), input)).issue, "ui-base-mismatch");
  assert.equal((await run("ui.undo", hash(original))).issue, "ui-base-mismatch");
  assert.equal((await run("ui.undo", hash(next))).current, hash(original));
  assert.equal(fs.readFileSync(asset, "utf8"), original);
  assert.equal((await run("ui.undo", hash(original))).issue, "ui-no-backup");
  assert.equal((await run("ui.verify")).backup, null);
  fs.writeFileSync(input, "function broken(");
  await assert.rejects(run("ui.apply", hash(original), input), /ui-invalid-asset/);
  assert.equal(fs.readFileSync(asset, "utf8"), original);
  const index = path.join(root,"dist","index.html"), before = "old entry";
  fs.writeFileSync(index,before);
  const dist = child(root,"candidate"), js = "assets/app-12345678.js";
  child(dist,"assets");
  const html = '<script type="module" src="/'+js+'"></script>';
  fs.writeFileSync(path.join(dist,"index.html"),html);
  fs.writeFileSync(path.join(dist,js),next);
  const manifest = path.join(child(dist,".vite"),"manifest.json");
  fs.writeFileSync(manifest,JSON.stringify({"index.html":{isEntry:true,file:js,imports:["missing"]}}));
  const bundle = (op,...flags)=>uiCommand(home,send,op,"lab98",["index.html",...flags]);
  await assert.rejects(bundle("ui.apply",hash(before),dist),/ui-invalid-asset/);
  fs.writeFileSync(manifest,JSON.stringify({"index.html":{isEntry:true,file:js}}));
  journal.uiChunk = (p,offset,len)=>fs.readFileSync(path.join(home,"ui-"+p.id+".gz")).subarray(offset,offset+len).toString("base64");
  assert.equal((await bundle("ui.apply",hash(before),dist)).current,hash(html));
  assert.equal(fs.readFileSync(asset,"utf8"),original);
  assert.equal((await bundle("ui.verify",hash(html))).backup,hash(before));
  assert.equal((await bundle("ui.undo",hash(html))).current,hash(before));
  assert.equal(fs.readFileSync(path.join(root,"dist",js),"utf8"),next);
  fs.writeFileSync(path.join(dist,js),"conflicting content");
  assert.equal((await bundle("ui.apply",hash(before),dist)).issue,"ui-base-mismatch");
  assert.equal(fs.readFileSync(index,"utf8"),before);
  assert.equal(
    journal.db.prepare("SELECT count(*) n FROM ui_jobs WHERE request IS NOT NULL").get()
      .n,
    0,
  );
});

test("ui tickets reject altered, oversized, expired, wrong-release or non-asset requests", () => {
  const bytes = Buffer.from("a{}");
  const p = {
    kind: "fracto.ui.v1",
    host: "lab98",
    operation: "ui.apply",
    session: randomUUID(),
    id: randomUUID(),
    issued: Date.now(),
    release,
    file: "index-abcde123.css",
    expected: hash("old"),
    target: hash(bytes),
  };
  const ticket = (changes = {}, body = bytes, key = app.key) =>
    uiTicket(
      {
        ticket: seal({ ...p, ...changes }, key),
        content: body.toString("base64"),
      },
      app.pub,
      release,
    );
  assert.deepEqual(ticket(), p);
  for (const file of [
    "../" + assetName,
    "index.html",
    "X-12345678.js.map",
    "/tmp/" + assetName,
    "a\\x-12345678.js",
  ])
    assert.throws(() => ticket({ file }));
  assert.throws(() => ticket({ issued: p.issued - 91000 }));
  assert.throws(() => ticket({ release: hash("another") }));
  assert.throws(() => ticket({ operation: "shell" }));
  assert.throws(() => ticket({}, Buffer.from("altered")));
  assert.throws(() => ticket({}, bytes, pub.key));
  const large = Buffer.alloc(uiLimit + 1);
  assert.throws(() => ticket({ target: hash(large) }, large));
});

test("ui.verify compares served bytes with the installed file and redacts failures", async () => {
  const execute = () => ({ current: hash("installed"), backup: null });
  const run = (handler) =>
    runUI({ file: assetName }, null, "127.0.0.1", handler, () => new Response("stale"));
  assert.equal((await run(execute)).issue, "ui-verification-failed");
  assert.deepEqual(
    await run(() => {
      throw Error("private docker error");
    }),
    { issue: "ui-unavailable", current: null, backup: null },
  );
});

test("UI Docker adapter pins the managed image, sends data on stdin and keeps the latest undo outside dist", (t) => {
  const root = fs.realpathSync(temp(t));
  const asset = path.join(child(child(root, "dist"), "assets"), assetName);
  fs.writeFileSync(asset, "original");
  const context = "desktop-linux",
    image = "sha256:" + hash("image"),
    id = hash("container");
  write(path.join(root, "machine.json"), { root, context });
  write(path.join(root, ".fracto-production.json"), {
    schema_version: 1,
    current: { name: "fracto", container_id: id, image_id: image },
  });
  let running = image,
    calls = 0;
  function docker(cmd, args, options) {
    assert.equal(cmd, "docker");
    assert.equal(options.windowsHide, true);
    if (args[0] === "context") return args[1] === "show" ? context : "npipe:local";
    if (args[0] === "container") {
      assert.equal(args.at(-1), id);
      return running + " true";
    }
    calls++;
    assert.deepEqual(args.slice(0, -1), [
      "exec",
      "-i",
      id,
      "node",
      "--input-type=commonjs",
      "-e",
    ]);
    const script = args.at(-1);
    assert.ok(script.includes('"/app/servers/fracto-ui"'));
    assert.ok(!script.includes("shouldNeverExecute"));
    return execFileSync(
      process.execPath,
      [
        ...args.slice(4, -1),
        script.replace('"/app/servers/fracto-ui"', () => JSON.stringify(root)),
      ],
      { input: options.input, encoding: "utf8", windowsHide: true },
    );
  }
  const run = (expected, value) =>
    dockerUI(
      root,
      {
        operation: value ? "ui.apply" : "ui.undo",
        file: assetName,
        expected: hash(expected),
        content: value ? Buffer.from(value).toString("base64") : null,
        target: value ? hash(value) : null,
      },
      docker,
    );
  const first = "throw Error('shouldNeverExecute')",
    second = "console.log('second')";
  running = "sha256:" + hash("different");
  assert.throws(() => run("original", first));
  assert.equal(calls, 0);
  running = image;
  assert.equal(run("original", first).backup, hash("original"));
  assert.equal(run(first, second).backup, hash(first));
  assert.deepEqual(fs.readdirSync(path.dirname(asset)), [assetName]);
  assert.equal(run(second).current, hash(first));
  assert.equal(fs.readFileSync(asset, "utf8"), first);
  assert.throws(() => run(first), /ui-no-backup/);
  fs.renameSync(path.join(root,".fracto-production.json"),path.join(root,"old-registration.json"));
  write(path.join(child(root,".git"),"fracto-build.json"),{image});
  const compose = (cmd,args,options)=> {
    if (args[0] !== "compose") return docker(cmd,args,options);
    assert.deepEqual(args.slice(-4),["ps","-q","--no-trunc","fracto"]);
    return id;
  };
  assert.equal(dockerUI(root,{operation:"ui.verify",file:assetName},compose).current,hash(first));
});
