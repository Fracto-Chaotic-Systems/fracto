import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sourceCheck } from "../scripts/mesh_m3_sources.mjs";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import path from "node:path";
import os from "node:os";
import { once } from "node:events";
import https from "node:https";
import tls from "node:tls";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { execFileSync } from "node:child_process";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import {
  initialize,
  request,
  approve,
  accept,
  revoke,
  openPairing,
  pairingProfile,
  pairAgent,
} from "../deploy/lab-host/enroll.mjs";
import { bundleVersion } from "../deploy/lab-host/listener.mjs";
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
  bounded,
  pin,
  address,
  identity,
} from "../deploy/lab-host/common.mjs";
import * as prepare from "../scripts/prepare_mesh.mjs";
import * as m3 from "../scripts/mesh_m3.mjs";
import { Journal, validate, drift, roots } from "../deploy/lab-host/jobs.mjs";
import {
  agent,
  runStep,
  workerEnvironment,
  validateJob,
} from "../deploy/lab-host/agent.mjs";
import {
  client,
  coordinator,
  listenerConsole,
  principal,
  cli,
} from "../deploy/lab-host/network.mjs";
import {
  empty,
  cachedLevel3,
  collectCurrent,
  readinessSummary,
  recheckReadiness,
  sharing,
  checkoutInstallation,
  runtimeIdle,
  matchesImageNode,
  inspectImage,
  inspectionSummary,
  meshSnapshot,
  meshCandidate,
  approvedInspectionScript,
  checkedManagementOnly,
  parseCheck,
  evidence,
  inspectSurvey,
  tree,
} from "../deploy/lab-host/inspect.mjs";
import { checked_ref } from "../scripts/push_check.js";

