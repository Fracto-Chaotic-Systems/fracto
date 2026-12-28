import fs from "node:fs";
import { persistRun } from "./common.mjs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import {
  bounded,
  check,
  digest,
  exact,
  hash,
  localPath,
  policy,
  marker,
  uuid,
  flight,
  write,
} from "./common.mjs";
import {
  manifestId,
  needsUpgrade,
  seal,
  supportedImage,
  supportedWindows,
  unseal,
  verifiedEvent,
} from "./runtime.mjs";
import {
  listenerOnly,
  pinsAt,
  maintenanceOpen,
  bundleVersion,
  contract,
  current,
  installed,
} from "./listener.mjs";

export const image = (x) =>
  typeof x === "string" && /^sha256:[a-f0-9]{64}$/.test(x);
export const hashOf = (x) => hash(JSON.stringify(x));
// One bounded, opt-in UTC window. Never infer authority from a publication.
export function maintenanceWindow(t, action, hosts, now = Date.now()) {
  const w = t.automation;
  check(
    t.freeze === false &&
      t.h3 === true &&
      t.h3a === true &&
      t.h4 === true &&
      ["schedule", "reboot", "automatic"].includes(action) &&
      w?.[action] === true &&
      w.group === "lab" &&
      same(w.hosts, hosts) &&
      Number.isSafeInteger(w.start) &&
      Number.isSafeInteger(w.end) &&
      w.end > w.start &&
      w.end <= t.until &&
      w.end > now,
    "automation-disabled",
  );
  return { group: w.group, start: w.start, end: w.end };
}
// Separate local opt-in. A held listener never inherits H4/H5 authority.
export const frozenScope = "preserve-paused-v1";
export function frozenPolicy(t, now = Date.now()) {
  exact(t, [
    "scope",
    "freeze",
    "h3",
    "h3a",
    "mode",
    "publisher",
    "approver",
    "release",
    "previous",
    "bundle",
    "until",
    "backup",
  ]);
  for (const key of [t.publisher, t.approver]) {
    exact(key, ["kty", "e", "n"]);
    check(
      key.kty === "RSA" &&
        key.e === "AQAB" &&
        typeof key.n === "string" &&
        key.n.length === 512,
    );
  }
  check(
    t.scope === frozenScope &&
      t.freeze === true &&
      t.h3 === true &&
      t.h3a === true &&
      t.mode === "coupled" &&
      t.publisher.n !== t.approver.n &&
      [t.release, t.previous, t.bundle, t.backup].every(digest) &&
      t.previous !== t.release &&
      Number.isSafeInteger(t.until) &&
      t.until > now &&
      t.until <= now + 4 * 3600000,
    "invalid-freeze-window",
  );
  return t;
}
function checkLocalScope(home, catalog, t, now) {
  const pins = pinsAt(home);
  check(
    listenerOnly(home, catalog.release) &&
      !fs.existsSync(path.join(home, "FREEZE-STOP")) &&
      !fs.existsSync(path.join(home, "mesh-only.json")) &&
      maintenanceOpen(home, catalog.release, now).scope === "listener-only" &&
      current(home) === t.bundle &&
      matchesFrozenBundle(installed(home, t.bundle), t) &&
      ![pins.publisher.n, pins.approver.n].includes(t.approver.n),
    "freeze-deployment-held",
  );
  return t;
}
function matchesFrozenBundle(meta, t) {
  return meta.version === bundleVersion && meta.release === t.release;
}
export function frozenTrust(home, catalog, now = Date.now()) {
  return checkLocalScope(
    home,
    catalog,
    frozenPolicy(bounded(localPath(home, "freeze-deployment.json")), now),
    now,
  );
}
export function releaseTrust(home, catalog, now = Date.now()) {
  if (
    fs.existsSync(path.join(home, "listener-keys.json")) &&
    listenerOnly(home, catalog.release)
  )
    return frozenTrust(home, catalog, now);
  const t = bounded(localPath(home, "deployment.json"));
  const w = maintenanceOpen(home, catalog.release, now);
  check(
    t.h3 === true &&
      t.h3a === true &&
      t.freeze === false &&
      t.until > now &&
      Number.isSafeInteger(t.until) &&
      t.publisher.n !== t.approver.n &&
      ["coupled", "independent"].includes(t.mode),
    "deployment-held",
  );
  return { ...t, until: Math.min(t.until, w.until) };
}
export function eventFor(packet, t) {
  return verifiedEvent(
    packet,
    t.publisher,
    unseal(packet, t.publisher).commits,
  );
}
export function checkReview(db) {
  exact(db, ["id", "pending", "schema", "review"]);
  check(
    digest(db.id) &&
      digest(db.schema) &&
      digest(db.review) &&
      Array.isArray(db.pending) &&
      db.pending.length <= 128 &&
      db.pending.every(
        (x) => typeof x === "string" && /^\d{3,}_[a-zA-Z0-9-]+\.sql$/.test(x),
      ),
    "invalid-migration-review",
  );
}
export function checkPrepared(value, event) {
  exact(value, ["image", "node", "db", "recovery", "config"]);
  check(
    image(value.image) &&
      value.node === event.spec.node &&
      digest(value.recovery) &&
      digest(value.config),
    "bad-prepared-image",
  );
  checkReview(value.db);
}
export function validateRelease(plan, event, t, manifest, now = Date.now()) {
  exact(plan, [
    ...(t.scope === frozenScope ? ["scope"] : []),
    "operation",
    "id",
    "release",
    "manifest",
    "previous",
    "expires",
    "hosts",
    "mode",
    "preparation",
    "upgradeNode",
    "recovery",
    "reconciles",
    ...(Object.hasOwn(plan, "window") ? ["window"] : []),
  ]);
  if (t.scope === frozenScope) {
    frozenPolicy(t, now);
    check(
      plan.scope === frozenScope &&
        plan.release === t.release &&
        marker(plan.previous) === t.previous &&
        plan.recovery.backup === t.backup &&
        !plan.upgradeNode &&
        !Object.hasOwn(plan, "window") &&
        same(
          plan.hosts.map((h) => h.id),
          Object.keys(flight),
        ) &&
        plan.hosts.every(
          (h) =>
            h.bundle === t.bundle &&
            h.node === event.spec.node &&
            (!h.prepared || h.prepared.db.pending.length === 0),
        ) &&
        Object.keys(plan.previous).every(
          (n) => n === "fracto" || plan.previous[n] === event.commits[n],
        ),
      "outside-freeze-scope",
    );
  }
  const prepare = plan.operation === "release.prepare";
  if (Object.hasOwn(plan, "window")) {
    const window = maintenanceWindow(
      t,
      "schedule",
      plan.hosts.map((h) => h.id),
      now,
    );
    check(
      !prepare &&
        same(plan.window, window) &&
        plan.expires > window.start &&
        plan.expires <= window.end,
      "wrong-cutover-window",
    );
  }
  check(
    (prepare || plan.operation === "release.update") &&
      plan.release === event.release &&
      plan.manifest === manifest &&
      uuid(plan.id) &&
      Number.isSafeInteger(plan.expires) &&
      plan.expires > now &&
      plan.expires <= Math.min(t.until, now + 4 * 3600000) &&
      t.mode === plan.mode &&
      (plan.reconciles === null || (prepare && uuid(plan.reconciles))) &&
      typeof plan.upgradeNode === "boolean" &&
      (prepare
        ? plan.preparation === null && !plan.upgradeNode
        : uuid(plan.preparation)),
    "invalid-release-plan",
  );
  marker(plan.previous);
  const proof = plan.recovery;
  exact(proof, ["release", "previous", "verified", "until", "hosts", "backup"]);
  check(
    proof.verified === true &&
      proof.release === plan.release &&
      proof.previous === marker(plan.previous) &&
      Number.isSafeInteger(proof.until) &&
      proof.until >= plan.expires &&
      digest(proof.backup) &&
      same(
        proof.hosts,
        plan.hosts.map((h) => h.id),
      ),
    "recovery-unavailable",
  );
  check(
    Array.isArray(plan.hosts) &&
      plan.hosts.length >= 2 &&
      plan.hosts.length <= 32 &&
      new Set(plan.hosts.map((h) => h.id)).size === plan.hosts.length &&
      Object.keys(flight).every((id) => plan.hosts.some((h) => h.id === id)),
  );
  const dbs = new Map();
  for (const h of plan.hosts) {
    exact(h, [
      "id",
      "cert",
      "session",
      "bundle",
      "before",
      "windows",
      "node",
      "mode",
      "prepared",
    ]);
    check(
      /^[a-z][a-z0-9-]{1,31}$/.test(h.id) &&
        digest(h.cert) &&
        uuid(h.session) &&
        digest(h.bundle) &&
        image(h.before) &&
        supportedWindows(h.windows) &&
        supportedImage(h.node) &&
        ["compose", "managed"].includes(h.mode),
    );
    if (prepare) {
      check(h.prepared === null);
      continue;
    }
    checkPrepared(h.prepared, event);
    check(h.prepared.recovery === hashOf(plan.recovery), "recovery-changed");
    const db = h.prepared.db;
    if (dbs.has(db.id))
      check(
        plan.mode === "coupled" && same(dbs.get(db.id), db),
        "shared-database-conflict",
      );
    dbs.set(db.id, db);
  }
  return plan;
}
export function nodePlan(plan, event) {
  const hosts = plan.hosts
    .filter((h) => plan.upgradeNode && needsUpgrade(h.windows, event.spec.node))
    .map((h) => ({
      host: h.id,
      cert: h.cert,
      session: h.session,
      before: h.windows,
      image: h.prepared.image,
    }));
  if (!hosts.length) return null;
  return {
    operation: "runtime.deploy",
    id: plan.id,
    release: event.release,
    manifest: plan.manifest,
    previous: plan.previous,
    cutover: hashOf(plan),
    expires: plan.expires,
    hosts,
    rollback: true,
  };
}
// The ticket selects a verifier, never a key supplied over the wire.
// Historical receipts remain readable after a maintenance window closes.
function releaseApproval(ticket, t) {
  const routine = ticket.routine === true;
  check(!routine || t.scope !== frozenScope, "independent-review-required");
  if (!routine) return unseal(ticket.approval, t.approver);
  const w = t.automation;
  check(
    w?.routine?.n &&
      ![
        t.publisher.n,
        t.approver.n,
        t.nodeApprover?.n,
        w.approver?.n,
        w.dispatch?.n,
      ].includes(w.routine.n),
    "separate-routine-key-required",
  );
  const plan = unseal(ticket.approval, w.routine);
  check(
    plan.upgradeNode === false &&
      ticket.nodeApproval === null &&
      !Object.hasOwn(plan, "window") &&
      plan.reconciles === null &&
      plan.hosts.every((h) =>
        plan.operation === "release.prepare"
          ? h.prepared === null
          : h.prepared.db.pending.length === 0,
      ),
    "independent-review-required",
  );
  return plan;
}
export function verifyRelease(ticket, t) {
  exact(ticket, [
    "event",
    "approval",
    "nodeApproval",
    ...(ticket.routine === true ? ["routine"] : []),
  ]);
  const event = eventFor(ticket.event, t);
  const plan = validateRelease(
    releaseApproval(ticket, t),
    event,
    t,
    manifestId(ticket.event),
  );
  if (ticket.routine) {
    const window = maintenanceWindow(
      t,
      "automatic",
      plan.hosts.map((h) => h.id),
    );
    check(
      window.start <= Date.now() &&
        plan.expires <= window.end &&
        event.release !== marker(plan.previous),
      "outside-automatic-window",
    );
  }
  const runtime = nodePlan(plan, event);
  if (runtime)
    check(
      t.nodeApprover.n !== t.approver.n &&
        t.nodeApprover.n !== t.publisher.n &&
        same(unseal(ticket.nodeApproval, t.nodeApprover), runtime),
      "invalid-node-approval",
    );
  else check(ticket.nodeApproval === null);
  return { plan, event };
}
export function signRelease(draft, t, key, nodeKey, routine = false) {
  const { plan, event } = draft;
  const target = eventFor(event, t);
  validateRelease(plan, target, t, manifestId(event));
  const node = nodePlan(plan, target);
  const ticket = {
    event,
    ...(routine ? { routine: true } : {}),
    approval: seal(plan, key),
    nodeApproval: node ? seal(node, nodeKey) : null,
  };
  verifyRelease(ticket, t);
  return ticket;
}
export function schedule(plan, event) {
  const list = [];
  const add = (phase, h) => list.push({ phase, host: h.id });
  const all = (phase) => plan.hosts.forEach((h) => add(phase, h));
  if (plan.operation === "release.prepare") {
    all("preflight");
    all("prepare");
    return list;
  }
  const runtime = nodePlan(plan, event);
  const changes = (h) => runtime?.hosts.some((x) => x.host === h.id);
  for (const h of plan.hosts) if (changes(h)) add("stage", h);
  all("validate");
  const dbs = new Set();
  function migrate(h) {
    const { db } = h.prepared;
    if (db.pending.length && !dbs.has(db.id)) {
      add("migrate", h);
      dbs.add(db.id);
    }
  }
  function start(h) {
    add("start", h);
    if (changes(h)) {
      add("handoff", h);
      add("ack", h);
    }
  }
  if (plan.mode === "coupled") {
    all("stop");
    plan.hosts.forEach(migrate);
    plan.hosts.forEach(start);
  } else
    for (const h of plan.hosts) {
      add("stop", h);
      migrate(h);
      start(h);
    }
  all("verify");
  return list;
}
export const isNodePhase = (phase) =>
  ["stage", "handoff", "ack"].includes(phase);
