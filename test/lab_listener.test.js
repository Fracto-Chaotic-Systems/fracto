import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import {
  version,
  operations,
  workflows,
  repos,
  marker,
  scripts,
  flight,
  hash,
  read,
  write,
} from "../deploy/lab-host/common.mjs";
import {
  initialize,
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
  stage,
  current,
  compatible,
  contract,
  bundleVersion,
} from "../deploy/lab-host/listener.mjs";
import {
  describe,
  localRecord,
  report,
} from "../deploy/lab-host/listener-fleet.mjs";
import { watchdog } from "../deploy/lab-host/listener-watch.mjs";
import { Journal } from "../deploy/lab-host/jobs.mjs";
import { prepareBundle } from "../scripts/listener_release.js";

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
test("signed tool publication reuses application-only pushes and retries immutable artifacts", (t) => {
  const root = temp(t),
    dir = child(root, "publisher"),
    home = child(root, "control");
  fs.writeFileSync(path.join(dir, "listener.key"), pub.key);
  const first = prepareBundle(dir, archive, commits);
  assert.equal(first.publish(home), "available");
  assert.equal(first.meta.version, "1.5.1");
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
    version: "1.5.0",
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
async function lab(t) {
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
      .replace('predecessors = ["1.5.0"]', 'predecessors = ["1.4.0"]')
      .replace('bundleVersion = "1.5.1"', 'bundleVersion = "1.5.0"'),
  };
  const prior = buildArtifact(oldArchive, commits, pub.key);
  prior.packet = seal(
    {
      ...unseal(prior.packet, pub.pub),
      version: "1.5.0",
      predecessors: ["1.4.0"],
      windowsNode: undefined,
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
    if (answer.listener)
      client.localAction(homes[id], id, session, catalog, answer.listener);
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
  async function step(live = async () => {}) {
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
  };
}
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
