import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { once } from "node:events";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import {
  initialize,
  request,
  approve,
  accept,
  revoke,
} from "../deploy/lab-host/enroll.mjs";
import {
  hash,
  version,
  flight,
  operations,
  workflows,
  repos,
  marker,
  scripts,
  write,
  read,
  jsonFile,
  policy,
  localPath,
  pin,
  address,
  identity,
} from "../deploy/lab-host/common.mjs";
import { Journal, validate, drift } from "../deploy/lab-host/jobs.mjs";
import {
  agent,
  runStep,
  workerEnvironment,
  validateJob,
} from "../deploy/lab-host/agent.mjs";
import {
  client,
  coordinator,
  principal,
  cli,
} from "../deploy/lab-host/network.mjs";
import {
  empty,
  checkoutInstallation,
  runtimeIdle,
  matchesImageNode,
  parseCheck,
  evidence,
  tree,
} from "../deploy/lab-host/inspect.mjs";
import { checked_ref } from "../scripts/push_check.js";

test("mesh accepts supported image versions and enforces an explicit image pin", () => {
  const v = "NODE_VERSION=22.24.0";
  assert.ok(matchesImageNode([v]));
  assert.equal(matchesImageNode(["NODE_VERSION=22.15.0"]), false);
  assert.ok(matchesImageNode(["OTHER=value", v], "22.24.0"));
  for (const env of [
    [],
    [v, v],
    ["NODE_VERSION=22.23.0"],
    ["NODE_VERSION=24.0.0"],
  ])
    assert.equal(matchesImageNode(env, "22.24.0"), false);
});