const view = (r) => ({
  id: r.plan.id,
  ...(r.plan.scope ? { scope: r.plan.scope } : {}),
  authority: r.ticket.routine === true ? "routine" : "independent",
  release: r.plan.release,
  operation: r.plan.operation,
  state: r.state,
  issue: r.issue,
  ok: ["succeeded", "prepared"].includes(r.state),
  done: !["running", "scheduled"].includes(r.state),
  window: r.plan.window,
  hosts: r.plan.hosts.map((h) => ({
    id: h.id,
    before: h.before,
    target: h.prepared?.image,
    steps: r.steps
      .filter((s) => s.host === h.id)
      .map(({ lease, ...step }) => step),
  })),
});
export class ReleaseJournal {
  constructor(
    db,
    home,
    catalog,
    coordinatorBundle = () => installed(home, current(home)),
  ) {
    Object.assign(this, { db, home, catalog, coordinatorBundle });
    db.exec(
      "CREATE TABLE IF NOT EXISTS deployments(id TEXT PRIMARY KEY,body TEXT)",
    );
  }
  gate() {
    return releaseTrust(this.home, this.catalog);
  }
  recoveryFile(scope) {
    return scope === frozenScope ? "freeze-recovery.json" : "recovery.json";
  }
  packet(id) {
    check(digest(id));
    return bounded(localPath(this.home, "releases", id + ".json"));
  }
  get(id) {
    const row = id
      ? this.db.prepare("SELECT body FROM deployments WHERE id=?").get(id)
      : this.db
          .prepare("SELECT body FROM deployments ORDER BY rowid DESC LIMIT 1")
          .get();
    if (!row) return;
    const r = JSON.parse(row.body);
    if (
      (["running", "scheduled"].includes(r.state) ||
        (r.state === "prepared" &&
          this.db
            .prepare("SELECT id FROM deployments ORDER BY rowid DESC LIMIT 1")
            .get()?.id === r.plan.id)) &&
      r.plan.expires <= Date.now()
    )
      this.block(r, "expired");
    return r;
  }
  locked() {
    return ["scheduled", "running", "prepared", "blocked"].includes(
      this.get()?.state,
    );
  }
  save(r) {
    persistRun(this.db, "deployments", r);
    return view(r);
  }
  block(r, issue) {
    r.state = "blocked";
    r.blockedAt = Date.now();
    r.issue = issue;
    return this.save(r);
  }
  status(id) {
    const r = this.get(id);
    return r && view(r);
  }
  abandon(id) {
    const r = this.get();
    if (
      r?.plan.id === id &&
      r.plan.window &&
      ["scheduled", "running"].includes(r.state)
    )
      return this.block(r, "scheduled-cutover-cancelled");
    check(
      r?.plan.id === id && r.state === "prepared",
      "only-prepared-can-be-abandoned",
    );
    return this.block(r, "prepared-recovery-required");
  }
  roster(registry) {
    return [
      ...new Set([
        ...Object.keys(flight),
        ...Object.keys(registry.agents)
          .filter((k) => registry.agents[k].enabled)
          .sort(),
      ]),
    ];
  }
  verifyBundles(hosts) {
    check(
      new Set(hosts.map((h) => h.bundle)).size === 1,
      "mixed-listener-bundles",
    );
    const active = this.coordinatorBundle();
    check(
      active.digest === hosts[0].bundle && active.version === bundleVersion,
      "coordinator-bundle-mismatch",
    );
  }
  plan(
    registry,
    host,
    { release, preparation, upgradeNode, scheduled = false },
  ) {
    const t = this.gate(),
      packet = this.packet(release),
      event = eventFor(packet, t);
    const prior = this.get();
    check(release === event.release && typeof upgradeNode === "boolean");
    if (t.scope === frozenScope)
      check(
        release === t.release &&
          !scheduled &&
          !upgradeNode &&
          !fs.existsSync(path.join(this.home, "frozen-application.json")),
        "outside-freeze-scope",
      );
    if (preparation)
      check(
        prior?.state === "prepared" &&
          prior.plan.id === preparation &&
          prior.plan.scope === t.scope &&
          prior.plan.manifest === manifestId(packet),
        "missing-preparation",
      );
    else
      check(!this.locked() || prior.state === "blocked", "deployment-locked");
    let previous = prior?.plan.previous;
    const hosts = this.roster(registry).map((id, i) => {
      const a = registry.agents[id],
        x = host(id),
        info = x.listener?.info;
      check(
        a?.enabled &&
          x.online &&
          !x.busy &&
          x.listener?.readiness === "approval-required" &&
          info?.version === bundleVersion &&
          same(info.contract, contract) &&
          info.session === x.session,
        "host-not-ready",
      );
      if (preparation) {
        const h = prior.plan.hosts[i];
        check(
          h?.id === id &&
            h.session === x.session &&
            h.cert === a.cert &&
            info.digest === h.bundle &&
            x.agentNode === h.windows,
        );
        return {
          ...h,
          prepared: prior.steps.find(
            (s) => s.host === id && s.phase === "prepare",
          ).result,
        };
      }
      const c = x.lastCheck;
      check(
        c?.deployment &&
          c.at <= Date.now() &&
          Date.now() - c.at < 600000 &&
          c.runtime.session === x.session &&
          x.agentNode === c.runtime.windowsNode,
        "fresh-inspection-required",
      );
      if (prior?.state === "blocked") {
        const before = prior.plan.hosts.find((h) => h.id === id);
        check(
          before?.cert === a.cert &&
            before.before === c.runtime.running &&
            before.windows === c.runtime.windowsNode &&
            c.at > prior.blockedAt &&
            same(c.deployment.commits, prior.plan.previous),
          "restore-and-reinspect",
        );
      }
      if (!i) previous = c.deployment.commits;
      check(same(previous, c.deployment.commits), "mixed-running-releases");
      return {
        id,
        cert: a.cert,
        session: x.session,
        bundle: info.digest,
        before: c.runtime.running,
        windows: x.agentNode,
        node: c.runtime.imageNode,
        mode: c.deployment.mode,
        prepared: null,
      };
    });
    this.verifyBundles(hosts);
    const recovery = bounded(localPath(this.home, this.recoveryFile(t.scope)));
    const plan = {
      ...(t.scope === frozenScope ? { scope: frozenScope } : {}),
      operation: preparation ? "release.update" : "release.prepare",
      id: randomUUID(),
      release,
      manifest: manifestId(packet),
      previous,
      expires: Math.min(t.until, recovery.until, Date.now() + 4 * 3600000),
      hosts,
      mode: t.mode,
      preparation,
      upgradeNode,
      recovery,
      reconciles: prior?.state === "blocked" ? prior.plan.id : null,
    };
    if (scheduled) {
      plan.window = maintenanceWindow(
        t,
        "schedule",
        hosts.map((h) => h.id),
      );
      plan.expires = Math.min(plan.expires, plan.window.end);
    }
    validateRelease(plan, event, t, manifestId(packet));
    return {
      ok: true,
      plan,
      event: packet,
      digest: hashOf(plan),
      commits: event.commits,
      node: event.spec.node,
    };
  }
  start(registry, host, ticket) {
    const { plan, event } = verifyRelease(ticket, this.gate());
    const old = this.get(plan.id);
    if (old) {
      check(same(ticket, old.ticket));
      return view(old);
    }
    const draft = this.plan(registry, host, {
      ...plan,
      scheduled: !!plan.window,
    });
    check(
      plan.expires <= draft.plan.expires &&
        same({ ...draft.plan, id: plan.id, expires: plan.expires }, plan),
      "stale-plan",
    );
    return this.save({
      state: plan.window ? "scheduled" : "running",
      plan,
      ticket,
      steps: schedule(plan, event),
      index: 0,
    });
  }
  allowed(r, registry, host) {
    try {
      verifyRelease(r.ticket, this.gate());
      this.verifyBundles(r.plan.hosts);
      check(
        same(
          bounded(localPath(this.home, this.recoveryFile(r.plan.scope))),
          r.plan.recovery,
        ),
        "recovery-changed",
      );
      check(
        same(
          this.roster(registry),
          r.plan.hosts.map((h) => h.id),
        ),
      );
      for (const h of r.plan.hosts) {
        const x = host(h.id),
          step = r.steps[r.index];
        const session =
          r.steps.find((s) => s.host === h.id && s.phase === "handoff")?.result
            ?.session ?? h.session;
        check(
          registry.agents[h.id]?.enabled &&
            registry.agents[h.id].cert === h.cert &&
            x.listener?.info?.digest === h.bundle &&
            x.listener.readiness === "approval-required",
        );
        if (step.phase !== "handoff" || step.host !== h.id)
          check(x.online && x.session === session);
      }
      return true;
    } catch {
      this.block(r, "hold-or-host-changed");
      return false;
    }
  }
  poll(actor, registry, host) {
    const r = this.get();
    if (!["scheduled", "running"].includes(r?.state)) return {};
    if (r.state === "scheduled" && Date.now() < r.plan.window.start) return {};
    if (!this.allowed(r, registry, host)) return {};
    if (r.state === "scheduled") {
      r.state = "running";
      this.save(r);
    }
    const s = r.steps[r.index];
    if (s.host !== actor) return {};
    if (!s.lease) {
      s.lease = randomUUID();
      s.started = Date.now();
      this.save(r);
    }
    return { deployment: { ticket: r.ticket, phase: s.phase, lease: s.lease } };
  }
  record(actor, registry, host, b) {
    exact(b, ["id", "lease", "result", "session"]);
    check(uuid(b.id) && uuid(b.lease) && uuid(b.session));
    const r = this.get(b.id),
      h = r.plan.hosts.find((h) => h.id === actor);
    check(h && registry.agents[actor]?.cert === h.cert);
    if (
      r.steps.some(
        (s) =>
          s.host === actor && s.lease === b.lease && same(s.result, b.result),
      )
    )
      return { accepted: true };
    check(r.state === "running" && host(actor).session === b.session);
    const s = r.steps[r.index];
    check(s.host === actor && s.lease === b.lease);
    if (!this.allowed(r, registry, host)) return { accepted: false };
    try {
      const { event } = verifyRelease(r.ticket, this.gate());
      const result = b.result;
      if (s.phase === "prepare") {
        checkPrepared(result, event);
        if (r.plan.scope === frozenScope)
          check(!result.db.pending.length, "migration-forbidden");
        check(result.recovery === hashOf(r.plan.recovery));
      } else if (isNodePhase(s.phase)) {
        exact(result, ["state", "session", "beforeHash"]);
        check(
          result.session === b.session &&
            digest(result.beforeHash) &&
            result.state ===
              { stage: "staged", handoff: "waiting", ack: "complete" }[s.phase],
        );
        if (s.phase !== "stage")
          check(
            b.session !== h.session &&
              result.beforeHash ===
                r.steps.find((q) => q.host === actor && q.phase === "stage")
                  .result.beforeHash,
          );
      } else if (["verify", "start"].includes(s.phase)) {
        const upgraded = nodePlan(r.plan, event)?.hosts.some(
          (x) => x.host === actor,
        );
        check(
          same(result, {
            image: h.prepared.image,
            node: event.spec.node,
            release: event.release,
            windows:
              s.phase === "verify" && upgraded ? event.spec.node : h.windows,
          }),
        );
      } else check(same(result, { ok: true }));
      s.result = result;
      s.finished = Date.now();
      if (++r.index === r.steps.length) {
        r.state = r.plan.preparation ? "succeeded" : "prepared";
        if (r.state === "succeeded")
          saveApplication(this.home, r.plan, r.ticket);
      }
      this.save(r);
    } catch {
      s.failed = true;
      this.block(r, "failed-" + s.phase);
    }
    return { accepted: true };
  }
}

