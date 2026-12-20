import { initialize } from "../deploy/lab-host/enroll.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import {
  operations,
  workflows,
  scripts,
  hash,
  write,
  flight,
  version,
  marker,
  repos,
} from "../deploy/lab-host/common.mjs";
import {
  releaseEvent,
  manifestId,
  seal,
  unseal,
} from "../deploy/lab-host/runtime.mjs";
import {
  installFrozen,
  frozenScope,
  signFrozen,
  ReleaseJournal,
  signRelease,
  verifyRelease,
  schedule,
  eventFor,
  activeApplication,
  checkPrepared,
  hashOf,
  sameDeploymentRuntime,
} from "../deploy/lab-host/release.mjs";
import {
  files,
  stage,
  buildArtifact,
  bundleVersion,
  contract,
} from "../deploy/lab-host/listener.mjs";
import {
  routineDeployment,
  confirmOperation,
} from "../deploy/lab-host/network.mjs";
import { deploy_after_push } from "../scripts/push_repositories.js";
import {
  frozenState,
  frozenStorage,
  verifyCheckout,
  verifyImage,
  cutover,
} from "../deploy/lab-host/cutover.mjs";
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
  nodeKey = keys();
const commits = Object.fromEntries(repos.map((n) => [n, hash(n).slice(0, 40)])),
  release = marker(commits);
const old = { ...commits, fracto: "b".repeat(40) },
  node = "22.24.0",
  image = (s) => "sha256:" + hash(s);