test(
  "Windows Node reconciliation with simulated Docker and installer",
  {
    skip: process.platform !== "win32",
  },
  () => {
    execFileSync("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      path.join(import.meta.dirname, "fixtures", "lab_node.ps1"),
    ]);
  },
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
const registry = {
  agents: Object.fromEntries(
    Object.entries(flight).map(([id, ip]) => [
      id,
      { ip, cert: hash(id), enabled: true },
    ]),
  ),
};
const heartbeat = {
  release,
  version,
  boot: hash("boot"),
  busy: false,
  engine: "ok",
};
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-h1-"));
  t.after(async () => {
    await t.cleanup?.();
    fs.rmSync(dir, { force: true, recursive: true });
  });
  return dir;
}
function pass() {
  return {
    ...empty("ok"),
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
    mesh: {
      idle: true,
      paused: true,
      codes: ["010", "011"],
      levels: [12],
      profile: 1,
      freeze: "ok",
      windows: hash("windows"),
      sharing: "ok",
    },
  };
}
function setup(t) {
  let now = Date.now();
  const file = path.join(fixture(t), "state.db");
  let j = new Journal(file, catalog, () => now);
  t.cleanup = () => j.close();
  const call = (actor, action, b = {}) =>
    j.dispatch(actor, registry, action, b);
  const poll = (a) => call(a, "poll", heartbeat).job;
  const run = (id = randomUUID()) =>
    call("operator", "run", {
      operation: "mesh.check",
      group: "flight",
      id,
      release,
    });
  const finish = (a, job, result = pass()) =>
    call(a, "finish", { id: job.id, lease: job.lease, result });
  return {
    call,
    poll,
    run,
    finish,
    tick: (ms) => (now += ms),
    restart: () => {
      j.close();
      j = new Journal(file, catalog, () => now);
    },
  };
}
test("release algorithm, offline members, caller isolation, fixed operations and exact request schemas", (t) => {
  const { call, poll, run } = setup(t);
  assert.equal(checked_ref(commits), "refs/tags/fracto-checked/" + release);
  poll("lab98");
  const r = run();
  assert.equal(r.ok, false);
  assert.equal(r.done, true);
  assert.equal(r.hosts.length, 2);
  assert.equal(poll("lab98"), undefined);
  const b = {
    operation: "host.inspect",
    group: "lab",
    release,
    id: randomUUID(),
  };
  for (const a of ["observer", "lab182", "unknown"])
    assert.throws(() => call(a, "run", b));
  for (const bad of [
    { shell: "x" },
    { args: [] },
    { operation: "mesh.freeze" },
    { operation: "host.inspect --flag" },
    { release: hash("old") },
    { group: "other" },
  ])
    assert.throws(() => call("operator", "run", { ...b, ...bad }));
  assert.throws(() => call("operator", "run", { ...b, id: r.id }));
  assert.throws(() => call("lab98", "status", { id: r.id }));
  assert.equal(call("observer", "status", { id: r.id }).id, r.id);
});
test("persistent two-host handoff rejects spoofed and changed results, deduplicates retries and compares windows", (t) => {
  const { poll, run, finish, call, restart } = setup(t);
  poll("lab98");
  poll("lab182");
  const r = run(),
    a = poll("lab98"),
    b = poll("lab182");
  assert.deepEqual(
    run(r.id).hosts.map((h) => h.state),
    ["running", "running"],
  );
  assert.throws(() => finish("lab98", b));
  assert.throws(() => finish("lab98", a, { ...pass(), output: "credential" }));
  assert.ok(finish("lab98", a).accepted);
  restart();
  assert.ok(finish("lab98", a).accepted);
  assert.throws(() => finish("lab98", a, empty()));
  const other = pass();
  other.mesh.windows = hash("other");
  finish("lab182", b, other);
  const report = call("operator", "results", { id: r.id });
  assert.equal(report.done, true);
  assert.equal(report.ok, false);
  assert.deepEqual(report.issues, ["freeze-windows-mismatch"]);
  assert.ok(!JSON.stringify(report).includes(a.lease));
  assert.equal(poll("lab98"), undefined);
});
test("both flight hosts pass, partial results expire and running work is never reassigned", (t) => {
  const { poll, run, finish, call, tick } = setup(t);
  const both = () => {
    poll("lab98");
    poll("lab182");
  };
  both();
  const r = run();
  for (const a of Object.keys(flight)) finish(a, poll(a));
  const passed = call("operator", "status", { id: r.id });
  assert.equal(passed.ok, true);
  assert.equal(passed.evidence.matchingFrozenWindows, true);
  assert.equal(passed.evidence.missingRoots.length, 30);
  const next = run(),
    job = poll("lab98");
  assert.equal(poll("lab98"), undefined);
  tick(301000);
  assert.equal(finish("lab98", job).accepted, false);
  assert.deepEqual(
    call("operator", "status", { id: next.id }).hosts.map((h) => h.state),
    ["uncertain", "expired"],
  );
  both();
  const cancelled = run();
  assert.equal(
    call("operator", "cancel", { id: cancelled.id }).hosts[0].state,
    "cancelled",
  );
});
test("Windows Node can differ from Docker while the agent must use the selected installation", () => {
  const r = pass();
  r.runtime.imageNode = "22.24.0";
  for (const v of ["22.16.0", "22.23.1", "22.24.1", "22.25.0"]) {
    r.runtime.windowsNode = r.runtime.agentNode = v;
    assert.deepEqual(drift(r, catalog, "mesh.check"), []);
  }
  for (const v of ["22.15.9", "24.0.0", null]) {
    r.runtime.windowsNode = r.runtime.agentNode = v;
    assert.deepEqual(drift(r, catalog, "host.inspect"), ["runtime-drift"]);
  }
  r.runtime.windowsNode = "22.24.0";
  r.runtime.agentNode = "22.23.0";
  assert.deepEqual(drift(r, catalog, "mesh.check"), ["runtime-drift"]);
});
test("only bounded results leave the host and stale service commits identify the exact repo", () => {
  const valid = pass();
  for (const field of [
    { reason: "raw error text" },
    { local: { ...commits, secret: "bad" } },
    { mesh: { ...valid.mesh, codes: ["../"] } },
    { mesh: { ...valid.mesh, windows: "bad" } },
  ])
    assert.throws(() => validate({ ...valid, ...field }));
  const old = { ...valid, running: { ...commits, fracto: "0".repeat(40) } };
  assert.equal(drift(old, catalog, "mesh.check")[0].name, "fracto");
  assert.deepEqual(drift(valid, catalog, "mesh.check"), []);
  assert.ok(
    drift(
      { ...valid, mesh: { ...valid.mesh, sharing: "mismatch" } },
      catalog,
      "mesh.check",
    ).length,
  );
  const job = {
    id: randomUUID(),
    lease: randomUUID(),
    operation: "mesh.check",
    host: "lab98",
    release,
    expires: Date.now() + 230000,
  };
  validateJob(job, "lab98", release);
  for (const bad of [
    { expires: 0 },
    { host: "lab182" },
    { operation: "reboot" },
    { shell: true },
    { release: "wrong" },
  ])
    assert.throws(() => validateJob({ ...job, ...bad }, "lab98", release));
  const env = workerEnvironment({
    ...process.env,
    NODE_OPTIONS: "--require bad",
    GIT_SSH_COMMAND: "no",
    SECRET: "no",
  });
  assert.ok(!env.NODE_OPTIONS && !env.GIT_SSH_COMMAND && !env.SECRET);
});
test("freeze summary binds installation, startup, audit digest and current paused state", async (t) => {
  const root = fixture(t),
    dir = path.join(root, "tmp", "m3-example");
  fs.mkdirSync(dir, { recursive: true });
  const info = { id: "one" },
    live = { paused: true, startup: "a" },
    m = { codes: ["010"] };
  write(path.join(dir, "sources.json"), {
    frozen: live,
    codes: m.codes,
    windows: hash("w"),
  });
  write(path.join(dir, "survey.json"), {
    schema: 1,
    info,
    before: live,
    after: live,
    issues: [],
    state: { outbox: [] },
    audit_sha256: hash("a"),
  });
  fs.writeFileSync(path.join(dir, "audit.json"), "a");
  const tools = {
    qualified: () => true,
    hashFile: (f) => hash(fs.readFileSync(f)),
  };
  const check = (current = live) =>
    evidence(root, "m3-example", m, info, current, tools);
  assert.equal(await check(), hash("w"));
  await assert.rejects(check({ ...live, startup: "b" }));
  fs.writeFileSync(path.join(dir, "audit.json"), "b");
  await assert.rejects(check());
  assert.throws(() => localPath(root, "..", "escape"));
  assert.throws(() => tree(root, catalog));
  const out = {
    host: flight.lab98,
    release,
    profile: 1,
    codes: m.codes,
    paused: true,
    workers: { active: 0, waiting: 0 },
    levels: [12],
  };
  assert.equal(
    parseCheck("Verified\n" + JSON.stringify(out), out.host, catalog).idle,
    true,
  );
  assert.throws(() =>
    parseCheck("Verified\n" + JSON.stringify(out), flight.lab182, catalog),
  );
});
test("H1 checkout probe restores the worker directory even on failure", (t) => {
  const root = fixture(t),
    prior = process.cwd();
  assert.equal(
    checkoutInstallation(root, {
      installation: (offline) => {
        assert.equal(offline, false);
        return process.cwd();
      },
    }),
    root,
  );
  assert.throws(
    () =>
      checkoutInstallation(root, {
        installation() {
          throw Error("missing registry");
        },
      }),
    /missing registry/,
  );
  assert.equal(process.cwd(), prior);
});
test("H1 audit cursor resumes after restart and excludes leases, expired rows and agents", (t) => {
  const f = setup(t);
  for (const id of Object.keys(flight)) f.poll(id);
  const { id } = f.run(),
    req = { id, after: 0 };
  const first = f.call("observer", "events", req);
  assert.equal(first.events[0].action, "submitted");
  const job = f.poll("lab98");
  f.restart();
  const page = f.call("operator", "events", { id, after: first.after });
  assert.deepEqual(
    page.events.map((e) => e.action),
    ["claimed"],
  );
  assert.ok(!JSON.stringify(page).includes(job.lease));
  assert.throws(() => f.call("lab98", "events", req));
  assert.throws(() => f.call("observer", "events", { id, after: -1 }));
  f.tick(91 * 86400000);
  assert.deepEqual(f.call("operator", "events", req).events, []);
});
test("H3 requires explicit idle evidence and never treats paused v1 as a fresh flight store", () => {
  const p = {
    enabled: true,
    job: null,
    assignment_pending: false,
    workers: { active: 0, waiting: 0 },
    queue: { paused: false, counting: false, run: null, scanning: null },
  };
  assert.ok(runtimeIdle(p));
  for (const field of Object.keys(p.queue))
    assert.equal(
      runtimeIdle({ ...p, queue: { ...p.queue, [field]: undefined } }),
      false,
    );
  p.queue.paused = true;
  assert.equal(runtimeIdle(p), false);
  p.fresh = {};
  assert.equal(runtimeIdle(p), false);
  p.fresh = { first: 3, last: 4, release, coverage: hash("coverage") };
  p.queue.targets = [{ id: "flight", first: 4, last: 4, region: null }];
  assert.ok(runtimeIdle(p));
  for (const key of ["counting", "run", "scanning"])
    assert.equal(
      runtimeIdle({ ...p, queue: { ...p.queue, [key]: true } }),
      false,
    );
});
test("H2 agent persists the receipt before delivery and rejects unsigned maintenance locally", async (t) => {
  const base = fixture(t),
    sub = (name) => {
      const dir = path.join(base, name);
      fs.mkdirSync(dir);
      return dir;
    };
  const home = sub("agent"),
    control = sub("control"),
    issuer = sub("issuer"),
    req = path.join(base, "request"),
    reply = path.join(base, "grant");
  const { authority } = initialize(control, issuer, "127.0.0.1", 9443, catalog);
  const { fingerprint } = request(home, "lab98", flight.lab98, req);
  approve(control, issuer, req, fingerprint, reply);
  accept(home, reply, authority);
  const members = {
    lab98: pin(read(reply).grant.cert),
    lab182: hash("witness"),
  };
  const ticket = {
    host: "lab98",
    lease: randomUUID(),
    stage: 0,
    job: null,
    signature: null,
    plan: {
      id: randomUUID(),
      members,
      operation: "mesh.report",
      previous: null,
      level: 3,
      context: {},
      version,
      release,
      expires: Date.now() + 60000,
    },
  };
  let calls = 0,
    delivered = 0,
    claims = 0;
  const execute = async () => {
    calls++;
    return {
      installation: hash("i"),
      member: hash("m"),
      image: "sha256:" + hash("x"),
      audit: hash("a"),
      survey: hash("s"),
      sources: hash("f"),
      windows: hash("w"),
      inventory: 5,
      missingSources: 0,
      qualified: true,
      holds: 0,
      outbox: 0,
      paused: true,
      codes: ["010"],
    };
  };
  const send = async (action, payload) => {
    if (action === "poll") return claims++ ? {} : { workflow: ticket };
    assert.equal(action, "record");
    assert.equal(payload.result.windows, hash("w"));
    if (!delivered++) throw Error("lost");
    return { accepted: true };
  };
  await assert.rejects(agent(home, send, execute)(), /lost/);
  await agent(home, send, execute)();
  assert.equal(delivered, 2);
  await runStep(home, ticket, execute);
  await assert.rejects(
    runStep(home, { ...ticket, lease: randomUUID() }, execute),
  );
  await assert.rejects(
    runStep(
      home,
      { ...ticket, plan: { ...ticket.plan, operation: "mesh.freeze" } },
      execute,
    ),
  );
  assert.equal(calls, 1);
  // Simulate an approved submission with a lost response. A later lease
  // cannot cause a second batch, even across a freshly opened agent.
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  write(path.join(home, "maintenance.json"), {
    release,
    until: Date.now() + 120000,
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
  });
  const plan = {
    ...ticket.plan,
    id: randomUUID(),
    operation: "mesh.begin",
    previous: hash("assigned"),
    context: { coverage: hash("level"), total: 20, ready: 0 },
  };
  const approved = {
    ...ticket,
    plan,
    signature: sign(
      null,
      Buffer.from(JSON.stringify(plan)),
      privateKey,
    ).toString("base64"),
  };
  const submission = { ...approved, stage: 1, lease: randomUUID() };
  let effects = 0;
  const batch = async () => {
    effects++;
    throw Error("lost job response");
  };
  await assert.rejects(runStep(home, submission, batch));
  await runStep(home, approved, async () => ({
    level: 3,
    assigned: true,
    ready: 0,
    total: 20,
    coverage: plan.context.coverage,
  }));
  assert.equal((await runStep(home, submission, batch)).result, null);
  assert.equal((await runStep(home, submission, batch)).result, null);
  await assert.rejects(
    runStep(home, { ...submission, lease: randomUUID() }, batch),
  );
  assert.equal(effects, 1);
});
test("real mutual TLS, local enrollment, role checks, rotation, expiry, revocation and outbox replay", async (t) => {
  const root = fixture(t);
  const sub = (n) => {
    const d = path.join(root, n);
    fs.mkdirSync(d);
    return d;
  };
  const control = sub("control"),
    issuer = sub("offline"),
    node = sub("agent");
  const req = path.join(root, "request.json"),
    reply = path.join(root, "reply.json");
  const ip = "127.0.0.2",
    id = "fixture",
    host = "127.0.0.1";
  const port = await new Promise((resolve, reject) => {
    const tmp = https.createServer();
    tmp.on("error", reject);
    tmp.listen(0, host, () => {
      const p = tmp.address().port;
      tmp.close(() => resolve(p));
    });
  });
  const { authority } = initialize(control, issuer, host, port, catalog);
  const { fingerprint } = request(node, id, ip, req);
  assert.throws(() => approve(control, issuer, req, "wrong", reply));
  assert.throws(() =>
    approve(control, issuer, req, fingerprint, reply, Date.now() + 2000000),
  );
  approve(control, issuer, req, fingerprint, reply);
  assert.throws(
    () => approve(control, issuer, req, fingerprint, reply),
    /already-used/,
  );
  assert.throws(() => accept(node, reply, "wrong"));
  accept(node, reply, authority);
  assert.throws(() => accept(node, reply, authority));
  assert.throws(() =>
    principal(
      jsonFile(control, "registry"),
      { ip: host },
      host,
      pin(read(reply).grant.cert),
    ),
  );
  const server = coordinator(control);
  server.listen(port, host);
  await once(server, "listening");
  t.cleanup = () => new Promise((resolve) => server.close(resolve));
  await assert.rejects(
    new Promise((resolve, reject) => {
      const r = https.request(
        { host, port, ca: policy(node).ca, method: "POST", path: "/v1/hosts" },
        resolve,
      );
      r.on("error", reject);
      r.end("{}");
    }),
  );
  const send = client(node, "agent"),
    op = client(control);
  assert.deepEqual(await send("probe", { version, release }), {
    id,
    authenticated: true,
  });
  assert.equal(
    (await op("hosts")).hosts.find((h) => h.id === id).online,
    false,
  );
  await send("poll", heartbeat);
  assert.equal((await cli(control, ["hosts", "--observer"])).hosts.length, 3);
  const spec = {
    operation: "host.inspect",
    group: "lab",
    id: randomUUID(),
    release,
  };
  await assert.rejects(client(control, "observer")("run", spec));
  await op("run", spec);
  let calls = 0;
  const crash = agent(
    node,
    async (action, data) => {
      const result = await send(action, data);
      if (action === "finish") throw Error("lost reply");
      return result;
    },
    async () => {
      calls++;
      return pass();
    },
  );
  await assert.rejects(crash(), /lost reply/);
  await agent(node, send, async () => {
    calls++;
    return pass();
  })();
  assert.equal(calls, 1);
  const page = await cli(control, [
    "events",
    spec.id,
    "--after",
    "0",
    "--observer",
  ]);
  assert.deepEqual(
    page.events.map((e) => e.action),
    ["submitted", "claimed", "succeeded"],
  );
  assert.deepEqual(
    (await cli(control, ["events", spec.id, "--after", String(page.after)]))
      .events,
    [],
  );
  const details = (await op("hosts")).hosts.find((h) => h.id === id);
  assert.equal(details.lastCheck.runningRelease, release);
  assert.equal(details.availability, "inspection-required");
  await send("poll", { ...heartbeat, engine: "unavailable" });
  assert.equal(
    (await op("hosts")).hosts.find((h) => h.id === id).availability,
    "waiting-for-engine",
  );
  assert.equal(
    (await op("status", { id: spec.id })).hosts.find((x) => x.id === id).state,
    "succeeded",
  );
  const newer = request(node, id, ip, req);
  approve(control, issuer, req, newer.fingerprint, reply);
  await assert.rejects(send("poll", heartbeat));
  accept(node, reply, authority);
  const fresh = client(node, "agent");
  await fresh("poll", heartbeat);
  revoke(control, id);
  await assert.rejects(fresh("poll", heartbeat));
  const p = read(path.join(node, "policy.json"));
  p.endpoint.port++;
  write(path.join(node, "policy.json"), p);
  assert.throws(() => policy(node));
  assert.throws(() => identity("lab98", flight.lab182));
  assert.throws(() => address("8.8.8.8"));
});