test("mesh accepts supported image versions and enforces an explicit image pin", () => {
  const v = "NODE_VERSION=22.24.0";
  assert.ok(matchesImageNode([v]));
  assert.equal(matchesImageNode(["NODE_VERSION=24.18.0"], "24.18.0"), false);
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
function setup(t, root = fixture(t)) {
  let now = Date.now();
  const file = path.join(root, "state.db");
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
test("P1 CLI requires a fresh paired run with a local checkout", (t) => {
  const root = fixture(t);
  for (const flags of [
    ["--group", "flight", "--id", randomUUID(), "--checkout", root],
    ["--host", "lab98", "--checkout", root],
    ["--group", "flight"],
  ]) {
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [
            "deploy/lab-host/labctl.mjs",
            root,
            "run",
            "mesh.readiness",
            "--wait",
            ...flags,
          ],
          { stdio: "pipe" },
        ),
      (e) => e.stderr.toString().includes("paired-inspection-required"),
    );
  }
});

test("P1 reads cached centers only, matches M3 windows and detects cold, invalid, changed and leased inputs", async (t) => {
  const base = fixture(t);
  const tiles = base + "/tiles";
  fs.mkdirSync(tiles + "/meshes", { recursive: true });
  fs.mkdirSync(base + "/index/generations/first", { recursive: true });
  fs.writeFileSync(base + "/index/CURRENT", "first");
  fs.writeFileSync(base + "/index/generations/first/COMPLETE", "");
  const db = new DatabaseSync(tiles + "/meshes/inventory.sqlite");
  t.cleanup = () => db.close();
  db.exec(
    "CREATE TABLE mesh_outbox(lease TEXT,due INTEGER); INSERT INTO mesh_outbox VALUES('expired',0),(NULL,9999999999999)",
  );
  const index = async () => ({
    source_id: "index",
    availability: Object.fromEntries(
      roots.map((c) => [c, ["010", "011"].includes(c)]),
    ),
  });
  const tile = (sample) =>
    Array.from({ length: 256 }, () => Array(256).fill([1, sample]));
  const put = (code, sample) =>
    fs.writeFileSync(
      tiles + "/" + code + ".gz",
      gzipSync(JSON.stringify(tile(sample))),
    );
  put("010", 20);
  const cold = await cachedLevel3(base, index);
  assert.deepEqual(cold.cold, ["011"]);
  assert.equal(fs.existsSync(tiles + "/011.gz"), false);
  assert.equal(cold.windows, null);
  put("011", 20);
  const inventory = () =>
    fs
      .readdirSync(tiles, { recursive: true })
      .map((p) => [p, fs.statSync(tiles + "/" + p).mtimeMs]);
  const before = inventory();
  const a = await cachedLevel3(base, index);
  assert.deepEqual(inventory(), before);
  assert.deepEqual(a.issues, []);
  assert.ok(a.generator);
  const m3 = await sourceCheck(
    async (route) =>
      route.startsWith("tile_availability")
        ? index()
        : {
            source_id: "index",
            short_code: route.split("=").at(-1),
            tile_data: tile(20),
          },
    true,
  );
  assert.equal(a.windows, m3.windows);
  put("011", 21);
  assert.notEqual((await cachedLevel3(base, index)).windows, a.windows);
  fs.writeFileSync(tiles + "/010.gz", "broken");
  db.exec("INSERT INTO mesh_outbox VALUES('live',9999999999999)");
  let n = 0;
  const b = await cachedLevel3(base, async () => ({
    ...(await index()),
    source_id: String(++n),
  }));
  assert.deepEqual(b.invalid, ["010"]);
  assert.equal(b.windows, null);
  assert.deepEqual(b.issues, ["active-lease", "source-changed"]);
});

test("P1 ignores disabled legacy backlog but rejects transfers, writers and unstable snapshots", async () => {
  const info = { host: flight.lab98, id: "container", minimum: 1 };
  const local = {
    boot_id: "boot",
    pending: false,
    membership_pending: false,
    busy: false,
  };
  const stats = { pending: 3, conflicts: 1, retrying: 1, active: 0 };
  const settings = { enabled: false };
  const get = async (_, route) =>
    route === "mesh-sync/peers"
      ? { peers: ["http://10.0.0.182:3000"] }
      : route === "mesh-levels/status"
        ? { local }
        : { settings, stats };
  const m = pass().mesh;
  const probe = async () => ({ codes: m.codes, issues: [] });
  const collect = (stable = true) =>
    collectCurrent(m, info, { paused: true }, probe, async () => stable, get);
  assert.equal(await sharing(info.host, false, get), "mismatch");
  assert.deepEqual((await collect()).issues, []);
  local.busy = true;
  stats.active = 1;
  assert.deepEqual((await collect(false)).issues, [
    "sharing-active-or-unknown",
    "writer-active",
    "live-changed",
  ]);
  stats.active = 0;
  settings.enabled = true;
  assert.equal(await sharing(info.host, true, get), "mismatch");
});

test("P1 paired current readiness is independent of legacy evidence and bound to both live builds and inputs", (t) => {
  const { poll, run, finish, call } = setup(t);
  for (const id of Object.keys(flight)) poll(id);
  const { id } = run();
  for (const host of Object.keys(flight)) {
    const r = pass();
    Object.assign(r.runtime, {
      session: randomUUID(),
      running: "sha256:" + hash(host),
      record: "sha256:" + hash(host),
      agentNode: "24.12.0",
      windowsNode: "24.12.0",
      imageNode: "22.24.0",
    });
    const owner = host === "lab98";
    Object.assign(r.mesh, {
      levels: owner ? [12] : [13],
      survey: owner ? "stale" : "absent",
      freeze: owner ? "mismatch" : "not-configured",
      sharing: "mismatch",
      windows: null,
      current: {
        state: hash(host),
        source: hash(host),
        windows: hash("live"),
        generator: hash("v2"),
        cold: [],
        invalid: [],
        free: 4 * 2 ** 30,
        reserve: 2 ** 30,
        issues: [],
      },
    });
    finish(host, poll(host), r);
  }
  const report = call("operator", "results", { id });
  const now = report.created;
  const read = (r = report) => readinessSummary(r, catalog, () => false, now);
  const proof = read();
  const none = structuredClone(report);
  for (const { result: r } of none.hosts) {
    r.mesh.codes = [];
    r.mesh.current.issues.push("empty-coverage");
    r.mesh.current.windows = r.mesh.current.generator = null;
    assert.ok(drift(r, catalog, "mesh.check").includes("empty-coverage"));
  }
  assert.equal(read(none).ok, false);
  assert.deepEqual(read(none).hosts[0].missingRoots, roots);
  const management = structuredClone(report);
  for (const h of management.hosts) {
    h.result.remote = { ...commits, fracto: "b".repeat(40) };
    h.issues = drift(h.result, catalog, "mesh.check");
  }
  assert.equal(read(management).ok, false);
  assert.ok(readinessSummary(management, catalog, () => true, now).ok);
  assert.equal(report.ok, false);
  assert.ok(proof.ok, JSON.stringify(proof));
  for (const h of proof.hosts) {
    assert.equal(h.missingRoots.length, 30);
    assert.equal(h.space.candidate, h.id === "lab98" ? 2500000 : 0);
  }
  for (const change of [
    (r) => r.mesh.codes.pop(),
    (r) => (r.mesh.current.windows = hash("other")),
    (r) => (r.mesh.current.generator = null),
    (r) => (r.mesh.current.free = 1),
    (r) => r.mesh.current.issues.push("active-lease"),
    (r) => (r.mesh.idle = false),
    (r) => (r.mesh.paused = false),
    (r) => r.mesh.current.cold.push("010"),
    (r) => r.mesh.current.invalid.push("011"),
    (r) => (r.runtime.record = null),
    (r) => (r.runtime.session = null),
    (r) => (r.image = "failed"),
    (r) => delete r.mesh.current,
    (r) => (r.running = { ...commits, fracto: "a".repeat(40) }),
  ]) {
    const copy = structuredClone(report);
    change(copy.hosts[0].result);
    assert.equal(read(copy).binding, null, String(change));
  }
  const bad = structuredClone(report);
  bad.hosts[0].result.mesh.current.extra = "unsafe";
  assert.throws(() => read(bad));
  assert.throws(() => read({ ...report, hosts: report.hosts.slice(1) }));
  assert.equal(
    readinessSummary(report, catalog, null, report.expires).ok,
    false,
  );
  assert.throws(() => recheckReadiness(proof, report, catalog, null, now));
  const next = structuredClone(report);
  next.id = randomUUID();
  next.created++;
  next.expires++;
  for (const h of next.hosts) {
    h.started++;
    h.finished++;
    h.result.mesh.current.free--;
  }
  assert.ok(recheckReadiness(proof, next, catalog, null, now + 1).ok);
  next.hosts[0].result.mesh.current.source = hash("new generation");
  assert.throws(() => recheckReadiness(proof, next, catalog, null, now + 1));
});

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
test("managed image inspection accepts a large registry and verifies container, name, record, tag, commits and Node", (t) => {
  const root = fixture(t),
    file = path.join(root, ".fracto-production.json");
  fs.mkdirSync(path.join(root, ".git"));
  const image = "sha256:" + hash("image"),
    id = hash("container");
  const current = { container_id: id, image_id: image, name: "fracto" };
  // Match lab98's measured registration size without retaining any host data.
  const registry = { schema_version: 1, current, history: [""] };
  registry.history[0] = "x".repeat(
    97423 - Buffer.byteLength(JSON.stringify(registry) + "\n"),
  );
  write(file, registry);
  assert.equal(fs.statSync(file).size, 97423);
  assert.throws(() => bounded(file));
  const record = path.join(root, ".git", "fracto-build.json");
  write(record, { commits, image });
  const run = (overrides = {}) => {
    const r = { ...empty("ok"), local: commits };
    const docker = (...args) => {
      if (args[0] === "compose") return id;
      if (args[0] === "container") {
        if (overrides.error) throw Error("private docker diagnostic");
        assert.equal(args.at(-1), id);
        return overrides.container ?? [id, image, "true", "/fracto"].join(" ");
      }
      if (args.at(-1) === "fracto:local") return overrides.tag ?? image;
      return JSON.stringify(["NODE_VERSION=" + (overrides.node ?? "22.24.0")]);
    };
    inspectImage(r, root, docker);
    return validate(r);
  };
  const ok = run();
  assert.equal(ok.image, "ok");
  assert.equal(ok.mode, "managed");
  assert.equal(ok.runtime.running, image);
  assert.equal(ok.runtime.imageNode, "22.24.0");
  for (const [patch, code] of [
    [{ error: true }, "container-inspect"],
    [
      { container: hash("other") + " " + image + " true /fracto" },
      "container-inspect",
    ],
    [{ container: id + " " + image + " false /fracto" }, "container-state"],
    [{ container: id + " " + image + " true /other" }, "managed-identity"],
    [
      { container: id + " sha256:" + hash("other") + " true /fracto" },
      "managed-identity",
    ],
    [{ tag: "wrong" }, "image-tag"],
    [{ node: "24.18.0" }, "image-node"],
  ]) {
    const failed = run(patch);
    assert.equal(failed.imageFailure, code);
    assert.equal(failed.image, "mismatch");
    assert.doesNotMatch(JSON.stringify(failed), /private docker diagnostic/);
  }
  assert.throws(() => validate({ ...ok, imageFailure: "image-tag" }));
  assert.throws(() =>
    validate({ ...ok, image: "mismatch", imageFailure: "secret" }),
  );
  write(record, { commits, image: "sha256:" + hash("other") });
  assert.equal(run().imageFailure, "record-image");
  write(record, { commits: {}, image });
  assert.equal(run().imageFailure, "record-commits");
  write(record, { commits, image });
  for (const malformed of [
    { schema_version: 2 },
    { current: { ...current, container_id: "bad" } },
    { history: ["x".repeat(4 * 1024 * 1024)] },
  ]) {
    write(file, { ...registry, ...malformed });
    assert.equal(run().imageFailure, "managed-registry");
  }
  fs.unlinkSync(file);
  assert.equal(run().mode, "compose");
  assert.equal(run().image, "ok");
});

test("only checked management history can explain aligned root drift on a read-only report", (t) => {
  const root = fixture(t);
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Lab fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "commit.gpgsign", "false");
  const commit = (name, text) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    git("add", "--", name);
    git("commit", "-qm", "fixture");
    return { ...commits, fracto: git("rev-parse", "HEAD") };
  };
  const local = commit("Dockerfile", "initial"),
    expected = commit("deploy/lab-host/jobs.mjs", "listener");
  commit("docs/mesh-m3-lab.md", "runbook");
  commit("docs/mesh-correction-plan.md", "plan");
  commit("deploy/RELEASE.md", "milestones");
  const remote = commit("docs/lab-host-automation-plan.md", "docs");
  const c = { ...catalog, commits: expected, release: marker(expected) };
  const listing = [
    remote.fracto + "\trefs/heads/main",
    ...[local, expected, remote].map((x) => x.fracto + "\t" + checked_ref(x)),
  ];
  const verify = (...sets) =>
    checkedManagementOnly(root, ...sets, () => listing.join("\n"));
  const result = { ...pass(), local, remote, running: local };
  const report = {
    done: true,
    operation: "host.inspect",
    ok: false,
    applicationRelease: c.release,
    issues: [],
    hosts: ["lab98", "lab182"].map((id) => ({
      id,
      state: "blocked",
      issues: drift(result, c, "host.inspect"),
      result: structuredClone(result),
    })),
  };
  const exactReport = structuredClone(report);
  for (const host of exactReport.hosts) {
    host.result.local = host.result.remote = host.result.running = expected;
    host.issues = [];
    host.state = "succeeded";
  }
  exactReport.ok = true;
  assert.equal(
    inspectionSummary(exactReport, c, assert.fail).classification,
    "exact",
  );
  const summary = inspectionSummary(report, c, verify);
  assert.equal(summary.ok, true);
  assert.equal(summary.classification, "management-only");
  assert.equal(summary.strictOk, false);
  assert.equal(summary.hosts[0].warnings.length, 3);
  assert.equal(report.hosts[0].issues.length, 3);
  assert.equal(drift(result, c, "mesh.check").length, 3);
  assert.throws(() =>
    inspectionSummary({ ...report, operation: "mesh.check" }, c, verify),
  );
  assert.throws(() =>
    inspectionSummary(
      { ...report, applicationRelease: hash("stale") },
      c,
      verify,
    ),
  );
  for (const change of [
    { running: expected },
    { remote: expected },
    { marker: "mismatch" },
    { clean: "mismatch" },
    { git: "unavailable" },
  ]) {
    const split = structuredClone(report);
    Object.assign(split.hosts[1].result, change);
    assert.equal(inspectionSummary(split, c, verify).ok, false);
  }
  const mesh = {
    ...structuredClone(report),
    operation: "mesh.check",
    group: "flight",
    release: c.release,
  };
  for (const h of mesh.hosts) {
    const r = h.result;
    r.runtime.record = r.runtime.running = "sha256:" + hash("image");
    const refs = () => listing.join("\n");
    assert.ok(meshCandidate(r, c, refs));
    assert.equal(
      meshCandidate(r, c, () => ""),
      false,
    );
    for (const change of [
      { clean: "mismatch" },
      { image: "mismatch" },
      { running: expected },
      { remote: { ...remote, "fracto-ui": hash("other").slice(0, 40) } },
      { runtime: { ...r.runtime, running: "stale" } },
    ]) {
      assert.ok(!meshCandidate({ ...r, ...change }, c, assert.fail));
    }
  }
  const read = inspectionSummary(mesh, c, verify);
  assert.ok(read.ok && read.evidence.matchingFrozenWindows);
  assert.equal(read.strictOk, false);
  assert.equal(mesh.hosts[0].state, "blocked");
  assert.equal(inspectionSummary(mesh, c, () => false).ok, false);
  assert.throws(() =>
    inspectionSummary({ ...mesh, operation: "mesh.report" }, c, verify),
  );
  assert.throws(() =>
    inspectionSummary(
      { ...mesh, hosts: [mesh.hosts[0], mesh.hosts[0]] },
      c,
      verify,
    ),
  );
  for (const change of [
    { windows: hash("different") },
    { codes: ["010"] },
    { freeze: "mismatch" },
    { idle: false },
    { sharing: "unavailable" },
  ]) {
    const bad = structuredClone(mesh);
    Object.assign(bad.hosts[0].result.mesh, change);
    const summary = inspectionSummary(bad, c, verify);
    assert.ok(!summary.ok && !summary.evidence.matchingFrozenWindows);
  }
  const absent = structuredClone(mesh);
  for (const h of absent.hosts)
    Object.assign(h.result.mesh, { freeze: "not-configured", windows: null });
  assert.equal(
    inspectionSummary(absent, c, verify).evidence.matchingFrozenWindows,
    false,
  );
  const failed = structuredClone(report);
  failed.hosts[0].issues.push("image");
  const blocked = inspectionSummary(failed, c, verify);
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.hosts[0].issues, ["image"]);
  assert.equal(blocked.hosts[1].state, "succeeded");
  assert.equal(
    verify(local, expected, {
      ...remote,
      "fracto-ui": hash("service").slice(0, 40),
    }),
    false,
  );
  for (let i = 0; i < listing.length; i++)
    assert.equal(
      checkedManagementOnly(root, local, expected, remote, () =>
        listing.filter((_, j) => i !== j).join("\n"),
      ),
      false,
    );
  assert.equal(
    inspectionSummary(report, c, () => {
      throw Error("offline");
    }).ok,
    false,
  );
  for (const name of [
    "scripts/push_check.js",
    "scripts/mesh_m3.mjs",
    "Dockerfile",
    "sdk/math.js",
  ]) {
    const next = commit(name, "application");
    assert.equal(
      checkedManagementOnly(root, local, expected, next, () =>
        assert.fail("unexpected lookup"),
      ),
      false,
    );
    git("revert", "--no-edit", "HEAD");
  }
});