const spec = {
  node,
  agent: version,
  helper: "1.0.0",
  build: "node:" + node + "-bookworm@" + image("build"),
  runtime: "node:" + node + "-bookworm-slim@" + image("runtime"),
  msi: { arch: "x64", publisher: "OpenJS Foundation", sha256: hash("msi") },
};
const event = releaseEvent(commits, spec, pub.key, node);
function fixture(
  t,
  { unchanged = false, mode = "coupled", migration = true } = {},
) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "h4-"));
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const trust = {
    publisher: pub.pub,
    approver: app.pub,
    nodeApprover: nodeKey.pub,
    mode,
    h3: true,
    h3a: true,
    freeze: false,
    until: Date.now() + 18000000,
  };
  const catalog = { release: marker(old), commits: old };
  write(path.join(home, "deployment.json"), trust);
  const proof = {
    verified: true,
    release,
    previous: marker(unchanged ? commits : old),
    until: trust.until,
    hosts: Object.keys(flight),
    backup: hash("tested-backup"),
  };
  write(path.join(home, "recovery.json"), proof);
  write(path.join(home, "watchdog.json"), { at: Date.now() });
  write(path.join(home, "listener-window.json"), {
    h3: true,
    release: catalog.release,
    freeze: false,
    until: trust.until,
  });
  fs.mkdirSync(path.join(home, "releases"));
  write(path.join(home, "releases", release + ".json"), event);
  const registry = { agents: {} },
    rows = {};
  for (const id of Object.keys(flight)) {
    registry.agents[id] = { cert: hash(id), enabled: true };
    const session = randomUUID(),
      windows = id === "lab98" ? "22.19.0" : "24.18.0";
    rows[id] = {
      session,
      online: true,
      busy: false,
      agentNode: windows,
      listener: {
        readiness: "approval-required",
        info: {
          contract,
          version: bundleVersion,
          session,
          digest: hash("bundle"),
        },
      },
      lastCheck: {
        at: Date.now(),
        runtime: {
          session,
          windowsNode: windows,
          running: image(unchanged ? id : "prior" + id),
          imageNode: unchanged ? node : "22.22.0",
        },
        deployment: { mode: "compose", commits: unchanged ? commits : old },
      },
    };
  }
  const coordinator = { digest: hash("bundle"), version: bundleVersion };
  let journal = new ReleaseJournal(db, home, catalog, () => coordinator);
  const host = (id) => rows[id];
  const draft = (preparation = null, upgradeNode = false) =>
    journal.plan(registry, host, { release, preparation, upgradeNode });
  const sign = (d) => signRelease(d, trust, app.key, nodeKey.key);
  const start = (d) => journal.start(registry, host, sign(d));
  const prepared = (id) => ({
    image: image(id),
    node,
    recovery: hashOf(proof),
    config: hash("config"),
    db: {
      id: hash(mode === "coupled" ? "shared" : id),
      schema: hash("schema"),
      review: hash("review"),
      pending: unchanged || !migration ? [] : ["010_test.sql"],
    },
  });
  const history = [];
  function step(fail = false) {
    const r = journal.get(),
      s = r.steps[r.index],
      id = s.host;
    const a = journal.poll(id, registry, host).deployment;
    assert.ok(a, "Missing " + s.phase + " " + r.issue);
    assert.deepEqual(journal.poll(id, registry, host).deployment, a);
    history.push(s.phase + "-" + id);
    if (s.phase === "handoff") rows[id].session = randomUUID();
    let result = { ok: true };
    if (s.phase === "prepare") result = prepared(id);
    if (["start", "verify"].includes(s.phase))
      result = { image: image(id), node, release, windows: rows[id].agentNode };
    if (["stage", "handoff", "ack"].includes(s.phase)) {
      result = {
        session: rows[id].session,
        state: { stage: "staged", handoff: "waiting", ack: "complete" }[
          s.phase
        ],
        beforeHash: hash("prior-msi"),
      };
      if (s.phase === "handoff") rows[id].agentNode = node;
    }
    const b = {
      session: rows[id].session,
      id: r.plan.id,
      lease: a.lease,
      result: fail ? null : result,
    };
    assert.ok(journal.record(id, registry, host, b).accepted);
    if (!fail && journal.get().state !== "blocked")
      assert.ok(journal.record(id, registry, host, b).accepted);
  }
  const finish = () => {
    for (let i = 0; i < 32 && journal.get().state === "running"; i++) step();
    return journal.get().state;
  };
  const prepare = () => {
    const r = start(draft());
    assert.equal(finish(), "prepared");
    return r.id;
  };
  return {
    home,
    proof,
    registry,
    trust,
    host,
    rows,
    journal,
    coordinator,
    history,
    draft,
    sign,
    start,
    step,
    finish,
    prepare,
    prepared,
  };
}
test("H4 signed two approvals, checked predecessor, group barriers, one migration and full verification", (t) => {
  const f = fixture(t),
    prep = f.prepare();
  assert.deepEqual(f.history, [
    "preflight-lab98",
    "preflight-lab182",
    "prepare-lab98",
    "prepare-lab182",
  ]);
  assert.throws(() => f.draft(randomUUID()));
  const d = f.draft(prep);
  const tampered = structuredClone(f.sign(d));
  tampered.approval = seal(
    { ...d.plan, hosts: d.plan.hosts.slice(1) },
    app.key,
  );
  assert.throws(() => verifyRelease(tampered, f.trust));
  const r = f.start(d);
  assert.equal(f.finish(), "succeeded");
  assert.equal(f.start(d).id, r.id);
  assert.deepEqual(f.history.slice(4), [
    "validate-lab98",
    "validate-lab182",
    "stop-lab98",
    "stop-lab182",
    "migrate-lab98",
    "start-lab98",
    "start-lab182",
    "verify-lab98",
    "verify-lab182",
  ]);
  assert.equal(activeApplication(f.home, {}).release, release);
  assert.equal(f.journal.locked(), false);
});
test("H4 maintenance gates reject unknown qualification, stale session, offline, active hold and mixed versions", (t) => {
  const f = fixture(t);
  const draft = f.draft();
  for (const change of [
    { freeze: true },
    { h3: false },
    { h3a: false },
    { until: 1 },
  ]) {
    write(path.join(f.home, "deployment.json"), { ...f.trust, ...change });
    assert.throws(() => f.start(draft));
  }
  write(path.join(f.home, "deployment.json"), f.trust);
  f.rows.lab182.online = false;
  assert.throws(() => f.start(draft));
  f.rows.lab182.online = true;
  f.rows.lab182.listener.info.digest = hash("different signed build");
  assert.throws(() => f.draft(), /mixed-listener-bundles/);
  f.rows.lab182.listener.info.digest = hash("bundle");
  f.coordinator.digest = hash("different coordinator");
  assert.throws(() => f.draft(), /coordinator-bundle-mismatch/);
  f.coordinator.digest = hash("bundle");
  f.rows.lab182.lastCheck.deployment.commits = commits;
  assert.throws(() => f.draft(), /mixed-running/);
  f.rows.lab182.lastCheck.deployment.commits = old;
  f.rows.lab182.session = randomUUID();
  assert.throws(() => f.start(draft));
  fs.writeFileSync(path.join(f.home, "HOLD"), "");
  assert.throws(() => f.draft());
});
test("H4 refuses dirty or stale Git, partial pushes, wrong tag, mixed image and Node evidence", (t) => {
  const f = fixture(t);
  const target = eventFor(event, f.trust);
  const r = {
    git: "ok",
    deployment: "ok",
    clean: "ok",
    marker: "ok",
    local: old,
    remote: commits,
  };
  verifyCheckout(r, old, target);
  for (const patch of [
    { clean: "mismatch" },
    { remote: old },
    { marker: "mismatch" },
    { local: commits },
    { deployment: "unknown" },
    { remote: { ...commits, "fracto-ui": null } },
  ])
    assert.throws(() => verifyCheckout({ ...r, ...patch }, old, target));
  const manifest = manifestId(event),
    record = { commits, manifest, image: image("local") };
  verifyImage(record, record.image, ["NODE_VERSION=" + node], target, manifest);
  assert.throws(() =>
    verifyImage(
      record,
      image("stale"),
      ["NODE_VERSION=" + node],
      target,
      manifest,
    ),
  );
  assert.throws(() =>
    verifyImage(
      record,
      record.image,
      ["NODE_VERSION=22.23.0"],
      target,
      manifest,
    ),
  );
  assert.throws(() =>
    checkPrepared({ ...f.prepared("a"), image: "fracto:local" }, target),
  );
});
test("H4 unchanged revision reuses compatible Windows versions and skips empty migrations", (t) => {
  const f = fixture(t, { unchanged: true });
  f.start(f.draft(f.prepare()));
  assert.equal(f.finish(), "succeeded");
  assert.ok(!f.history.some((s) => /migrate|handoff/.test(s)));
});
test("H4 separately authorized H3 stage before stop and authenticated reconnect before second start", (t) => {
  const f = fixture(t),
    d = f.draft(f.prepare(), true);
  const ticket = f.sign(d);
  assert.throws(() =>
    verifyRelease({ ...ticket, nodeApproval: null }, f.trust),
  );
  const step = verifyRelease(ticket, f.trust);
  const runtime = { event, approval: ticket.nodeApproval };
  const t2 = {
    ...f.trust,
    approver: nodeKey.pub,
    release,
    allowDeployment: true,
  };
  assert.equal(
    sameDeploymentRuntime(runtime, t2, step).plan.operation,
    "runtime.deploy",
  );
  assert.throws(() =>
    sameDeploymentRuntime(runtime, { ...t2, allowDeployment: false }, step),
  );
  assert.deepEqual(
    unseal(ticket.nodeApproval, nodeKey.pub).hosts.map((h) => h.host),
    ["lab98"],
  );
  f.start(d);
  assert.equal(f.finish(), "succeeded");
  assert.ok(f.history.indexOf("stage-lab98") < f.history.indexOf("stop-lab98"));
  assert.ok(f.history.indexOf("ack-lab98") < f.history.indexOf("start-lab182"));
});
for (const phase of ["prepare", "migrate", "start", "verify"])
  test("H4 stops on failed " + phase + " and keeps recovery lock", (t) => {
    const f = fixture(t);
    if (phase === "prepare") f.start(f.draft());
    else f.start(f.draft(f.prepare()));
    while (f.journal.get().steps[f.journal.get().index].phase !== phase)
      f.step();
    f.step(true);
    assert.equal(f.journal.get().state, "blocked");
    assert.equal(f.journal.locked(), true);
    assert.deepEqual(f.journal.poll("lab182", f.registry, f.host), {});
    assert.throws(() => f.draft());
  });
test("H4 independent canary starts before next stop, rejects accidental shared DB and late hold", (t) => {
  const f = fixture(t, { mode: "independent" }),
    d = f.draft(f.prepare());
  const order = schedule(d.plan, eventFor(event, f.trust));
  assert.ok(
    order.findIndex((s) => s.phase === "start") <
      order.findIndex((s) => s.host === "lab182" && s.phase === "stop"),
  );
  const bad = structuredClone(d);
  bad.plan.hosts[1].prepared.db = bad.plan.hosts[0].prepared.db;
  assert.throws(() => f.sign(bad), /shared-database-conflict/);
  f.start(d);
  fs.writeFileSync(path.join(f.home, "HOLD"), "");
  assert.deepEqual(f.journal.poll("lab98", f.registry, f.host), {});
  assert.equal(f.journal.get().state, "blocked");
});
test("H4 finite worker rehearses seven exact fast forwards, build, shared migration and post-start checks", (t) =>
  rehearseWorker(t, false));