// Coupled maintenance has its own signed scope. Standalone H3 rejects runtime.deploy.
export function sameDeploymentRuntime(ticket, t, step) {
  const event = verifiedEvent(ticket.event, t.publisher, step.event.commits);
  const plan = unseal(ticket.approval, t.approver);
  check(
    t.allowDeployment === true &&
      event.release === t.release &&
      plan.expires <= t.until &&
      plan.expires > Date.now() &&
      same(plan, nodePlan(step.plan, event)),
  );
  return { plan, event };
}

export function saveApplication(home, plan, ticket) {
  write(
    path.join(
      home,
      plan.scope === frozenScope
        ? "frozen-application.json"
        : "applied-release.json",
    ),
    ticket,
  );
}
// Application pins move independently of the enrolled mesh policy.
export function activeApplication(home, original) {
  if (
    fs.existsSync(path.join(home, "frozen-application.json")) &&
    fs.existsSync(path.join(home, "listener-keys.json")) &&
    // Historical reads also run while the agent has an inspection in its outbox.
    pinsAt(home).scope === "listener-only"
  ) {
    const t = bounded(localPath(home, "freeze-deployment.json"));
    const ticket = bounded(localPath(home, "frozen-application.json"));
    const event = eventFor(ticket.event, t),
      plan = unseal(ticket.approval, t.approver);
    check(
      t.scope === frozenScope &&
        plan.scope === frozenScope &&
        plan.operation === "release.update" &&
        plan.release === event.release &&
        plan.release === t.release &&
        plan.manifest === manifestId(ticket.event),
    );
    return event;
  }
  if (!fs.existsSync(path.join(home, "applied-release.json"))) return original;
  const t = bounded(localPath(home, "deployment.json"));
  const ticket = bounded(localPath(home, "applied-release.json"));
  const event = eventFor(ticket.event, t),
    plan = releaseApproval(ticket, t);
  check(
    plan.operation === "release.update" &&
      plan.release === event.release &&
      plan.manifest === manifestId(ticket.event),
  );
  return event;
}