test("only the reviewed publisher edit has a second inspection pin", () => {
  const old =
      "6eb535568f8820c8afdb90bdab6fa906c482e0663c206fc119f14cfceea136aa",
    current =
      "85c054f886b86462b75840299b646287573ab31e9a055f68ae5e397edb0e0145";
  assert.ok(approvedInspectionScript("push_check.js", old, current));
  for (const name of scripts) {
    assert.ok(!approvedInspectionScript(name, hash("modified"), current));
    assert.ok(!approvedInspectionScript(name, current, old));
    if (name !== "push_check.js")
      assert.ok(!approvedInspectionScript(name, old, current));
  }
});
test("mesh diagnostics bind health to the installed container and only read the level-3 index", async (t) => {
  const root = fixture(t),
    ip = flight.lab98,
    r = pass(),
    image = "sha256:" + hash("img");
  r.runtime.running = r.runtime.record = image;
  const info = { host: ip, image, id: hash("container") };
  const live = {
    paused: true,
    levels: [12],
    startup: "boot",
    inventory: { inventory_epoch: "epoch" },
    revisions: Object.fromEntries(
      Object.entries(commits).map(([name, revision]) => [
        name,
        { revision, dirty: false },
      ]),
    ),
  };
  const docker = (...args) => {
    if (args[0] === "container") {
      assert.deepEqual(args, ["container", "inspect", info.id]);
      return JSON.stringify([
        {
          Mounts: [
            { Destination: "/app/config", Source: path.join(root, "config") },
          ],
        },
      ]);
    }
    assert.deepEqual(args.slice(0, -1), [
      "exec",
      info.id,
      "node",
      "--input-type=module",
      "-e",
    ]);
    return JSON.stringify(["boot", "epoch"]);
  };
  const get = (port, route, host, body, headers) => {
    assert.equal(body, undefined);
    if (route === "mesh-production")
      assert.match(headers["X-Fracto-Mesh-Client"], /^[a-f0-9-]{36}$/);
    assert.equal(port, 3004);
    assert.equal(host, ip);
    if (route === "mesh-production")
      return {
        allowed: true,
        rollout: {},
        queue: { paused: true },
        workers: { active: 0, waiting: 0 },
      };
    assert.match(route, /^tile_availability\?short_codes=/);
    const codes = route.split("=")[1].split(",");
    assert.equal(codes.length, 32);
    return {
      source_id: "index",
      availability: Object.fromEntries(codes.map((c) => [c, c === "010"])),
    };
  };
  const peers = new Set();
  let stale = false;
  const request = async (url) => {
    peers.add(url);
    return {
      ok: true,
      json: async () => ({
        status: "ready",
        build_info: {
          repositories:
            stale && url.includes(flight.lab182)
              ? { ...live.revisions, fracto: { revision: "stale" } }
              : live.revisions,
        },
      }),
    };
  };
  const probe = () =>
    meshSnapshot(
      root,
      ip,
      r,
      info,
      live,
      (x) => assert.equal(x, info),
      docker,
      get,
      request,
    );
  assert.deepEqual((await probe()).codes, ["010"]);
  assert.deepEqual(
    peers,
    new Set(
      Object.values(flight).map(
        (host) => "http://" + host + ":3000/api/main/healthz",
      ),
    ),
  );
  stale = true;
  await assert.rejects(probe);
  stale = false;
  live.startup = "other";
  await assert.rejects(probe);
  live.startup = "boot";
  live.revisions.fracto.dirty = true;
  await assert.rejects(probe);
  live.revisions.fracto.dirty = false;
  fs.mkdirSync(path.join(root, "config", "mesh-m3"), { recursive: true });
  await assert.rejects(probe);
});