test("Frozen worker preserves v1 through preparation, stop, start and verification", (t) =>
  rehearseWorker(t, true));
async function rehearseWorker(t, frozen) {
  const f = frozen ? frozenFixture(t) : fixture(t);
  const home = f.home,
    root = path.join(home, "checkout"),
    id = "lab98";
  for (const d of [
    ".git",
    "config",
    "scripts",
    ...repos.slice(1).map((n) => "servers/" + n),
  ])
    fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const name of [
    "cold_boot_preflight.js",
    "production_release.js",
    "windows_host_startup.js",
    "clear_stale_wsl_relays.ps1",
  ])
    fs.writeFileSync(path.join(root, "scripts", name), "");
  const record = path.join(root, ".git", "fracto-build.json");
  const draft = f.draft(),
    plan = draft.plan,
    h = plan.hosts[0];
  h.windows = process.versions.node;
  const material = {
    host: h,
    plan,
    event: eventFor(event, f.trust),
    ticket: { event },
    trust: f.trust,
  };
  write(path.join(home, "machine.json"), {
    root,
    context: "local",
    backup: home,
  });
  const storage = bindings(root);
  if (frozen) {
    write(path.join(home, "identity.json"), { id, ip: flight[id] });
    write(path.join(home, "freeze-backup.json"), { root: home });
  }
  write(record, { commits: old, image: h.before });
  const db = f.prepared(id).db,
    trace = [],
    local = { ...old };
  let phase,
    built = false,
    running = true,
    migrated = false,
    container = h.before;
  const options = {
    programFiles: home,
    systemRoot: home,
    authorize: () => ({ ...material, phase }),
    inspectSources: (r) =>
      Object.assign(r, {
        git: "ok",
        marker: "ok",
        deployment: "ok",
        clean: "ok",
        local,
        remote: commits,
      }),
    probe: async (_, route) =>
      probes(container === h.before ? old : commits)[route],
    health: async (_, expected) => {
      assert.equal(frozen, false);
      assert.ok(running);
      assert.deepEqual(
        expected.commits,
        container === h.before ? old : commits,
      );
    },
    run(cwd, command, args, env) {
      const line = args.join(" ");
      trace.push(line);
      if (command === "git") {
        const n = cwd === root ? "fracto" : path.basename(cwd);
        if (line === "rev-parse origin/main") return commits[n];
        if (line === "rev-parse HEAD") return local[n];
        if (line.startsWith("merge ")) {
          assert.equal(line, "merge --ff-only " + commits[n]);
          local[n] = commits[n];
        }
        return "";
      }
      if (line === "-p process.versions.node") return process.versions.node;
      if (command === process.execPath) {
        if (args[1] === "build") {
          assert.ok(running);
          assert.deepEqual(local, commits);
          assert.ok(
            fs.existsSync(
              path.join(env.FRACTO_RUNTIME_RELEASES, release + ".json"),
            ),
          );
          write(record, {
            commits,
            image: image(id),
            manifest: plan.manifest,
          });
          built = true;
        }
        return "";
      }
      if (line.includes("clear_stale_wsl_relays.ps1")) return "";
      assert.equal(command, "docker");
      if (line === "context show") return "local";
      if (line.startsWith("context inspect"))
        return "npipe:////./pipe/docker_engine";
      if (line.startsWith("info ")) return "linux";
      if (line.endsWith("fracto-dev") || line.startsWith("tag ")) return "";
      if (line.includes("config --format"))
        return frozen ? JSON.stringify(storage.config) : "config";
      if (line.startsWith("exec ")) {
        assert.ok(running && frozen && line.includes("mesh_outbox"));
        return JSON.stringify(["boot", "epoch"]);
      }
      if (line === "container inspect " + hash("container"))
        return JSON.stringify([storage.container]);
      if (line.includes("ps -a")) return hash("container");
      if (line.startsWith("container inspect"))
        return container + " " + running;
      if (line.includes(".Config.Env"))
        return JSON.stringify([
          "NODE_VERSION=" + (args.at(-1) === h.before ? h.node : node),
        ]);
      if (line.startsWith("image inspect"))
        return built && args.at(-1) === "fracto:local" ? image(id) : h.before;
      if (line.endsWith("stop fracto")) {
        running = false;
        return "";
      }
      if (line.includes("--reviewed ")) {
        assert.equal(running, false);
        assert.equal(args.at(-1), db.review);
        migrated = true;
        return "";
      }
      if (line.endsWith("--review"))
        return JSON.stringify({
          ...db,
          pending: migrated ? [] : db.pending,
        });
      if (line.includes("up -d --no-build fracto")) {
        assert.equal(migrated, !frozen);
        container = image(id);
        running = true;
        return "";
      }
      assert.fail(line);
    },
  };
  for (const action of [
    "preflight",
    "prepare",
    "validate",
    "stop",
    ...(frozen ? [] : ["migrate"]),
    "start",
    "verify",
  ]) {
    phase = action;
    const result = await cutover(home, {}, h.session, options);
    write(
      path.join(home, "deployments", material.plan.id + "-" + action + ".json"),
      { release, result },
    );
    if (action === "prepare") {
      assert.equal(result.image, image(id));
      assert.ok(running);
      h.prepared = result;
      material.plan = {
        ...plan,
        operation: "release.update",
        id: randomUUID(),
        preparation: plan.id,
      };
    }
    if (action === "verify") assert.equal(result.release, release);
  }
  assert.equal(trace.filter((x) => x.startsWith("merge ")).length, 7);
  assert.equal(
    trace.filter((x) => x.includes("--reviewed ")).length,
    frozen ? 0 : 1,
  );
  assert.ok(!trace.some((x) => /index-refresh|logs -f|npm run check/.test(x)));
}
test("H4 requires a current tested recovery record and rejects a changed review after staging", (t) => {
  const f = fixture(t),
    prep = f.prepare();
  const proof = path.join(f.home, "recovery.json");
  const data = JSON.parse(fs.readFileSync(proof));
  for (const patch of [
    { verified: false },
    { until: 1 },
    { backup: hash("changed") },
    { previous: release },
  ]) {
    write(proof, { ...data, ...patch });
    assert.throws(() => f.draft(prep));
  }
});