test("catalog checks every script in the local read-only M3 import graph", (t) => {
  const base = fixture(t);
  fs.mkdirSync(path.join(base, "scripts"));
  for (const file of scripts)
    fs.writeFileSync(path.join(base, "scripts", file), file);
  tree(base, catalog);
  fs.appendFileSync(path.join(base, "scripts", "prepare_mesh.mjs"), "changed");
  assert.throws(() => tree(base, catalog), /unapproved-script/);
});
test(
  "Windows installer dry run and private loopback bootstrap in a temporary user profile",
  { skip: process.platform !== "win32" },
  (t) => {
    const base = fixture(t);
    const bundle = path.join(base, "bundle");
    fs.mkdirSync(bundle);
    for (const file of fs
      .readdirSync("deploy/lab-host")
      .filter((f) => /\.(mjs|ps1|md)$/.test(f)))
      fs.copyFileSync(
        path.join("deploy/lab-host", file),
        path.join(bundle, file),
      );
    if (!fs.existsSync(path.join(bundle, "README.md")))
      fs.writeFileSync(path.join(bundle, "README.md"), "test");
    write(path.join(bundle, "catalog.json"), catalog);
    const home = path.join(base, "FractoLabH1");
    const run = (...args) =>
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          path.join(bundle, "install.ps1"),
          ...args,
        ],
        {
          env: { ...process.env, LOCALAPPDATA: base },
          encoding: "utf8",
          timeout: 30000,
          windowsHide: true,
        },
      );
    assert.match(run("DryRun"), /1\.2\.0/);
    assert.equal(fs.existsSync(home), false);
    const issued = JSON.parse(
      run(
        "Initialize",
        "-Address",
        "127.0.0.1",
        "-Issuer",
        path.join(base, "issuer"),
      ),
    );
    assert.equal(issued.release, release);
    assert.equal(policy(home).endpoint.ip, "127.0.0.1");
    assert.equal(fs.existsSync(path.join(home, "ca.key")), false);
    assert.equal(fs.existsSync(path.join(home, "labctl.ps1")), true);
    const exchange = path.join(base, "exchange");
    fs.mkdirSync(exchange);
    const cliHome = path.join(base, "client");
    fs.mkdirSync(cliHome);
    const checkout = path.join(base, "mock checkout");
    // The loopback fixture has no Docker deployment. Exercise the real
    // version resolver separately with simulated local Docker responses.
    fs.writeFileSync(
      path.join(bundle, "sync-node.ps1"),
      'param($Checkout)\nif (!$Checkout) { throw "Missing checkout" }\n',
    );
    fs.mkdirSync(path.join(checkout, ".git"), { recursive: true });
    const requestPath = path.join(exchange, "request.json");
    const grantPath = path.join(exchange, "grant.json");
    // Task Scheduler is shared across temporary profiles for the same SID.
    // Model both outcomes without querying or modifying the user's tasks.
    const acceptFixture = path.join(bundle, "accept-fixture.ps1");
    fs.writeFileSync(
      acceptFixture,
      `param($InputFile, $Fingerprint, [switch]$Conflict)
$ErrorActionPreference = 'Stop'
function Get-ScheduledTask {
    if ($Conflict) { [pscustomobject]@{ Actions = @{ Execute = 'other.exe'; Arguments = '' } } }
}
& "$PSScriptRoot\\install.ps1" Accept -InputFile $InputFile -Fingerprint $Fingerprint
`,
    );
    const asClient = (...args) =>
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          ...(args[0] === "Accept"
            ? [acceptFixture, ...args.slice(1)]
            : [path.join(bundle, "install.ps1"), ...args]),
        ],
        {
          env: { ...process.env, LOCALAPPDATA: cliHome },
          encoding: "utf8",
          timeout: 30000,
          windowsHide: true,
        },
      );
    const invitation = JSON.parse(
      asClient(
        "Request",
        "-Id",
        "spare",
        "-Address",
        "127.0.0.1",
        "-Context",
        "test",
        "-Checkout",
        checkout,
        "-OutputFile",
        requestPath,
      ),
    );
    // The coordinator fixture must use a different loopback identity.
    const otherController = path.join(base, "other"),
      otherIssuer = path.join(base, "other-issuer");
    fs.mkdirSync(otherController);
    fs.mkdirSync(otherIssuer);
    const other = initialize(
      otherController,
      otherIssuer,
      "127.0.0.2",
      9443,
      catalog,
    );
    approve(
      otherController,
      otherIssuer,
      requestPath,
      invitation.fingerprint,
      grantPath,
    );
    const acceptArgs = [
      "Accept",
      "-InputFile",
      grantPath,
      "-Fingerprint",
      other.authority,
    ];
    assert.throws(
      () => asClient(...acceptArgs, "-Conflict"),
      /Task name already used by a different installation/,
    );
    const accepted = JSON.parse(asClient(...acceptArgs));
    assert.equal(accepted.id, "spare");
    assert.equal(
      jsonFile(path.join(cliHome, "FractoLabH1"), "machine").root,
      checkout,
    );
    assert.deepEqual(fs.readdirSync(checkout), [".git"]);
  },
);
