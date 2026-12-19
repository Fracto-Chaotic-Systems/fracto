import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  repos,
  flight,
  marker,
  version,
  hash,
  write,
  read,
  pin,
  operations,
  workflows,
  scripts,
} from "../deploy/lab-host/common.mjs";
import {
  initialize,
  request,
  approve,
  accept,
} from "../deploy/lab-host/enroll.mjs";
import { runtimeClient } from "../deploy/lab-host/runtime-agent.mjs";
import { empty } from "../deploy/lab-host/inspect.mjs";
import { Journal } from "../deploy/lab-host/jobs.mjs";
import {
  releaseEvent,
  verifiedEvent,
  manifestId,
  helperVersion,
  seal,
  validateApproval,
  dispatchPermit,
} from "../deploy/lab-host/runtime.mjs";
import { buildPins, deliverEvent } from "../scripts/runtime_release.js";
function keys() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 3072,
  });
  return {
    pub: publicKey.export({ format: "jwk" }),
    key: privateKey.export({ format: "pem", type: "pkcs8" }),
  };
}
const pub = keys(),
  app = keys(),
  dispatch = keys();
test("H3 rejects a different Node selected inside the npm gate", () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, ["scripts/check_syntax.js"], {
        env: { ...process.env, FRACTO_EXPECT_GATE_NODE: "0.0.0" },
        stdio: "pipe",
      }),
    /Node selected by npm differs/,
  );
});
const commits = Object.fromEntries(repos.map((n) => [n, hash(n).slice(0, 40)])),
  release = marker(commits);
const node = "22.24.0",
  before = "22.19.0",
  image = "sha256:" + hash("installed");
const spec = {
  node,
  agent: version,
  helper: helperVersion,
  build: "node:" + node + "-bookworm@sha256:" + hash("build"),
  runtime: "node:" + node + "-bookworm-slim@sha256:" + hash("runtime"),
  msi: { arch: "x64", publisher: "OpenJS Foundation", sha256: hash("msi") },
};
const event = releaseEvent(commits, spec, pub.key, node),
  manifest = manifestId(event);