import { review_migrations } from "../scripts/database_migration_review.js";
test("H4 read-only migration inventory binds database, SQL and applied history", async (t) => {
  const f = fixture(t);
  const baseline = "001_baseline.sql",
    next = "002_review.sql";
  const paths = new Map([baseline, next].map((n) => [n, path.join(f.home, n)]));
  const sql = "SELECT 1;\n";
  const rows = [{ version: baseline, checksum: hash(sql) }];
  let server = "db1";
  const query = async (q) => {
    assert.match(q, /^SELECT /);
    return q.includes("server_uuid")
      ? [[{ server_id: server, db: "fracto" }]]
      : [rows];
  };
  for (const name of paths.values()) fs.writeFileSync(name, sql);
  const review = () => review_migrations({ query }, "fracto", paths);
  const a = await review();
  assert.deepEqual(a.pending, [next]);
  server = "db2";
  assert.notEqual((await review()).id, a.id);
  server = "db1";
  fs.writeFileSync(paths.get(next), "SELECT 2;\n");
  assert.notEqual((await review()).review, a.review);
  fs.writeFileSync(
    paths.get(next),
    "-- FRACTO-BACKUP-REFRESH: test.sql AS example",
  );
  await assert.rejects(review, /manual review/);
  fs.writeFileSync(paths.get(next), sql);
  rows.push({ version: next, checksum: hash(sql) });
  const b = await review();
  assert.equal(b.schema, a.schema);
  assert.notEqual(b.review, a.review);
  assert.deepEqual(b.pending, []);
  fs.writeFileSync(paths.get(next), "changed");
  await assert.rejects(review, /Applied SQL changed/);
});
test("H4 abandoned or expired preparation permits only a freshly inspected, signed recovery", (t) => {
  for (const abandoned of [true, false]) {
    const f = fixture(t);
    const id = f.prepare();
    const before = f.journal.get();
    if (abandoned) f.journal.abandon(id);
    else {
      before.plan.expires = 1;
      f.journal.save(before);
    }
    const blocked = f.journal.get();
    assert.equal(blocked.state, "blocked");
    assert.deepEqual(blocked.steps, before.steps);
    assert.throws(() => f.draft(id));
    assert.throws(() => f.draft());
    for (const x of Object.values(f.rows))
      x.lastCheck.at = blocked.blockedAt + 1;
    const d = f.draft();
    assert.equal(d.plan.reconciles, id);
    const next = f.start(d);
    assert.equal(f.journal.status(id).state, "blocked");
    assert.equal(f.journal.get().plan.id, next.id);
    assert.throws(() => f.journal.abandon(next.id));
  }
});

test("H5 scheduled H4 cutover waits for its signed lab window and preserves the full validation barrier", (t) => {
  const f = fixture(t),
    prep = f.prepare(),
    now = Date.now();
  const make = () =>
    f.journal.plan(f.registry, f.host, {
      release,
      preparation: prep,
      upgradeNode: false,
      scheduled: true,
    });
  assert.throws(make);
  const window = {
    group: "lab",
    hosts: Object.keys(flight),
    schedule: true,
    reboot: false,
    start: now + 30000,
    end: now + 120000,
  };
  Object.assign(f.trust, { automation: window, h4: true });
  const save = () => write(path.join(f.home, "deployment.json"), f.trust);
  save();
  const draft = make(),
    r = f.start(draft);
  assert.equal(r.state, "scheduled");
  assert.equal(r.done, false);
  assert.deepEqual(f.journal.poll("lab98", f.registry, f.host), {});
  assert.equal(f.journal.get().steps[0].lease, undefined);
  t.mock.method(Date, "now", () => now + 31000);
  assert.equal(
    f.journal.poll("lab98", f.registry, f.host).deployment.phase,
    "validate",
  );
  assert.equal(f.finish(), "succeeded");
  assert.equal(
    f.history.some((s) => s.includes("reboot")),
    false,
  );
});
test("H4 rechecks recovery before every dispatch and hides leases from observers", (t) => {
  const f = fixture(t);
  const { id } = f.start(f.draft());
  const { deployment } = f.journal.poll("lab98", f.registry, f.host);
  assert.ok(deployment.lease);
  assert.ok(!JSON.stringify(f.journal.status(id)).includes(deployment.lease));
  write(path.join(f.home, "recovery.json"), { verified: false });
  assert.deepEqual(f.journal.poll("lab98", f.registry, f.host), {});
  assert.equal(f.journal.status(id).state, "blocked");
});
test("H5 rejects changed roster, failed rehearsal, local revocation, hold, cancelled or missed windows", (t) => {
  const now = Date.now();
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  for (const scenario of [
    "expired",
    "revoked",
    "hold",
    "cancel",
    "disabled",
    "roster",
  ]) {
    clock = now;
    const f = fixture(t),
      prep = f.prepare();
    const a = {
      schedule: true,
      group: "lab",
      hosts: Object.keys(flight),
      start: now + 5000,
      end: now + 60000,
    };
    Object.assign(f.trust, { h4: true, automation: a });
    const save = () => write(path.join(f.home, "deployment.json"), f.trust);
    save();
    const draft = f.journal.plan(f.registry, f.host, {
      release,
      preparation: prep,
      upgradeNode: false,
      scheduled: true,
    });
    const { id } = f.start(draft);
    if (scenario === "revoked") f.registry.agents.lab182.enabled = false;
    if (scenario === "disabled") f.trust.h4 = false;
    if (scenario === "hold") fs.writeFileSync(path.join(f.home, "HOLD"), "");
    if (scenario === "cancel") f.journal.abandon(id);
    if (scenario === "roster") a.hosts = ["lab98"];
    save();
    clock = now + (scenario === "expired" ? 61000 : 6000);
    assert.deepEqual(f.journal.poll("lab98", f.registry, f.host), {});
    assert.equal(f.journal.get().state, "blocked");
    assert.ok(f.journal.get().steps.every((s) => !s.lease));
  }
});

import {
  Reboots,
  assertHealth,
  verifyReboot,
  signPermit,
} from "../deploy/lab-host/reboot.mjs";
import { execFileSync } from "node:child_process";
const dispatch = keys(),
  rebootKey = keys();