test("Windows Node can differ from Docker while the agent must use the selected installation", () => {
  const r = pass();
  r.runtime.imageNode = "22.24.0";
  for (const v of [
    "22.16.0",
    "22.23.1",
    "22.24.1",
    "22.25.0",
    "24.12.0",
    "24.18.0",
  ]) {
    r.runtime.windowsNode = r.runtime.agentNode = v;
    assert.deepEqual(drift(r, catalog, "mesh.check"), []);
  }
  for (const v of [
    "22.15.9",
    "23.0.0",
    "24.11.9",
    "24.012.0",
    "24.12.0-rc.1",
    "25.0.0",
    null,
  ]) {
    r.runtime.windowsNode = r.runtime.agentNode = v;
    assert.deepEqual(drift(r, catalog, "host.inspect"), ["runtime-drift"]);
  }
  r.runtime.windowsNode = "22.24.0";
  r.runtime.agentNode = "24.12.0";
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
  // A plain object copied from Windows process.env loses case-insensitive lookup.
  const env = workerEnvironment({
    ProgramFiles: "C:/Program Files",
    LOCALAPPDATA: "C:/Users/operator/AppData/Local",
    SystemRoot: "C:/Windows",
    PATH: "untrusted-bin",
    NODE_OPTIONS: "--require bad",
    GIT_SSH_COMMAND: "no",
    SECRET: "no",
  });
  assert.ok(!env.NODE_OPTIONS && !env.GIT_SSH_COMMAND && !env.SECRET);
  const bins = env.PATH.split(path.delimiter);
  assert.equal(bins[0], path.dirname(process.execPath));
  assert.ok(!bins.includes("untrusted-bin"));
  if (process.platform === "win32") {
    assert.ok(bins.includes(path.join("C:/Program Files", "Git", "cmd")));
    assert.ok(bins.includes(path.join("C:/Windows", "System32")));
  }
});
function surveyFixture(t) {
  const root = fixture(t),
    tmp = path.join(root, "tmp");
  const info = {
    id: hash("container"),
    image: "sha256:" + hash("image"),
    host: flight.lab98,
    minimum: 1024,
  };
  const mesh = pass().mesh;
  const live = {
    startup: "current",
    revisions: Object.fromEntries(
      Object.entries(commits).map(([key, revision]) => [
        key,
        { revision, branch: "main", dirty: false },
      ]),
    ),
    inventory: {
      inventory_epoch: "epoch",
      revision: 7,
      total: 1,
      compressed_bytes: 42,
      invalid: 0,
    },
    levels: mesh.levels,
    hold: false,
    job: false,
    workers: { active: 0, waiting: 0 },
    paused: true,
    targets: [],
    discovery: false,
  };
  const snapshot = {
    summary: {
      namespace: "6dc74a0dea24f3b04e50e984402c821f",
      layout: "shortcode",
      meta: { epoch: "epoch", revision: 7 },
      total: 1,
      bytes: 42,
      pending: [],
      missing: [],
      unindexed: [],
      samples: [],
    },
    records: [{}],
  };
  const rows = [
    [
      "003",
      "57839136931f8ce1c1615ee7d25a7edd9cf9263dddb032499b4e309c1565f099",
      "095ead668c13a9f50d2c8745f2617a91c1a0bc90e570e93a89233df5b8b863ba",
      203484,
    ],
    [
      "023",
      "00c8be2ed7ea005604d8672caeee64303cee1edb8891c05e351bc09892abda13",
      "f8b296c379073e39f5666a037ca64fd1f2dbf38ea5727451c3ad00dbef2a66b1",
      202395,
    ],
  ].map(([code, raw_sha256, gzip_sha256, gzip_bytes]) => ({
    code,
    raw_sha256,
    gzip_sha256,
    gzip_bytes,
    header: "1f8b08000000000000ff",
    node: "22",
    zlib: "1",
  }));
  const report = {
    schema: 1,
    info,
    before: live,
    after: live,
    issues: [],
    qualification: {
      host: info.host,
      image: info.image,
      reference: false,
      passed: true,
      fixture_sha256:
        "1a4564b7111b2c15797b072f5d996f92af5e1ba09ba2eff9f6529f7d01fbad33",
      runs: [
        { passed: true, rows },
        { passed: true, rows },
      ],
    },
    state: {
      epoch: "epoch",
      revision: 7,
      integrity: ["ok"],
      server: "member",
      group: "group",
      index_sha256: hash("index"),
      levels: live.levels,
      operation: false,
      running: 0,
      targets: { paused: true, targets: [] },
      settings: [],
      outbox: [],
      roots: [...mesh.codes].reverse(),
      indexed: { 3: mesh.codes.length },
      storage: {
        "tiles/meshes": { free: 1e11 },
        index: { bytes: 1 },
        configuration: { bytes: 1 },
      },
      meshMetadata: 0,
    },
  };
  const sources = {
    codes: mesh.codes,
    missing: roots.filter((c) => !mesh.codes.includes(c)),
    frozen: live,
    windows: hash("windows"),
  };
  const put = (name = "m3-current", edit = () => {}) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    const data = structuredClone({ report, sources, snapshot });
    edit(data);
    const bytes = JSON.stringify(data.snapshot);
    fs.writeFileSync(path.join(dir, "audit.json"), bytes);
    data.report.audit_sha256 = hash(bytes);
    write(path.join(dir, "survey.json"), data.report);
    write(path.join(dir, "sources.json"), data.sources);
    return dir;
  };
  const tools = {
    ...prepare,
    live: async () => live,
    installation: () => info,
  };
  const probe = (name = null, expected = commits) =>
    inspectSurvey(root, name, mesh, info, live, expected, tools, m3);
  return { root, tmp, put, probe, tools, mesh, live, info };
}
test("standalone inspection finds one matching M3 freeze, skips incomplete and stale attempts and writes nothing", async (t) => {
  const { tmp, put, probe } = surveyFixture(t);
  assert.deepEqual(await probe(), {
    survey: "absent",
    freeze: "not-configured",
    windows: null,
  });
  fs.mkdirSync(path.join(tmp, "m3-interrupted"), { recursive: true });
  put("other");
  put("m3-zzz", ({ report }) => (report.before.startup = "old"));
  assert.equal((await probe()).survey, "stale");
  const dir = put();
  const hashes = () =>
    fs.readdirSync(dir).map((f) => hash(fs.readFileSync(path.join(dir, f))));
  const before = hashes();
  const answer = await probe();
  assert.deepEqual(answer, {
    survey: "discovered",
    freeze: "ok",
    windows: hash("windows"),
  });
  assert.deepEqual(hashes(), before);
  assert.deepEqual(fs.readdirSync(tmp).sort(), [
    "m3-current",
    "m3-interrupted",
    "m3-zzz",
    "other",
  ]);
  const r = pass();
  Object.assign(r.mesh, answer);
  assert.equal(validate(r).mesh.survey, "discovered");
  assert.throws(() =>
    validate({ ...r, mesh: { ...r.mesh, survey: "m3-current" } }),
  );
  assert.throws(() => validate({ ...r, mesh: { ...r.mesh, paused: false } }));
  assert.throws(() => validate({ ...r, mesh: { ...r.mesh, windows: null } }));
});
test("paired reports only confirm matching verified window digests and never disclose the local selection", async (t) => {
  const f = surveyFixture(t);
  f.put("m3-local-private");
  const { poll, run, finish, call } = setup(t, f.root);
  poll("lab98");
  poll("lab182");
  const compare = async (second) => {
    const { id } = run();
    for (const host of ["lab98", "lab182"]) {
      const r = pass();
      Object.assign(
        r.mesh,
        await f.probe(host === "lab98" ? null : "m3-local-private"),
      );
      if (host === "lab182") Object.assign(r.mesh, second);
      finish(host, poll(host), r);
    }
    const report = call("operator", "results", { id });
    assert.ok(!JSON.stringify(report).includes("m3-local-private"));
    return report;
  };
  const verified = await compare({});
  assert.ok(verified.ok && verified.evidence.matchingFrozenWindows);
  for (const change of [
    { windows: hash("different") },
    { survey: "absent", windows: null, freeze: "not-configured" },
    { survey: "invalid", windows: null, freeze: "mismatch" },
    { codes: ["010"] },
  ]) {
    const report = await compare(change);
    assert.ok(!report.ok && !report.evidence.matchingFrozenWindows);
  }
});