test("H3 enrolled agent hands off once and forwards the acknowledgement only after fresh inspection", async (t) => {
  const f = setup(t);
  const dir = (n) => {
    const d = path.join(f.home, n);
    fs.mkdirSync(d);
    return d;
  };
  const home = dir("agent"),
    ca = dir("ca"),
    control = dir("controller");
  const req = path.join(home, "req"),
    grant = path.join(home, "grant");
  const { authority } = initialize(control, ca, "127.0.0.1", 9443, {
    commits,
    release,
    operations,
    workflows,
    version,
    scripts: Object.fromEntries(scripts.map((s) => [s, hash(s)])),
  });
  const { fingerprint } = request(home, "lab98", flight.lab98, req);
  approve(control, ca, req, fingerprint, grant);
  accept(home, grant, authority);
  const cert = pin(fs.readFileSync(path.join(home, "agent.crt")));
  f.plan.hosts[0].cert = cert;
  const ticket = { event, approval: seal(f.plan, app.key) };
  const file = (n) => path.join(f.home, n + ".json");
  write(file("runtime-trust"), { ...f.gate, cert });
  fs.writeFileSync(file("request"), "");
  let reads = 0;
  const reports = [];
  const connect = () =>
    runtimeClient(
      home,
      (action, b) => reports.push(b),
      f.sessions.lab98,
      async () => {
        reads++;
        return f.data.lab98;
      },
      f.home,
    );
  const original = connect();
  const send = (action) => original({ ticket, action });
  const hold = path.join(home, "HOLD");
  fs.writeFileSync(hold, "");
  await send("stage");
  assert.equal(reports.at(-1).evidence.state, "blocked");
  assert.equal(fs.statSync(file("request")).size, 0);
  fs.unlinkSync(hold);
  await send("stage");
  await send("stage");
  assert.equal(reads, 1);
  assert.equal(read(file("request")).phase, "stage");
  const status = (state) =>
    write(file("status"), {
      id: f.plan.id,
      evidence: {
        state,
        code: state === "staged" ? null : 0,
        beforeHash: hash("old"),
        rollbackCode: null,
      },
    });
  status("staged");
  await send("stage");
  assert.equal(reports.at(-1).evidence.state, "staged");
  await send("handoff");
  assert.equal(read(file("request")).phase, "apply");
  status("waiting");
  f.reconnect("lab98");
  const fresh = connect();
  await fresh({ ticket, action: "handoff" });
  assert.equal(reports.at(-1).result.runtime.agentNode, node);
  await fresh({ ticket, action: "ack" });
  assert.equal(read(file("request")).phase, "ack");
  status("complete");
  await fresh({ ticket, action: "ack" });
  assert.equal(reports.at(-1).evidence.state, "complete");
});
import { confirmOperation } from "../deploy/lab-host/network.mjs";
const patchSigner = keys();
test("interactive patch confirmation is bound to the release and cannot authorize a minor change", async (t) => {
  const f = setup(t);
  const gate = {
    ...f.gate,
    patchApprover: patchSigner.pub,
    dispatch: dispatch.pub,
  };
  write(path.join(f.home, "runtime-trust.json"), gate);
  fs.writeFileSync(path.join(f.home, "patch.key"), patchSigner.key);
  const target = "22.24.1";
  const packet = releaseEvent(
    commits,
    {
      ...spec,
      node: target,
      build: spec.build.replace(node, target),
      runtime: spec.runtime.replace(node, target),
    },
    pub.key,
    target,
  );
  const plan = {
    ...f.plan,
    manifest: manifestId(packet),
    hosts: f.plan.hosts.map((h) => ({ ...h, before: node })),
  };
  const run = (confirm) =>
    confirmOperation(
      f.home,
      "runtime.update",
      { plan, event: packet },
      confirm,
      { release, commits },
    );
  await assert.rejects(
    run(() => ""),
    /confirmation-required/,
  );
  const ticket = await run((details) => {
    assert.equal(details.target, target);
    return details.review;
  });
  const verify = (b, policy = gate) =>
    validateApproval(b, policy, commits, Date.now());
  assert.deepEqual(verify(ticket).plan, plan);
  assert.throws(() => verify(ticket, { ...gate, patchApprover: dispatch.pub }));
  assert.throws(() => verify(ticket, { ...gate, freeze: true }));
  assert.throws(() => verify({ ...ticket, patch: false }));
  assert.throws(
    () =>
      verify({
        ...ticket,
        approval: seal({ ...plan, hosts: f.plan.hosts }, patchSigner.key),
      }),
    /patch-only/,
  );
  assert.throws(() => verify({ ...ticket, approval: seal(plan, app.key) }));
});
function setup(t, change = () => {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-runtime-"));
  let now = Date.now();
  const gate = {
    publisher: pub.pub,
    approver: app.pub,
    release,
    until: now + 7200000,
    freeze: false,
    host: "lab98",
    cert: hash("lab98"),
    pairs: [
      {
        before,
        target: node,
        sha256: hash("old"),
        targetHash: spec.msi.sha256,
        recovery: "verified-target-removal",
        tested: true,
      },
    ],
  };
  const open = () =>
    new Journal(
      path.join(home, "state.db"),
      { commits, release },
      () => now,
      undefined,
      () => {
        assert.equal(gate.freeze, false);
        return gate;
      },
    );
  let j = open();
  t.after(() => {
    j.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const ids = Object.keys(flight),
    agents = Object.fromEntries(
      ids.map((h) => [h, { cert: hash(h), ip: flight[h], enabled: true }]),
    );
  const call = (actor, action, b) => j.dispatch(actor, { agents }, action, b);
  const sessions = Object.fromEntries(ids.map((h) => [h, randomUUID()]));
  const data = Object.fromEntries(
    ids.map((h) => {
      const r = {
        ...empty("ok"),
        running: commits,
        local: commits,
        remote: commits,
        mode: "managed",
        runtime: {
          imageNode: node,
          agentNode: before,
          windowsNode: before,
          record: image,
          running: image,
          manifest,
          helper: helperVersion,
          hold: false,
          session: sessions[h],
        },
      };
      for (const name of [
        "clean",
        "deployment",
        "image",
        "engine",
        "ready",
        "git",
        "context",
        "marker",
      ])
        r[name] = "ok";
      change(r, h);
      return [h, r];
    }),
  );
  const poll = (h) =>
    call(h, "poll", {
      release,
      version,
      engine: "ok",
      busy: false,
      boot: hash(h),
      session: sessions[h],
      agentNode: data[h].runtime.agentNode,
    });
  ids.forEach(poll);
  const inspection = randomUUID();
  call("operator", "run", {
    group: "lab",
    operation: "host.inspect",
    id: inspection,
    release,
  });
  for (const h of ids) {
    const { job } = poll(h);
    call(h, "finish", { id: inspection, lease: job.lease, result: data[h] });
  }
  const draft = () => call("operator", "runtimeplan", { inspection, event });
  const { plan } = draft();
  const ticket = { event, approval: seal(plan, app.key) };
  const start = (b = ticket) =>
    call("operator", "runtimestart", { inspection, ticket: b });
  const status = () => call("observer", "status", { id: plan.id });
  const record = (h, phase, state, result = null, code = null) =>
    call(h, "runtime", {
      id: plan.id,
      phase,
      session: sessions[h],
      evidence: { state, beforeHash: hash("old"), code, rollbackCode: null },
      result,
    });
  const stage = () => {
    for (const h of ids) {
      assert.equal(poll(h).runtime.action, "stage");
      record(h, "stage", "staged");
    }
  };
  function reconnect(h) {
    sessions[h] = randomUUID();
    Object.assign(data[h].runtime, {
      session: sessions[h],
      windowsNode: node,
      agentNode: node,
    });
    poll(h);
  }
  return {
    home,
    gate,
    draft,
    plan,
    ticket,
    start,
    status,
    record,
    poll,
    stage,
    reconnect,
    call,
    data,
    sessions,
    advance: (ms) => (now += ms),
    restart() {
      j.close();
      j = open();
    },
  };
}
test("H3 manifest binds exact gate, origins, commits, pinned bases and MSI", (t) => {
  const f = setup(t);
  assert.equal(verifiedEvent(event, pub.pub, commits).release, release);
  assert.throws(() => releaseEvent(commits, spec, pub.key, before));
  for (const patch of [
    { build: "node:22-bookworm" },
    { node: "24.1.0" },
    { msi: { ...spec.msi, publisher: "wrong" } },
  ])
    assert.throws(() =>
      releaseEvent(commits, { ...spec, ...patch }, pub.key, patch.node ?? node),
    );
  assert.throws(() => verifiedEvent(event, app.pub, commits));
  assert.throws(() =>
    verifiedEvent(event, pub.pub, { ...commits, fracto: "0".repeat(40) }),
  );
  assert.throws(() =>
    validateApproval(
      {
        ...f.ticket,
        event: releaseEvent(
          commits,
          { ...spec, build: spec.build.replace(hash("build"), hash("other")) },
          pub.key,
          node,
        ),
      },
      f.gate,
      commits,
      Date.now(),
    ),
  );
  write(path.join(f.home, "publisher.json"), pub.pub);
  deliverEvent(process.cwd(), f.home, event, pub.pub, commits);
  deliverEvent(process.cwd(), f.home, event, pub.pub, commits);
  assert.throws(() =>
    deliverEvent(
      process.cwd(),
      f.home,
      releaseEvent(commits, spec, pub.key, node, 1),
      pub.pub,
      commits,
    ),
  );
  assert.deepEqual(buildPins(commits, f.home), { spec, manifest });
});
test("H3 leaves a Windows 24 peer alone while staging only the older 22 agent", (t) => {
  const f = setup(t, (r, id) => {
    if (id === "lab182")
      Object.assign(r.runtime, {
        agentNode: "24.18.0",
        windowsNode: "24.18.0",
      });
  });
  const result = f.start();
  assert.equal(
    result.hosts.find((h) => h.host === "lab182").state,
    "compatible",
  );
  assert.deepEqual(f.poll("lab182"), {});
  assert.throws(
    () =>
      releaseEvent(commits, { ...spec, node: "24.18.0" }, pub.key, "24.18.0"),
    /unsupported-runtime/,
  );
});
test("H3 skips newer compatible Windows Node without a downgrade", (t) => {
  const f = setup(t, (r) =>
    Object.assign(r.runtime, { agentNode: "22.24.1", windowsNode: "22.24.1" }),
  );
  const result = f.start();
  assert.equal(result.ok, true);
  assert.ok(result.hosts.every((h) => h.state === "compatible"));
  assert.deepEqual(f.poll("lab98"), {});
});
test("H3 no-op on exact parity, no maintenance task dispatched", (t) => {
  const f = setup(t, (r) =>
    Object.assign(r.runtime, { agentNode: node, windowsNode: node }),
  );
  assert.equal(f.start().ok, true);
  assert.deepEqual(f.poll("lab98"), {});
});
test("H3 refuses holds, stale release evidence, other drift, missing helper and changed authorization", (t) => {
  for (const patch of [
    { hold: true },
    { imageNode: before },
    { manifest: null },
    { running: "sha256:" + hash("other") },
    { helper: null },
    { windowsNode: "24.0.0" },
  ]) {
    const f = setup(t, (r) => Object.assign(r.runtime, patch));
    assert.equal(f.draft().ok, false);
    assert.throws(() => f.start());
  }
  const f = setup(t, (r) => (r.clean = "mismatch"));
  assert.throws(() => f.start());
  const g = setup(t);
  assert.throws(() =>
    g.start({
      ...g.ticket,
      approval: seal({ ...g.plan, hosts: g.plan.hosts.slice(1) }, app.key),
    }),
  );
  assert.throws(() =>
    g.start({ ...g.ticket, approval: seal(g.plan, pub.key) }),
  );
  g.gate.freeze = true;
  assert.throws(() => g.start());
});
test("H3 group stages first, persists handoff and requires a fresh healthy session and final acknowledgement before advancing", (t) => {
  const f = setup(t);
  f.start();
  assert.equal(f.poll("lab98").runtime.action, "stage");
  f.record("lab98", "stage", "staged");
  assert.deepEqual(f.poll("lab98"), {});
  f.poll("lab182");
  f.record("lab182", "stage", "staged");
  assert.equal(f.poll("lab98").runtime.action, "handoff");
  f.restart();
  assert.equal(f.poll("lab98").runtime.action, "handoff");
  assert.throws(() => f.record("lab98", "handoff", "waiting", f.data.lab98, 0));
  for (const h of Object.keys(flight)) {
    assert.equal(f.poll(h).runtime.action, "handoff");
    f.reconnect(h);
    assert.throws(() =>
      f.record(h, "handoff", "waiting", { ...f.data[h], ready: "failed" }, 0),
    );
    f.record(h, "handoff", "waiting", f.data[h], 0);
    if (h === "lab98") assert.deepEqual(f.poll("lab182"), {});
    assert.equal(f.poll(h).runtime.action, "ack");
    f.record(h, "ack", "complete", null, 0);
  }
  assert.equal(f.status().ok, true);
  assert.equal(f.start().ok, true);
  assert.ok(!JSON.stringify(f.status()).includes("signature"));
});
test("H3 rollback, reboot request, lost coordinator, expiry and holds halt the group", (t) => {
  for (const state of [
    "rolled-back",
    "reboot",
    "uncertain",
    "blocked",
    "deadline",
    "freeze",
    "missed",
  ]) {
    const f = setup(t);
    f.start();
    f.stage();
    f.poll("lab98");
    if (state === "deadline") f.advance(3700000);
    else if (state === "missed") f.advance(901000);
    else if (state === "freeze") {
      f.gate.freeze = true;
      f.poll("lab98");
    } else
      f.record("lab98", "handoff", state, null, state === "reboot" ? 3010 : 1);
    f.restart();
    assert.equal(f.status().state, "blocked");
    assert.equal(f.poll("lab182").runtime, undefined);
  }
});
test(
  "H3 offline approver verifies reviewed plan, Windows helper verifies real signatures and rehearses fault recovery with fake MSI and tasks",
  { skip: process.platform !== "win32" },
  (t) => {
    const f = setup(t);
    const file = (n) => path.join(f.home, n);
    const patchBefore = "22.23.9",
      patchTarget = "22.23.10";
    const patchEvent = releaseEvent(
      commits,
      {
        ...spec,
        node: patchTarget,
        build: spec.build.replace(node, patchTarget),
        runtime: spec.runtime.replace(node, patchTarget),
      },
      pub.key,
      patchTarget,
    );
    write(file("runtime-trust.json"), {
      ...f.gate,
      dispatch: dispatch.pub,
      patchApprover: patchSigner.pub,
      pairs: [
        ...f.gate.pairs,
        { ...f.gate.pairs[0], before: patchBefore, target: patchTarget },
      ],
    });
    fs.writeFileSync(file("approval.key"), app.key);
    write(file("plan.json"), { plan: f.plan, event });
    const sign = (d) =>
      execFileSync(
        process.execPath,
        [
          "deploy/lab-host/runtime-sign.mjs",
          "approve",
          file("approval.key"),
          file("plan.json"),
          d,
          file("ticket.json"),
          file("runtime-trust.json"),
        ],
        { stdio: "pipe" },
      );
    assert.throws(() => sign(hash("wrong")));
    sign(hash(JSON.stringify(f.plan)));
    assert.deepEqual(read(file("ticket.json")), f.ticket);
    const time = Date.now(),
      session = f.sessions.lab98,
      renewed = randomUUID();
    const grant = (action, s = session) =>
      dispatchPermit(
        { ticket: f.ticket, action },
        "lab98",
        s,
        dispatch.key,
        time,
      );
    write(file("permits.json"), {
      stage: grant("stage"),
      apply: grant("handoff"),
      ack: grant("ack", renewed),
      renewed,
    });
    write(file("request.json"), {
      id: f.plan.id,
      phase: "stage",
      time,
      session,
      ticket: f.ticket,
      pid: 1,
      permit: grant("stage"),
    });
    for (const [name, packet, plan] of [
      ["minor", event, f.plan],
      [
        "patch",
        patchEvent,
        {
          ...f.plan,
          manifest: manifestId(patchEvent),
          hosts: f.plan.hosts.map((h) => ({
            ...h,
            before: h.host === "lab98" ? patchBefore : "24.12.0",
          })),
        },
      ],
    ]) {
      const ticket = {
        event: packet,
        patch: true,
        approval: seal(plan, patchSigner.key),
      };
      write(file(name + ".json"), {
        id: plan.id,
        phase: "stage",
        session,
        ticket,
        permit: dispatchPermit(
          { ticket, action: "stage" },
          "lab98",
          session,
          dispatch.key,
          time,
        ),
      });
    }
    const coupled = {
      event,
      approval: seal(
        {
          ...f.plan,
          operation: "runtime.deploy",
          previous: { ...commits, fracto: "a".repeat(40) },
          cutover: hash("release approval"),
        },
        app.key,
      ),
    };
    write(file("deployment-request.json"), {
      id: f.plan.id,
      phase: "stage",
      time,
      session,
      ticket: coupled,
      pid: 1,
      permit: dispatchPermit(
        { ticket: coupled, action: "stage" },
        "lab98",
        session,
        dispatch.key,
        time,
      ),
      apply: dispatchPermit(
        { ticket: coupled, action: "handoff" },
        "lab98",
        session,
        dispatch.key,
        time,
      ),
    });
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        "test/fixtures/lab_runtime.ps1",
        f.home,
      ],
      { encoding: "utf8", timeout: 30000 },
    );
  },
);