test("post-push rollout requires opt-in, signed event and the installed inbox", () => {
  const tag = "refs/tags/fracto-checked/" + release;
  const home = path.join(os.tmpdir(), "FractoLabH1");
  const env = {
    LOCALAPPDATA: os.tmpdir(),
    FRACTO_RUNTIME_INBOX: path.join(home, "releases"),
  };
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return { status: 0 };
  };
  deploy_after_push(tag, true, env, run);
  env.FRACTO_AUTO_DEPLOY = "1";
  assert.throws(() => deploy_after_push(tag, false, env, run));
  assert.throws(() =>
    deploy_after_push(
      tag,
      true,
      { ...env, FRACTO_RUNTIME_INBOX: "other" },
      run,
    ),
  );
  assert.equal(calls.length, 0);
  deploy_after_push(tag, true, env, run);
  assert.deepEqual(calls[0][1], [
    path.join(home, "labctl.mjs"),
    home,
    "routine",
    release,
  ]);
  assert.throws(
    () => deploy_after_push(tag, true, env, () => ({ status: 1 })),
    /Published/,
  );
});
function routineLab(t, migration = false) {
  const f = fixture(t, { migration });
  const w = {
    group: "lab",
    hosts: Object.keys(flight),
    automatic: true,
    routine: dispatch.pub,
    start: Date.now() - 1000,
    end: Date.now() + 600000,
  };
  Object.assign(f.trust, { h4: true, automation: w });
  const save = () => write(path.join(f.home, "deployment.json"), f.trust);
  save();
  fs.writeFileSync(path.join(f.home, "routine.key"), dispatch.key);
  const notice = { release, manifest: manifestId(event) };
  write(path.join(f.home, "releases", "latest.json"), notice);
  const hosts = w.hosts.map((id) => ({
    id,
    deployment: { commits: old },
    result: { backup: "ok", marker: "ok", remote: commits },
    issues: [{ kind: "remote" }],
  }));
  const catalog = { release: marker(old), commits: old };
  const send = (action, b) => {
    switch (action) {
      case "hosts":
        return {
          availableRelease: notice,
          applicationRelease: catalog.release,
        };
      case "plan":
        return { ok: true, release: catalog.release };
      case "run":
        return { done: true, id: b.id, hosts };
      case "releaseplan":
        return f.journal.plan(f.registry, f.host, b);
      case "releasestart":
        return f.journal.start(f.registry, f.host, b.ticket);
      case "status": {
        const state = f.finish();
        return { id: b.id, done: true, ok: true, state };
      }
      default:
        assert.fail(action);
    }
  };
  return {
    ...f,
    w,
    hosts,
    save,
    catalog,
    run: () =>
      routineDeployment(f.home, catalog, release, send, async () => {}),
  };
}
test("routine rollout inspects, prepares and verifies the group, retaining a readable receipt after the window", async (t) => {
  const f = routineLab(t);
  assert.equal((await f.run()).state, "succeeded");
  assert.equal(f.journal.get().ticket.routine, true);
  assert.ok(f.history.includes("verify-lab182"));
  assert.ok(!f.history.some((s) => /migrate|handoff|reboot/.test(s)));
  f.w.automatic = false;
  f.save();
  assert.equal(activeApplication(f.home, f.catalog).release, release);
  assert.throws(() => verifyRelease(f.journal.get().ticket, f.trust));
});
test("pending SQL keeps a routine preparation locked for independent cutover review", async (t) => {
  const f = routineLab(t, true);
  await assert.rejects(f.run(), /independent-review-required/);
  const r = f.journal.get();
  assert.equal(r.state, "prepared");
  const draft = f.draft(r.plan.id);
  assert.throws(() =>
    verifyRelease(
      {
        ...f.sign(draft),
        routine: true,
        approval: seal(draft.plan, dispatch.key),
      },
      f.trust,
    ),
  );
  f.start(draft);
  assert.equal(f.finish(), "succeeded");
});
test("routine authority cannot reconcile, upgrade Node, bypass holds or substitute a signer", async (t) => {
  const f = routineLab(t);
  const d = f.draft();
  d.plan.expires = f.w.end;
  const ticket = signRelease(d, f.trust, dispatch.key, undefined, true);
  for (const patch of [
    { reconciles: randomUUID() },
    { upgradeNode: true },
    { expires: f.w.end + 1 },
  ])
    assert.throws(() =>
      verifyRelease(
        { ...ticket, approval: seal({ ...d.plan, ...patch }, dispatch.key) },
        f.trust,
      ),
    );
  for (const patch of [
    { automatic: false },
    { routine: app.pub },
    { end: Date.now() - 1 },
    { hosts: ["lab98"] },
  ]) {
    assert.throws(() =>
      verifyRelease(ticket, { ...f.trust, automation: { ...f.w, ...patch } }),
    );
  }
  assert.throws(() =>
    verifyRelease({ ...ticket, approval: seal(d.plan, app.key) }, f.trust),
  );
  f.hosts[0].result.remote = old;
  await assert.rejects(f.run(), /inspection-failed/);
  f.trust.freeze = true;
  f.save();
  await assert.rejects(f.run(), /deployment-held/);
  assert.equal(f.journal.get(), undefined);
});
test("local reboot confirmation binds the displayed plan and honors the freeze", async (t) => {
  const f = rebootLab(t);
  const catalog = { release: marker(old) };
  fs.writeFileSync(path.join(f.home, "reboot.key"), rebootKey.key);
  const run = (confirm) =>
    confirmOperation(f.home, "host.reboot", f.plan, confirm, catalog);
  await assert.rejects(
    run(() => ""),
    /confirmation-required/,
  );
  assert.deepEqual(await run(({ review }) => review), f.ticket);
  f.trust.freeze = true;
  write(path.join(f.home, "deployment.json"), f.trust);
  await assert.rejects(
    run(({ review }) => review),
    /deployment-held/,
  );
});
function rebootLab(t) {
  const f = fixture(t, { unchanged: true });
  f.start(f.draft(f.prepare()));
  assert.equal(f.finish(), "succeeded");
  let time = Date.now();
  const a = {
    group: "lab",
    hosts: Object.keys(flight),
    schedule: false,
    reboot: true,
    start: time - 1000,
    end: time + 3600000,
    approver: rebootKey.pub,
    dispatch: dispatch.pub,
  };
  Object.assign(f.trust, { h4: true, automation: a });
  write(path.join(f.home, "deployment.json"), f.trust);
  fs.writeFileSync(path.join(f.home, "reboot-dispatch.key"), dispatch.key);
  for (const [id, x] of Object.entries(f.rows)) {
    x.boot = hash("boot-" + id);
    x.seen = time;
    x.lastCheck.issues = [];
    Object.assign(x.lastCheck.runtime, {
      manifest: manifestId(event),
      record: image(id),
    });
  }
  const journal = new Reboots(f.journal, () => time);
  const draft = () => journal.plan(f.registry, f.host);
  const plan = draft().plan,
    ticket = seal(plan, rebootKey.key);
  const start = () => journal.start(f.registry, f.host, ticket);
  const poll = (id) => journal.poll(id, f.registry, f.host);
  function record(actor, phase, patch = {}) {
    return journal.record(actor, f.registry, f.host, {
      id: plan.id,
      phase,
      session: f.rows[actor].session,
      startup: hash(actor + (["probe", "arm"].includes(phase) ? "old" : "new")),
      challenge: phase === "arm" ? randomUUID() : null,
      ...patch,
    });
  }
  function arm() {
    start();
    for (const id of Object.keys(f.rows)) {
      assert.equal(poll(id).reboot.phase, "probe");
      record(id, "probe");
    }
    assert.equal(poll("lab98").reboot.phase, "arm");
    return record("lab98", "arm").permit;
  }
  function reboot(id) {
    const x = f.rows[id];
    x.session = randomUUID();
    x.listener.info.session = x.session;
    x.boot = hash(id + "rebooted");
    x.seen = ++time;
  }
  return {
    ...f,
    control: journal,
    draft,
    plan,
    ticket,
    start,
    poll,
    record,
    arm,
    reboot,
    advance: (n) => {
      time += n;
    },
  };
}
test("H5 a single signed boot intent survives coordinator restart and disconnect, then requires fresh healthy sessions serially", (t) => {
  const f = rebootLab(t);
  const permit = f.arm();
  assert.equal(permit.approval, manifestId(f.ticket));
  assert.equal(
    unseal(signPermit(f.home, permit), dispatch.pub).boot,
    f.rows.lab98.boot,
  );
  const restored = new Reboots(f.journal);
  assert.equal(restored.get().phase, "waiting");
  assert.deepEqual(restored.poll("lab98", f.registry, f.host), {});
  assert.deepEqual(f.poll("lab182"), {});
  assert.throws(() => f.record("lab98", "arm"));
  assert.equal(f.start().hosts[0].state, "intent");
  const before = f.rows.lab98.session;
  f.rows.lab98.session = randomUUID();
  assert.deepEqual(f.poll("lab98"), {});
  f.rows.lab98.session = before;
  f.reboot("lab98");
  assert.equal(f.poll("lab98").reboot.phase, "waiting");
  assert.throws(() =>
    f.record("lab98", "waiting", { startup: hash("lab98old") }),
  );
  f.record("lab98", "waiting");
  assert.equal(f.poll("lab182").reboot.phase, "arm");
  f.record("lab182", "arm");
  f.reboot("lab182");
  f.record("lab182", "waiting");
  for (const id of Object.keys(f.rows)) {
    assert.equal(f.poll(id).reboot.phase, "final");
    f.record(id, "final");
  }
  assert.equal(f.control.status(f.plan.id).ok, true);
  assert.equal(f.control.locked(), false);
  assert.equal(f.start().ok, true);
  assert.deepEqual(f.poll("lab98"), {});
});
test("H5 failed boot never retries and manual closure needs post-expiry health evidence", (t) => {
  const f = rebootLab(t);
  f.arm();
  f.rows.lab98.online = false;
  f.advance(901000);
  assert.deepEqual(f.poll("lab182"), {});
  assert.equal(f.control.get().issue, "reboot-timeout");
  assert.throws(() => f.control.closeBlocked(f.plan.id, f.registry, f.host));
  assert.throws(f.draft);
  f.advance(2700000);
  f.rows.lab98.online = true;
  assert.throws(() => f.control.closeBlocked(f.plan.id, f.registry, f.host));
  for (const x of Object.values(f.rows)) x.lastCheck.at = f.plan.expires + 1;
  assert.equal(
    f.control.closeBlocked(f.plan.id, f.registry, f.host).state,
    "closed",
  );
  assert.equal(f.control.locked(), false);
  assert.deepEqual(f.poll("lab98"), {});
});
test("H5 emergency stop, roster revocation, explicit hold and failed drain block further permits", (t) => {
  for (const scenario of [
    "hold",
    "revoked",
    "cancel",
    "busy",
    "drain",
    "expired",
  ]) {
    const f = rebootLab(t);
    if (scenario === "busy") {
      f.rows.lab182.busy = true;
      assert.throws(f.start);
      continue;
    }
    f.start();
    if (scenario === "hold") fs.writeFileSync(path.join(f.home, "HOLD"), "");
    if (scenario === "revoked") f.registry.agents.lab182.enabled = false;
    if (scenario === "cancel") f.control.cancel(f.plan.id);
    if (scenario === "drain") f.record("lab98", "probe", { startup: null });
    if (scenario === "expired") f.advance(3600001);
    assert.deepEqual(f.poll("lab98"), {});
    assert.equal(f.control.status().state, "blocked");
    assert.equal(
      f.control.get().hosts.some((h) => h.intent),
      false,
    );
  }
});
test("H5 approvals and health bind the whole lab, active release and every ready service", (t) => {
  const f = rebootLab(t);
  assert.throws(() => verifyReboot(seal(f.plan, app.key), f.trust));
  assert.throws(() =>
    verifyReboot(
      seal({ ...f.plan, hosts: f.plan.hosts.slice(1) }, rebootKey.key),
      f.trust,
    ),
  );
  assert.throws(() =>
    verifyReboot(f.ticket, { ...f.trust, nodeApprover: rebootKey.pub }),
  );
  assert.throws(() => verifyReboot(f.ticket, { ...f.trust, h4: false }));
  const health = {
    status: "ready",
    startup_id: randomUUID(),
    services: Object.fromEntries(repos.slice(1).map((n) => [n, "healthy"])),
    build_info: {
      repositories: Object.fromEntries(
        repos.map((n) => [n, { revision: commits[n], dirty: false }]),
      ),
    },
  };
  assert.equal(assertHealth(health, commits), hash(health.startup_id));
  for (const n of repos.slice(1)) {
    health.services[n] = "starting";
    assert.throws(() => assertHealth(health, commits));
    health.services[n] = "healthy";
  }
  health.build_info.repositories.fracto.dirty = true;
  assert.throws(() => assertHealth(health, commits));
});
test(
  "H5 protected Windows verifier burns one permit and rejects replay, wrong boot, hold or stale challenge without calling shutdown",
  { skip: process.platform !== "win32" },
  (t) => {
    const f = rebootLab(t),
      grant = f.arm(),
      h = f.plan.hosts[0];
    write(path.join(f.home, "reboot-trust.json"), {
      ...f.trust.automation,
      host: h.id,
      cert: h.cert,
      until: f.plan.expires,
      h4: true,
      freeze: false,
    });
    write(path.join(f.home, "request.json"), {
      host: h.id,
      boot: h.boot,
      time: grant.expires - 15000,
      session: h.session,
      ticket: f.ticket,
      permit: signPermit(f.home, grant),
    });
    write(path.join(f.home, "challenge.json"), {
      id: f.plan.id,
      nonce: grant.challenge,
      expires: grant.expires,
    });
    fs.writeFileSync(path.join(f.home, "boot-id.ps1"), "'" + h.boot + "'");
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        "test/fixtures/lab_reboot.ps1",
        f.home,
      ],
      { timeout: 20000, windowsHide: true },
    );
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(f.home, f.plan.id + ".used"))).id,
      f.plan.id,
    );
  },
);