test("multiple current surveys block discovery, and explicit selection never falls back", async (t) => {
  const { put, probe } = surveyFixture(t);
  put();
  put("m3-duplicate");
  assert.deepEqual(await probe(), {
    survey: "ambiguous",
    freeze: "mismatch",
    windows: null,
  });
  assert.equal((await probe("m3-current")).survey, "configured");
  put("m3-duplicate", ({ sources }) => (sources.windows = hash("other")));
  assert.equal((await probe()).survey, "ambiguous");
  for (const name of ["m3-missing", "../m3-current", "m3-current/.."]) {
    assert.equal((await probe(name)).survey, "invalid");
  }
  put("m3-duplicate", ({ report }) => (report.info.id = "different"));
  assert.equal((await probe("m3-duplicate")).survey, "stale");
  assert.equal((await probe()).survey, "discovered");
});
test("survey verification recomputes audit issues, matches deployed commits and rejects invalid evidence", async (t) => {
  const { put, probe, mesh } = surveyFixture(t);
  for (const edit of [
    ({ report }) => (report.qualification.passed = false),
    ({ report }) => report.state.outbox.push({ leases: 1 }),
    ({ report }) => (report.state.levels = [10]),
    ({ report }) => (report.state.roots = ["010"]),
    ({ report }) => (report.state.indexed[3] = 3),
    ({ snapshot }) => snapshot.summary.missing.push("010"),
    ({ snapshot }) => (snapshot.summary.meta.epoch = "other"),
    ({ sources }) => (sources.codes = ["010"]),
    ({ sources }) => (sources.missing = []),
    ({ sources }) => (sources.windows = "bad"),
    ({ sources }) => (sources.frozen = {}),
    ({ report }) => (report.after = {}),
  ]) {
    put("m3-current", edit);
    const result = await probe();
    assert.equal(result.freeze, "mismatch", String(edit));
    assert.equal(result.windows, null);
  }
  const dir = put();
  assert.equal(
    (await probe(null, { ...commits, fracto: "a".repeat(40) })).survey,
    "invalid",
  );
  for (const field of [
    { idle: false },
    { paused: false },
    { sharing: "unavailable" },
  ]) {
    const original = { ...mesh };
    Object.assign(mesh, field);
    assert.equal((await probe()).freeze, "mismatch");
    Object.assign(mesh, original);
  }
  fs.appendFileSync(path.join(dir, "audit.json"), " ");
  assert.equal((await probe()).survey, "invalid");
  fs.writeFileSync(path.join(dir, "sources.json"), "bad");
  assert.equal((await probe()).survey, "invalid");
});
test("discovery fails closed on linked directories, excessive scans and evidence changes", async (t) => {
  const { tmp, put, probe, tools, live } = surveyFixture(t);
  const dir = put();
  tools.live = async () => ({ ...live, startup: "restarted" });
  assert.equal((await probe()).survey, "changed");
  tools.live = async () => {
    put("m3-current", ({ sources }) => (sources.windows = hash("new")));
    return live;
  };
  assert.equal((await probe()).survey, "changed");
  const audit = path.join(dir, "audit.json");
  fs.truncateSync(audit, 256 * 1024 * 1024 + 1);
  assert.equal((await probe()).survey, "limit");
  put();
  const link = path.join(tmp, "m3-linked");
  fs.symlinkSync(dir, link, "junction");
  assert.equal((await probe()).survey, "invalid");
  assert.equal((await probe("m3-linked")).survey, "invalid");
  fs.unlinkSync(link);
  for (let i = 0; i < 64; i++) fs.mkdirSync(path.join(tmp, "m3-" + i));
  assert.equal((await probe()).survey, "limit");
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
test("listener terminal colors each exchange and collapses routine polls across peers", () => {
  const lines = [];
  const write = line => lines.push(line);
  const log = listenerConsole({ color: true, write, error: write });
  const poll = peer => log.exchange("IN " + peer + " poll", "idle ok 4ms", "ok", true);
  poll("lab98");
  poll("lab182");
  poll("lab98");
  poll("lab182");
  assert.deepEqual(lines, [
    "\x1b[94mIN lab98 poll\x1b[0m \x1b[92midle ok 4ms\x1b[0m",
    "\x1b[97mpolling in progress\x1b[0m",
  ]);
  log.exchange("IN operator plan", "blocked 1ms", "warning", false);
  assert.equal(lines.at(-1), "\x1b[94mIN operator plan\x1b[0m \x1b[38;5;208mblocked 1ms\x1b[0m");
  poll("lab98");
  poll("lab182");
  log.error("Retrying");
  assert.equal(lines.at(-1), "\x1b[91mRetrying\x1b[0m");
  poll("lab98");
  assert.equal(lines.at(-1), lines[0]);
  assert.equal(lines.length, 7);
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
  const inbound = [],
    outbound = [];
  const terminal = (lines) => listenerConsole({
    color: false,
    write: (line) => lines.push(line),
  });
  const server = coordinator(control, terminal(inbound));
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
  const send = client(node, "agent", terminal(outbound)),
    op = client(control);
  assert.deepEqual(await send("probe", { version, release }), {
    id,
    authenticated: true,
  });
  assert.equal((await op("hosts")).hosts.find((h) => h.id === id).online, false);
  await send("poll", heartbeat);
  assert.equal(inbound.length, 3);
  assert.equal(outbound.length, 2);
  assert.match(inbound.at(-1), /Z IN fixture 127\.0\.0\.2 poll idle ok \d+ms$/);
  assert.match(outbound.at(-1), /Z OUT coordinator 127\.0\.0\.1 poll idle ok \d+ms$/);
  await send("poll", { ...heartbeat, busy: true });
  await send("poll", heartbeat);
  assert.equal(inbound.length, 4);
  assert.equal(outbound.length, 3);
  for (const lines of [inbound, outbound])
    assert.equal(lines.at(-1), "polling in progress");
  await assert.rejects(send("secret", { key: "private\npayload" }));
  assert.match(inbound.at(-1), /request denied \d+ms$/);
  assert.match(outbound.at(-1), /request denied \d+ms$/);
  assert.deepEqual(
    await client(node, "agent", () => {
      throw Error("console unavailable");
    })("poll", heartbeat),
    {},
  );
  const colors = [];
  const colored = listenerConsole({ color: true, write: line => colors.push(line) });
  const status = client(control, "operator", colored);
  await status("plan", { operation: "mesh.check", group: "flight" });
  assert.match(colors.at(-1), /\x1b\[38;5;208mblocked \d+ms\x1b\[0m$/);
  const checkPoll = client(node, "agent", colored);
  await checkPoll("poll", heartbeat);
  await checkPoll("poll", heartbeat);
  await assert.rejects(checkPoll("poll", { ...heartbeat, busy: "invalid" }));
  assert.match(colors.at(-1), /\x1b\[91mdenied \d+ms\x1b\[0m$/);
  await checkPoll("poll", heartbeat);
  assert.match(colors.at(-1), /\x1b\[92midle ok \d+ms\x1b\[0m$/);
  assert.equal((await cli(control, ["hosts", "--observer"])).hosts.length, 3);
  const spec = {
    operation: "host.inspect",
    group: "lab",
    id: randomUUID(),
    release,
  };
  await assert.rejects(client(control, "observer")("run", spec));
  await op("run", spec);
  // A busy heartbeat must not hide the job returned by the following poll.
  await send("poll", { ...heartbeat, busy: true });
  await send("poll", { ...heartbeat, busy: true });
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
  for (const lines of [inbound, outbound]) {
    const short = "#" + spec.id.slice(0, 8);
    assert.equal(
      lines.filter((line) => line.includes("poll -> host.inspect " + short)).length,
      1,
    );
    assert.equal(
      lines.filter((line) => line.includes("finish " + short + " accepted")).length,
      2,
    );
    for (const line of lines)
      assert.doesNotMatch(line, /[\r\n\x1b]|secret|private|payload|[0-9a-f]{32}/);
  }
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

async function pairingFixture(t, host = "127.0.0.1", ip = "127.0.0.2") {
  const root = fixture(t);
  const [home, issuer, node, other] = [
    "coordinator",
    "issuer",
    "agent",
    "other",
  ].map((name) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    return dir;
  });
  const id = "spare";
  const tmp = https.createServer();
  tmp.listen(0, host);
  await once(tmp, "listening");
  const port = tmp.address().port;
  await new Promise((resolve) => tmp.close(resolve));
  initialize(home, issuer, host, port, catalog);
  for (const dir of [home, node, other])
    fs.writeFileSync(path.join(dir, "HOLD"), "");
  const profile = pairingProfile(home, { [id]: ip }, bundleVersion);
  let pairing, server;
  t.cleanup = async () => {
    if (pairing) {
      pairing.close();
      await pairing.done;
    }
    if (server) await new Promise((resolve) => server.close(resolve));
  };
  const open = async (confirm, opts = {}) =>
    (pairing = await openPairing(home, issuer, profile, confirm, {
      port: 0,
      ...opts,
    }));
  const start = async () => {
    server = coordinator(home);
    server.listen(port, host);
    await once(server, "listening");
  };
  const join = (display = () => {}, dir = node, trust = profile) =>
    pairAgent(dir, trust, id, ip, display, pairing.port);
  return {
    root,
    home,
    node,
    other,
    issuer,
    ip,
    id,
    profile,
    open,
    join,
    start,
  };
}
test("E1-E4 pairing uses one matching code, no copied secrets, a real authenticated heartbeat and no replacement", async (t) => {
  const f = await pairingFixture(t);
  await f.start();
  let code,
    approvals = 0;
  const w = await f.open((d) => {
    approvals++;
    return d.code === code && d.id === f.id && d.ip === f.ip;
  });
  await f.join((d) => {
    code = d.code;
  });
  assert.match(code, /^\d{4}-\d{4}$/);
  assert.equal(fs.existsSync(path.join(f.node, "ca.key")), false);
  assert.equal(policy(f.node).catalog.release, release);
  const send = client(f.node, "agent");
  assert.equal((await send("probe", { version, release })).authenticated, true);
  await send("poll", heartbeat);
  const status = await client(f.home, "observer")("hosts");
  assert.equal(status.hold, "read-only");
  assert.ok(status.hosts.find((h) => h.id === f.id).online);
  await assert.rejects(f.join());
  await assert.rejects(f.join(() => {}, f.other));
  revoke(f.home, f.id);
  await assert.rejects(f.join(() => {}, f.other));
  assert.equal(approvals, 1);
  w.close();
  assert.deepEqual(await w.done, [f.id]);
  await assert.rejects(f.join(() => {}, f.other));
  assert.ok(
    !fs
      .readFileSync(path.join(f.home, "pairing-audit.jsonl"), "utf8")
      .includes(code),
  );
});

test("E1 rejects mismatched pins, non-members, stale profiles and expired consent", async (t) => {
  const f = await pairingFixture(t);
  assert.throws(() => pairingProfile(f.home, { lab98: f.ip }, bundleVersion));
  assert.throws(() =>
    pairingProfile(f.home, { spare: f.ip, other: f.ip }, bundleVersion),
  );
  await assert.rejects(
    openPairing(
      f.home,
      f.issuer,
      { ...f.profile, server: hash("stale") },
      () => true,
    ),
  );
  let prompted = false,
    aborted = false;
  const w = await f.open(
    async (_, signal) => {
      prompted = true;
      await once(signal, "abort");
      aborted = true;
      return true;
    },
    { duration: 1800 },
  );
  await assert.rejects(
    f.join(assert.fail, f.node, { ...f.profile, server: hash("wrong") }),
    /wrong-coordinator/,
  );
  await assert.rejects(
    pairAgent(f.node, f.profile, f.id, "127.0.0.3", assert.fail, w.port),
    /host-not-allowed/,
  );
  assert.equal(prompted, false);
  await assert.rejects(f.join());
  assert.deepEqual(await w.done, []);
  assert.ok(prompted && aborted, JSON.stringify({ prompted, aborted }));
  assert.deepEqual(jsonFile(f.home, "registry").agents, {});
  assert.deepEqual(fs.readdirSync(f.node), ["HOLD"]);
});
test("E1 denies a TLS client outside the roster and stops after five attempts without leaking credentials", async (t) => {
  const f = await pairingFixture(t);
  const log = [];
  let prompts = 0;
  const w = await f.open(
    () => {
      prompts++;
      return false;
    },
    { log: (e) => log.push(e.action) },
  );
  const wrong = { ...f.profile, members: { other: "127.0.0.3" } };
  await assert.rejects(
    pairAgent(f.node, wrong, "other", "127.0.0.3", assert.fail, w.port),
  );
  const codes = [];
  for (let i = 0; i < 6; i++)
    await assert.rejects(f.join((d) => codes.push(d.code)));
  assert.equal(prompts, 5);
  assert.equal(codes.length, 5);
  w.close();
  await w.done;
  assert.ok(
    log.includes("quota-exhausted") && log.includes("outside-roster"),
    JSON.stringify(log),
  );
  assert.deepEqual(jsonFile(f.home, "registry").agents, {});
  assert.deepEqual(fs.readdirSync(f.node), ["HOLD"]);
});
test("E1 network input cannot issue arbitrary commands or introduce another identity during review", async (t) => {
  const f = await pairingFixture(t);
  let count = 0;
  const w = await f.open(() => {
    count++;
    const file = path.join(f.home, "registry.json");
    const r = read(file);
    r.agents[f.id] = { enabled: false, ip: f.ip, cert: hash("previous") };
    write(file, r);
    return true;
  });
  for (const raw of [
    JSON.stringify({ action: "approve", id: "spare" }),
    "x".repeat(2049),
  ]) {
    const s = tls.connect({
      host: f.profile.endpoint.ip,
      port: w.port,
      localAddress: f.ip,
      ca: f.profile.ca,
    });
    await once(s, "data");
    s.write(raw + "\n");
    await once(s, "close").catch((e) => assert.equal(e.code, "ECONNRESET"));
  }
  assert.equal(count, 0);
  await assert.rejects(f.join());
  assert.equal(count, 1);
  assert.equal(jsonFile(f.home, "registry").agents[f.id].enabled, false);
  assert.deepEqual(fs.readdirSync(f.issuer).sort(), ["ca.crt", "ca.key"]);
});
test(
  "E2-E4 Windows package creation, automatic identity, agent sign-in and limited task startup in a disposable profile",
  { skip: process.platform !== "win32" },
  async (t) => {
    const f = await pairingFixture(t, "127.0.0.2", "127.0.0.1");
    await f.start();
    // PowerShell resolves the agent from PATH independently of the coordinator.
    const agentVersion = execFileSync(
      "node.exe",
      ["-p", "process.versions.node"],
      { encoding: "utf8" },
    ).trim();
    const w = await f.open(
      (d) => d.id === "spare" && d.ip === f.ip && d.node === agentVersion,
    );
    const tools = path.join(f.root, "source tools"),
      pkg = path.join(f.root, "extracted");
    fs.cpSync(path.resolve("deploy/lab-host"), tools, { recursive: true });
    write(path.join(tools, "catalog.json"), catalog);
    fs.writeFileSync(path.join(tools, "forbidden.key"), "never include");
    const script = path.join(f.root, "install-test.ps1");
    fs.writeFileSync(
      script,
      String.raw`
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$root=$PSScriptRoot
$env:LOCALAPPDATA="$root\operator"
New-Item -ItemType Directory -Path $env:LOCALAPPDATA | Out-Null
$ctl="$env:LOCALAPPDATA\FractoLabH1"
New-Item -ItemType Directory -Path $ctl | Out-Null
foreach($name in 'HOLD','policy.json','registry.json','server.crt'){ Copy-Item "$root\coordinator\$name" $ctl }
& "$root\source tools\install.ps1" PairPackage -Members @{spare='127.0.0.1'} -OutputFile "$root\pair.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory("$root\pair.zip","$root\extracted")
if(Test-Path "$root\extracted\*.key"){throw 'Key leaked'}
`,
    );
    const ps = promisify(execFile);
    const run = () =>
      ps("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script], {
        windowsHide: true,
        timeout: 25000,
      });
    await run();
    assert.deepEqual(jsonFile(pkg, "pairing"), f.profile);
    // Never bind the lab port, inspect Docker or register a real per-user task.
    const file = path.join(pkg, "enroll.mjs");
    fs.writeFileSync(
      file,
      fs
        .readFileSync(file, "utf8")
        .replace(
          "const pairingPort = 9444;",
          "const pairingPort = " + w.port + ";",
        ),
    );
    fs.writeFileSync(
      path.join(pkg, "sync-node.ps1"),
      "param($Checkout)\nif (!$Checkout){throw 'Missing checkout'}",
    );
    fs.writeFileSync(
      script,
      String.raw`
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$env:LOCALAPPDATA="$PSScriptRoot\agent user"
New-Item -ItemType Directory -Path "$env:LOCALAPPDATA\checkout\.git" -Force | Out-Null
$global:started=$false
function Get-ScheduledTask {if($global:started){[pscustomobject]@{Actions=@($global:action);State='Running';Principal=@{UserId=$env:USERNAME;RunLevel='Limited';LogonType='Interactive'}}}}
function New-ScheduledTaskAction {param($Execute,$Argument,$WorkingDirectory) @{Execute=$Execute;Arguments=$Argument;WorkingDirectory=$WorkingDirectory}}
function New-ScheduledTaskPrincipal {param($RunLevel) if($RunLevel -ne 'Limited'){throw 'Expected limited'}; 'limited'}
function New-ScheduledTaskTrigger {'logon'}
function New-ScheduledTaskSettingsSet {'limits'}
function Register-ScheduledTask {param($Action) if($Action.Arguments -notmatch ' agent$'){throw 'Wrong role'};$global:action=$Action}
function Start-ScheduledTask {$global:started=$true}
function Start-Sleep {}
& "$PSScriptRoot\extracted\install.ps1" Enroll -Checkout "$env:LOCALAPPDATA\checkout" -Context fixture
if (!$global:started){throw 'Agent was not started'}
`,
    );
    for (const target of [script, path.join(pkg, "install.ps1")]) {
      const mock = fs
        .readFileSync(target, "utf8")
        .replace(
          /(Get|Start|Register|New)-ScheduledTask/g,
          "$1-FixtureScheduledTask",
        );
      fs.writeFileSync(target, mock);
    }
    const { stdout } = await run();
    assert.match(stdout, /Pairing code \d{4}-\d{4}/);
    assert.match(stdout, /Running agent/);
    const agentDir = path.join(f.root, "agent user", "FractoLabH1");
    assert.equal(jsonFile(agentDir, "identity").id, "spare");
    assert.ok(fs.existsSync(path.join(agentDir, "HOLD")));
    assert.equal(fs.existsSync(path.join(agentDir, "maintenance.json")), false);
    await assert.rejects(run(), /existing-enrollment/);
  },
);

test("E3 simultaneous agents receive only their own decision, with one prompt at a time", async (t) => {
  const f = await pairingFixture(t);
  f.profile.members.second = "127.0.0.3";
  const displays = new Map(),
    seen = [];
  let active = 0,
    maxActive = 0;
  const w = await f.open(async (d) => {
    maxActive = Math.max(maxActive, ++active);
    seen.push([d.id, d.code]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    active--;
    return d.id === "second" && d.code === displays.get(d.id);
  });
  const display = (d) => displays.set(d.id, d.code);
  const results = await Promise.allSettled([
    f.join(display),
    pairAgent(
      f.other,
      f.profile,
      "second",
      f.profile.members.second,
      display,
      w.port,
    ),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    ["rejected", "fulfilled"],
  );
  assert.equal(maxActive, 1);
  assert.equal(seen.length, 2);
  for (const [id, code] of seen) assert.equal(displays.get(id), code);
  assert.deepEqual(Object.keys(jsonFile(f.home, "registry").agents), [
    "second",
  ]);
  assert.deepEqual(fs.readdirSync(f.node), ["HOLD"]);
  assert.equal(jsonFile(f.other, "identity").id, "second");
});

test("E3 rechecks the local hold before issuance and rejects a consent after disconnection", async (t) => {
  const f = await pairingFixture(t);
  const hold = path.join(f.home, "HOLD");
  let attempts = 0;
  const w = await f.open(async () => {
    if (++attempts === 1) fs.unlinkSync(hold);
    else w.close();
    return true;
  });
  await assert.rejects(f.join());
  fs.writeFileSync(hold, "");
  await assert.rejects(f.join());
  assert.deepEqual(await w.done, []);
  assert.equal(attempts, 2);
  assert.deepEqual(jsonFile(f.home, "registry").agents, {});
});

test("E1 replaying a signed request on a new TLS session cannot trigger another prompt", async (t) => {
  const f = await pairingFixture(t);
  let calls = 0;
  const w = await f.open(() => {
    calls++;
    return false;
  });
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  let packet;
  for (let i = 0; i < 2; i++) {
    const s = tls.connect({
      host: f.profile.endpoint.ip,
      port: w.port,
      localAddress: f.ip,
      ca: f.profile.ca,
    });
    const [hello] = await once(s, "data");
    const { challenge, until } = JSON.parse(hello);
    if (!packet) {
      const invite = {
        id: f.id,
        ip: f.ip,
        nonce: randomUUID(),
        expires: until,
        challenge,
        pub: publicKey.export({ type: "spki", format: "pem" }),
        host: "test-spare",
        node: process.versions.node,
        bundle: bundleVersion,
        release,
      };
      packet = {
        invite,
        signature: sign(
          "sha256",
          Buffer.from(JSON.stringify(invite)),
          privateKey,
        ).toString("base64"),
      };
    }
    s.write(JSON.stringify(packet) + "\n");
    await once(s, "close").catch((e) => assert.equal(e.code, "ECONNRESET"));
  }
  assert.equal(calls, 1);
  assert.deepEqual(jsonFile(f.home, "registry").agents, {});
});