// Local console only. No RPC can open or extend a freeze window.
export function installFrozen(home, file, sha, backupRoot) {
  const bytes = fs.readFileSync(file);
  check(
    digest(sha) && hash(bytes) === sha && bytes.length <= 8192,
    "verify-policy-fingerprint",
  );
  const t = frozenPolicy(JSON.parse(bytes));
  const { catalog } = policy(home);
  checkLocalScope(home, catalog, t, Date.now());
  check(
    !["mesh-only.json", "freeze-deployment.json", "frozen-application.json"].some((f) =>
      fs.existsSync(path.join(home, f)),
    ),
    "freeze-setup-held",
  );
  const create = (name, data) =>
    fs.writeFileSync(path.join(home, name), JSON.stringify(data), {
      flag: "wx",
      flush: true,
      mode: 0o600,
    });
  if (fs.existsSync(path.join(home, "machine.json"))) {
    const machine = bounded(localPath(home, "machine.json")),
      a = bounded(localPath(home, "identity.json"));
    check(
      flight[a.id] === a.ip &&
        path.isAbsolute(backupRoot) &&
        fs.realpathSync.native(backupRoot) === backupRoot &&
        fs.statSync(backupRoot).isDirectory() &&
        !backupRoot.includes(",") &&
        ![machine.root, home].some((dir) => {
          const rel = path.relative(dir, backupRoot);
          return !path.isAbsolute(rel) && !rel.startsWith(".." + path.sep);
        }),
      "private-backup-required",
    );
    fs.accessSync(backupRoot, fs.constants.R_OK);
    create("freeze-backup.json", { root: backupRoot });
  } else {
    check(!backupRoot && fs.existsSync(localPath(home, "registry.json")));
    const event = eventFor(
      bounded(localPath(home, "releases", t.release + ".json")),
      t,
    );
    check(event.release === t.release, "missing-frozen-release");
    create("freeze-recovery.json", {
      verified: true,
      release: t.release,
      previous: t.previous,
      hosts: Object.keys(flight),
      until: t.until,
      backup: t.backup,
    });
  }
  create("freeze-deployment.json", t);
}
export function signFrozen(draft, t, key, reviewed) {
  frozenPolicy(t);
  check(hashOf(draft.plan) === reviewed, "confirmation-required");
  return signRelease(draft, t, key);
}
if (import.meta.filename === process.argv[1]) {
  const [action, ...args] = process.argv.slice(2);
  if (action === "install-frozen") {
    check([3, 4].includes(args.length));
    installFrozen(...args);
  } else {
    check(action === "sign-frozen" && args.length === 5);
    const [key, source, reviewed, out, trust] = args;
    check([key, source, out, trust].every((f) => path.isAbsolute(f)));
    const ticket = signFrozen(
      bounded(source),
      bounded(trust),
      fs.readFileSync(key),
      reviewed,
    );
    fs.writeFileSync(out, JSON.stringify(ticket), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
  }
}

// Single-asset overlays use the existing enrolled operator and transport.
// The signed digest covers the payload without expanding it twice on the wire.
export const uiOperations = ["ui.verify", "ui.apply", "ui.undo"];
export const uiLimit = 44 * 1024;
export const bundleLimit = 32 * 1024 * 1024;
export const chunkSize = 1024 * 1024;
export const uiFailures = [
  "ui-unavailable",
  "ui-base-mismatch",
  "ui-no-backup",
  "ui-invalid-asset",
  "ui-verification-failed",
  "ui-stale-request",
];
export function uiAsset(name) {
  if (name === "index.html") return;
  check(
    typeof name === "string" &&
      /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,119}-[A-Za-z0-9_-]{8}\.(js|css)$/.test(name),
    "ui-invalid-asset",
  );
}
export function uiTicket(message, key, release, now = Date.now()) {
  exact(message, ["ticket", "content"]);
  const p = unseal(message.ticket, key);
  const bundle = p.file === "index.html" && p.operation === "ui.apply";
  exact(p, [
    ...(bundle ? ["archive","size"] : []),
    "kind",
    "id",
    "operation",
    "host",
    "session",
    "release",
    "file",
    "expected",
    "target",
    "issued",
  ]);
  check(
    p.kind === "fracto.ui.v1" &&
      uiOperations.includes(p.operation) &&
      uuid(p.id) &&
      uuid(p.session) &&
      p.release === release &&
      digest(release) &&
      typeof p.host === "string" &&
      /^[a-z][a-z0-9-]{0,31}$/.test(p.host) &&
      Number.isSafeInteger(p.issued) &&
      p.issued <= now + 15000 &&
      now < p.issued + 90000,
    "ui-stale-request",
  );
  uiAsset(p.file);
  check(digest(p.expected) || (p.operation === "ui.verify" && p.expected === null));
  if (bundle) {
    check(message.content === null && digest(p.archive) && digest(p.target) &&
      p.target !== p.expected && Number.isSafeInteger(p.size) && p.size > 0 &&
      p.size <= bundleLimit, "ui-invalid-asset");
  } else if (p.operation === "ui.apply") {
    check(typeof message.content === "string" && message.content.length < 61000);
    const bytes = Buffer.from(message.content, "base64");
    check(
      bytes.length > 0 &&
        bytes.length <= uiLimit &&
        bytes.toString("base64") === message.content &&
        hash(bytes) === p.target &&
        p.target !== p.expected,
      "ui-invalid-asset",
    );
  } else check(message.content === null && p.target === null);
  return p;
}