function frozenFixture(t, { migration = false } = {}) {
  const f = fixture(t, { migration });
  const home = f.home;
  for (const file of ["listener-window.json", "deployment.json"])
    fs.unlinkSync(path.join(home, file));
  const artifact = buildArtifact(
    Object.fromEntries(
      files.map((name) => [
        name,
        fs.readFileSync(path.resolve("deploy/lab-host", name), "utf8"),
      ]),
    ),
    commits,
    pub.key,
  );
  const { digest: bundle } = stage(home, artifact, pub.pub);
  f.coordinator.digest = bundle;
  write(path.join(home, "active.json"), { digest: bundle });
  write(path.join(home, "listener-keys.json"), {
    scope: "listener-only",
    release: marker(old),
    publisher: pub.pub,
    approver: nodeKey.pub,
  });
  fs.writeFileSync(path.join(home, "HOLD"), "");
  for (const row of Object.values(f.rows)) {
    row.listener.info.digest = bundle;
    row.lastCheck.runtime.imageNode = node;
  }
  delete f.trust.nodeApprover;
  Object.assign(f.trust, {
    scope: frozenScope,
    freeze: true,
    bundle,
    release,
    previous: marker(old),
    until: Date.now() + 3600000,
    backup: hash("tested-backup"),
  });
  write(path.join(home, "freeze-deployment.json"), f.trust);
  f.proof.until = f.trust.until;
  write(path.join(home, "freeze-recovery.json"), f.proof);
  return f;
}
test("frozen H4 requires two signatures, validates both before stopping and retains the listener-only hold", (t) => {
  const f = frozenFixture(t);
  const before = f.draft();
  assert.equal(before.plan.scope, frozenScope);
  assert.throws(() => signFrozen(before, f.trust, app.key, hash("other")));
  assert.throws(() =>
    signFrozen(before, f.trust, nodeKey.key, hashOf(before.plan)),
  );
  assert.throws(() => signRelease(before, f.trust, app.key, undefined, true));
  const id = f.prepare();
  const update = f.draft(id);
  assert.throws(() =>
    f.sign({ ...update, plan: { ...update.plan, upgradeNode: true } }),
  );
  const ticket = signFrozen(update, f.trust, app.key, hashOf(update.plan));
  f.journal.start(f.registry, f.host, ticket);
  assert.equal(f.finish(), "succeeded");
  assert.deepEqual(
    f.history,
    ["preflight", "prepare", "validate", "stop", "start", "verify"].flatMap(
      (p) => ["lab98", "lab182"].map((h) => p + "-" + h),
    ),
  );
  assert.ok(fs.existsSync(path.join(f.home, "HOLD")));
  assert.ok(!fs.existsSync(path.join(f.home, "applied-release.json")));
  write(path.join(f.home, "outbox.json"), {});
  assert.equal(
    activeApplication(f.home, { release: marker(old) }).release,
    release,
  );
});
test("frozen H4 rejects scoped ticket substitution, expiry, unapproved bundles, extra hosts and late revocation", (t) => {
  const f = frozenFixture(t);
  const d = f.draft();
  for (const change of [
    { scope: undefined },
    { release: marker(old) },
    { previous: commits },
    { window: {} },
    { mode: "independent" },
  ])
    assert.throws(() => f.sign({ ...d, plan: { ...d.plan, ...change } }));
  for (const change of [
    { until: Date.now() - 1 },
    { until: Date.now() + 86400000 },
    { freeze: false },
    { automation: {} },
    { approver: pub.pub },
    { bundle: hash("other") },
    { backup: hash("other") },
  ])
    assert.throws(() =>
      signFrozen(d, { ...f.trust, ...change }, app.key, hashOf(d.plan)),
    );
  const bad = structuredClone(d);
  bad.plan.hosts[1].id = "lab999";
  bad.plan.recovery.hosts[1] = "lab999";
  assert.throws(() => f.sign(bad));
  f.start(d);
  fs.writeFileSync(path.join(f.home, "FREEZE-STOP"), "");
  assert.deepEqual(f.journal.poll("lab98", f.registry, f.host), {});
  assert.equal(f.journal.get().state, "blocked");
});
test("pending SQL cannot proceed even with an independently approved frozen preparation", (t) => {
  const f = frozenFixture(t, { migration: true });
  f.start(f.draft());
  assert.equal(f.finish(), "blocked");
  assert.ok(!f.history.some((n) => n.startsWith("stop")));
});
function probes(expected = old) {
  return {
    "mesh-production": {
      enabled: true,
      job: null,
      assignment_pending: false,
      assigned_levels: [12],
      queue: {
        paused: true,
        run: null,
        counting: false,
        scanning: null,
        targets: [],
        revision: 9,
      },
      workers: { active: 0, waiting: 0 },
    },
    mesh_inventory: {
      namespace: "6dc74a0dea24f3b04e50e984402c821f",
      inventory_epoch: "epoch",
    },
    readyz: {
      status: "ready",
      startup_id: "boot",
      build_info: {
        repositories: Object.fromEntries(
          repos.map((n) => [n, { revision: expected[n], dirty: false }]),
        ),
      },
    },
    "mesh-levels/status": {
      local: {
        boot_id: "boot",
        pending: false,
        busy: false,
        membership_pending: false,
      },
    },
    "mesh-sync/peers": { peers: ["http://10.0.0.182:3000"] },
    "mesh-sharing/status": {
      settings: { enabled: false },
      stats: { active: 0 },
    },
  };
}
test("frozen evidence rejects resume, writers, v2, sharing, stale routes and revision drift", async () => {
  const read = (p) =>
    frozenState(flight.lab98, old, ["boot", "epoch"], async (_, r) => p[r]);
  const p = probes(),
    proof = await read(p);
  p["mesh-production"].queue.revision++;
  assert.notEqual(proof, await read(p));
  for (const change of [
    (p) => p["mesh-production"].workers.active++,
    (p) => (p["mesh-production"].queue.paused = false),
    (p) => (p["mesh-production"].fresh = {}),
    (p) => (p["mesh-levels/status"].local.busy = true),
    (p) => p["mesh-sharing/status"].stats.active++,
    (p) => (p.mesh_inventory.namespace = "v2"),
    (p) => (p.readyz.startup_id = "other"),
    (p) => (p.readyz.build_info.repositories.fracto.dirty = true),
    (p) => (p.readyz.build_info.repositories.fracto.revision = commits.fracto),
  ]) {
    const x = probes();
    change(x);
    await assert.rejects(read(x));
  }
});
function bindings(root) {
  const environment = {
    FRACTO_MESH_PRODUCTION: "true",
    FRACTO_TILE_INDEX_DIR: "/var/lib/fracto/index",
    FRACTO_CONFIGURATION_DIR: "/var/lib/fracto/configuration",
  };
  const volumes = ["tiles", "configuration", "index"].map((source) => ({
    source,
    type: "volume",
    target: "/var/lib/fracto/" + source,
  }));
  volumes.push({
    type: "bind",
    source: path.join(root, "config"),
    target: "/app/config",
    read_only: true,
  });
  const config = {
    services: { fracto: { environment, volumes } },
    volumes: Object.fromEntries(
      volumes.map((v) => [v.source, { name: v.source }]),
    ),
  };
  const container = {
    Mounts: volumes.map((v) => ({
      Source: v.source,
      Destination: v.target,
      Name: v.source,
      Type: v.type,
      RW: !v.read_only,
    })),
    Config: {
      Env: [
        "FRACTO_TILE_DATA_DIR=/var/lib/fracto/tiles",
        ...Object.entries(environment).map(([k, v]) => k + "=" + v),
      ],
    },
  };
  return { container, config };
}
test("frozen storage binds existing volumes and rejects alternate profile directives", (t) => {
  const root = fixture(t).home;
  fs.mkdirSync(path.join(root, "config"));
  const { container, config } = bindings(root);
  assert.ok(frozenStorage(root, container, config));
  container.Mounts[0].Name = "other";
  assert.throws(() => frozenStorage(root, container, config));
  container.Mounts[0].Name = "tiles";
  fs.mkdirSync(path.join(root, "config", "mesh-m3"));
  assert.throws(() => frozenStorage(root, container, config));
});

test("frozen local setup verifies the independent fingerprint and does not lift the hold or enable ordinary H4", (t) => {
  const f = frozenFixture(t),
    home = f.home;
  const issuer = path.join(home, "issuer");
  fs.mkdirSync(issuer);
  const catalog = {
    version,
    operations,
    workflows,
    commits: old,
    release: marker(old),
    scripts: Object.fromEntries(scripts.map((n) => [n, hash(n)])),
  };
  initialize(home, issuer, "127.0.0.1", 9443, catalog);
  const file = path.join(home, "review.json");
  write(file, f.trust);
  const sha = hash(fs.readFileSync(file));
  for (const name of ["freeze-recovery.json", "freeze-deployment.json"])
    fs.unlinkSync(path.join(home, name));
  assert.throws(() => f.draft());
  assert.throws(() => installFrozen(home, file, hash("wrong")));
  installFrozen(home, file, sha);
  assert.throws(() => installFrozen(home, file, sha));
  assert.equal(f.draft().plan.scope, frozenScope);
  assert.ok(!fs.existsSync(path.join(home, "deployment.json")));
  assert.ok(fs.existsSync(path.join(home, "HOLD")));
  const user = path.join(home, "test-user"),
    agent = path.join(user, "FractoLabH1");
  fs.mkdirSync(agent, { recursive: true });
  for (const n of [
    "bundles",
    "versions",
    "HOLD",
    "policy.json",
    "active.json",
    "listener-keys.json",
    "watchdog.json",
  ])
    fs.cpSync(path.join(home, n), path.join(agent, n), { recursive: true });
  const checkout = path.join(user, "checkout"),
    backup = path.join(user, "backup");
  fs.mkdirSync(checkout);
  fs.mkdirSync(backup);
  write(path.join(agent, "machine.json"), { root: checkout });
  write(path.join(agent, "identity.json"), { id: "lab98", ip: flight.lab98 });
  assert.throws(() => installFrozen(agent, file, sha, checkout));
  if (process.platform === "win32") {
    const setup = (...args) =>
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-File",
          path.resolve("scripts/install_frozen_deployment.ps1"),
          "-Policy",
          file,
          "-Sha256",
          sha,
          "-BackupRoot",
          backup,
          ...args,
        ],
        {
          windowsHide: true,
          env: { ...process.env, PSModulePath: undefined, LOCALAPPDATA: user },
          encoding: "utf8",
        },
      );
    assert.match(setup(), /Preview only/);
    assert.ok(!fs.existsSync(path.join(agent, "freeze-deployment.json")));
    assert.match(setup("-Authorize"), /HOLD remains/);
  } else installFrozen(agent, file, sha, backup);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(agent, "freeze-backup.json"))).root,
    backup,
  );
  assert.ok(fs.existsSync(path.join(agent, "HOLD")));
  assert.ok(!fs.existsSync(path.join(agent, "maintenance.json")));
});
