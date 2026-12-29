import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import {
  bounded,
  persistRun,
  check,
  digest,
  exact,
  flight,
  hash,
  localPath,
  pin,
  uuid,
  write,
} from "./common.mjs";
import {
  compatible,
  inventoryAt,
  maintenanceOpen,
  listenerOnly,
  routineTarget,
  installed,
  pinsAt,
  verifyArtifact,
  verifyTicket,
  verifyTransition,
  stage,
  current,
  contract,
  bundleVersion,
  predecessors,
} from "./listener.mjs";

export function validateListener(report, session) {
  if (report === null) return;
  exact(report, ["info", "receipt", "readiness"]);
  check(
    ["approval-required", "held", "watchdog-offline", "unknown"].includes(
      report.readiness,
    ),
  );
  const { info, receipt } = report;
  if (info.error) check(same(info, { error: "integrity" }));
  else {
    exact(info, ["version", "session", "digest", "contract"]);
    check(
      session === info.session &&
        uuid(session) &&
        digest(info.digest) &&
        same(info.contract, contract) &&
        ([bundleVersion, ...predecessors].includes(info.version) ||
          // Historical activation recovery evidence only. This does not
          // change the single signed predecessor allowed for upgrades.
          (info.version === "1.14.0" &&
            info.digest === "eb1ad596cc66b8d88d39139541a1fa0dbaf0f4eb0ccba7571b4a044d15a14722")),
    );
  }
  if (receipt) {
    exact(receipt, ["id", "state", "at"]);
    check(
      uuid(receipt.id) &&
        [
          "ready",
          "staged",
          "pending",
          "waiting",
          "healthy",
          "complete",
          "blocked",
          "rolled-back",
          "recovered",
        ].includes(receipt.state) &&
        Number.isSafeInteger(receipt.at),
    );
  }
}
const file = (home) => path.join(home, "listener-local.json");
export const localRecord = (home) =>
  fs.existsSync(file(home))
    ? bounded(localPath(home, "listener-local.json"))
    : null;
export function report(home, session, release) {
  const info = inventoryAt(home, session);
  if (!info) return null;
  const r = localRecord(home);
  let readiness = "unknown";
  try {
    maintenanceOpen(home, release);
    readiness = "approval-required";
  } catch (e) {
    if (e.message === "watchdog-offline") readiness = e.message;
    if (e.message === "listener-held") readiness = "held";
  }
  return {
    info,
    readiness,
    receipt: r ? { id: r.id, state: r.state, at: r.at } : null,
  };
}
export const saveLocal = (home, r) =>
  write(file(home), { ...r, at: Date.now() });
export function localAction(home, id, session, catalog, message) {
  const { ticket, artifact, action } = message;
  const { plan, h } = verifyTransition(home, ticket, id, artifact, catalog);
  const cert = pin(
    fs.readFileSync(
      path.join(home, id === "coordinator" ? "server.crt" : "agent.crt"),
    ),
  );
  check(cert === h.cert);
  let r = localRecord(home);
  if (action === "preflight") {
    check(session === h.session && current(home) === h.before);
    if (r?.id === plan.id) return;
    check(
      !r || ["complete", "rolled-back", "ready", "staged", "recovered"].includes(r.state),
      "local-recovery-required",
    );
    saveLocal(home, {
      id: plan.id,
      ticket,
      host: id,
      state: "ready",
      before: h.before,
      target: plan.target,
    });
    return;
  }
  check(r?.id === plan.id && same(r.ticket, ticket));
  if (action === "stage") {
    check(session === h.session && current(home) === h.before);
    if (r.state === "staged") return;
    check(r.state === "ready");
    stage(home, artifact, pinsAt(home).publisher);
    saveLocal(home, {
      id: plan.id,
      ticket,
      host: id,
      state: "staged",
      before: h.before,
      target: plan.target,
    });
    return;
  }
  if (action === "switch" && r.state === "staged") {
    check(
      h.session === session &&
        h.before !== plan.target &&
        current(home) === h.before,
    );
    saveLocal(home, {
      ...r,
      state: "pending",
      deadline: Math.min(plan.expires, Date.now() + 240000),
    });
  } else if (action === "verify" && ["waiting", "staged"].includes(r.state)) {
    check(
      current(home) === plan.target &&
        (h.before === plan.target || session !== h.session),
    );
    saveLocal(home, {
      ...r,
      state: "healthy",
      session,
      deadline: r.deadline ?? plan.expires,
    });
  } else if (action === "ack" && r.state === "healthy") {
    check(
      session === r.session &&
        current(home) === plan.target &&
        r.deadline > Date.now(),
    );
    saveLocal(home, { ...r, state: "complete" });
  }
}
export function describe(info, target) {
  if (info?.error) return "integrity-failure";
  if (!info || !target) return "unknown";
  if (info.version === target.version && info.digest !== target.digest)
    return "integrity-failure";
  if (!compatible(target, info)) return "incompatible";
  return target.digest === info.digest ? "current" : "upgrade-available";
}
const view = (r) => ({
  id: r.id,
  operation: "listener.update",
  state: r.state,
  issue: r.issue,
  created: r.created,
  finished: r.finished,
  hosts: r.hosts,
  target: r.target,
  ok: r.state === "succeeded",
  done: r.state !== "running",
});
export class ListenerFleet {
  constructor(home, catalog) {
    this.home = home;
    this.catalog = catalog;
    this.session = randomUUID();
    this.cert = pin(fs.readFileSync(path.join(home, "server.crt")));
    this.epoch = Date.now();
  }
  attach(db) {
    this.db = db;
    db.exec(
      "CREATE TABLE IF NOT EXISTS listener_runs(id TEXT PRIMARY KEY,body TEXT)",
    );
  }
  get(id) {
    const row = id
      ? this.db.prepare("SELECT body FROM listener_runs WHERE id=?").get(id)
      : this.db
          .prepare("SELECT body FROM listener_runs ORDER BY rowid DESC LIMIT 1")
          .get();
    return row && JSON.parse(row.body);
  }
  save(r) {
    persistRun(this.db, "listener_runs", r);
    return view(r);
  }
  locked() {
    return ["running", "blocked"].includes(this.get()?.state);
  }
  available() {
    const home = this.home;
    const { digest: id } = bounded(localPath(home, "available", "latest.json"));
    check(digest(id));
    const artifact = bounded(
      localPath(home, "available", id + ".json"),
      2 ** 21,
    );
    const target = verifyArtifact(artifact, pinsAt(home).publisher);
    check(id === target.digest);
    return { artifact, target };
  }
  rows(registry, host) {
    return [
      {
        id: "coordinator",
        cert: this.cert,
        listener: report(this.home, this.session, this.catalog.release),
        seen: Date.now(),
        online: true,
      },
      ...[
        ...new Set([
          ...Object.keys(flight),
          ...Object.keys(registry.agents)
            .sort()
            .filter((id) => registry.agents[id].enabled),
        ]),
      ].map((id) => ({ ...host(id), cert: registry.agents[id]?.cert })),
    ];
  }
  summary(registry, host) {
    let target;
    try {
      target = this.available().target;
    } catch {}
    const run = this.get();
    return {
      available: target && { version: target.version, digest: target.digest },
      state: run?.state ?? "idle",
      run: run?.id,
      hosts: this.rows(registry, host).map(
        ({ id, listener, online, seen }) => ({
          id,
          seen,
          installed: listener?.info,
          readiness: online ? (listener?.readiness ?? "unknown") : "unknown",
          status: online ? describe(listener?.info, target) : "unknown",
          progress: run?.hosts.find((h) => h.id === id)?.state,
        }),
      ),
    };
  }
  acceptsFrozenHead(head) {
    return (
      head.state === "succeeded" &&
      ["mesh.freeze", "mesh.report"].includes(head.plan.operation) &&
      listenerOnly(this.home, this.catalog.release)
    );
  }
  plan(registry, host, id) {
    const { target } = this.available();
    check(target.digest === id, "unexpected-bundle");
    const window = maintenanceOpen(this.home, this.catalog.release);
    if (window.scope)
      routineTarget(installed(this.home, current(this.home)), target);
    const hosts = this.rows(registry, host).map(
      ({ id, cert, listener, online, busy }) => {
        const info = listener?.info;
        check(
          online &&
            !busy &&
            listener?.readiness === "approval-required" &&
            compatible(target, info) &&
            digest(cert),
          "offline-busy-or-incompatible",
        );
        return {
          id,
          cert,
          session: info.session,
          version: info.version,
          before: info.digest,
        };
      },
    );
    const plan = {
      operation: "listener.update",
      ...(window.scope ? { scope: window.scope } : {}),
      id: randomUUID(),
      release: this.catalog.release,
      policy: hash(JSON.stringify(this.catalog)),
      target: id,
      hosts,
      expires: Math.min(window.until, Date.now() + 3600000),
      rollback: "once",
    };
    return {
      ok: true,
      plan,
      digest: hash(JSON.stringify(plan)),
      noop: hosts.every((h) => h.before === id),
    };
  }
  start(registry, host, ticket) {
    const p = verifyTicket(ticket, pinsAt(this.home));
    const old = this.get(p.id);
    if (old) {
      check(same(old.ticket, ticket));
      return view(old);
    }
    const prior = this.get();
    const recovered = this.rows(registry, host).filter(
      (row) => row.listener?.receipt?.state === "recovered",
    );
    if (prior?.state === "blocked" && recovered.length) {
      check(
        p.scope === "listener-only" &&
          recovered.length === p.hosts.length &&
          same(
            prior.hosts.map((h) => [h.id, h.cert]),
            p.hosts.map((h) => [h.id, h.cert]),
          ) &&
          p.hosts.every((h, i) => h.session !== prior.hosts[i].session) &&
          recovered.every(
            (row) =>
              row.listener.receipt.id === prior.id &&
              row.listener.info.digest === p.target,
          ) &&
          p.hosts.every((h) => h.before === p.target),
        "reconcile-recovered-fleet",
      );
    }
    if (this.locked()) {
      check(
        prior.state === "blocked" &&
          prior.id !== p.id &&
          this.rows(registry, host).every(
            (row) =>
              !row.listener?.receipt ||
              [
                "rolled-back",
                "complete",
                "ready",
                "staged",
                "recovered",
              ].includes(row.listener.receipt.state),
          ),
        "local-recovery-required",
      );
    }
    const { plan, noop } = this.plan(registry, host, p.target);
    check(
      p.expires <= plan.expires &&
        same({ ...plan, id: p.id, expires: p.expires }, p),
      "stale-plan",
    );
    return this.save({
      id: p.id,
      ticket,
      created: Date.now(),
      target: p.target,
      state: noop ? "succeeded" : "running",
      hosts: p.hosts.map((h) => ({
        ...h,
        state: noop ? "current" : "preflight",
      })),
    });
  }
  status(id) {
    const r = this.get(id);
    if (
      r?.state === "running" &&
      Date.now() >= JSON.parse(Buffer.from(r.ticket.body, "base64")).expires
    ) {
      r.state = "blocked";
      r.issue = "listener-expired";
      return this.save(r);
    }
    return r && view(r);
  }
  tick(actor, registry, host) {
    const r = this.get();
    if (!r || r.state !== "running") return {};
    try {
      const p = verifyTicket(r.ticket, pinsAt(this.home));
      check(
        p.expires <= maintenanceOpen(this.home, p.release).until,
        "shortened-window",
      );
      const { artifact, target } = this.available();
      check(
        target.digest === r.target &&
          hash(JSON.stringify(this.catalog)) === p.policy,
      );
      const rows = this.rows(registry, host);
      check(
        same(
          rows.map((x) => [x.id, x.cert]),
          p.hosts.map((x) => [x.id, x.cert]),
        ),
      );
      check(
        rows.every(
          (x) => !x.busy && x.listener?.readiness === "approval-required",
        ),
        "busy-or-held",
      );
      for (const [i, h] of r.hosts.entries()) {
        const info = rows[i].listener?.info;
        if (["preflight", "ready", "stage", "staged"].includes(h.state))
          check(
            info?.session === h.session && info.digest === h.before,
            "stale-session",
          );
      }
      const message = (action) => ({ action, ticket: r.ticket, artifact });
      let reply = {};
      const preflight = r.hosts.some((h) => h.state === "preflight");
      const staging = r.hosts.some((h) => ["ready", "stage"].includes(h.state));
      const next = r.hosts.find((h) => h.state !== "complete");
      for (const [i, h] of r.hosts.entries()) {
        const row = rows[i],
          info = row.listener?.info,
          receipt = row.listener?.receipt;
        const state = receipt?.id === r.id ? receipt.state : null;
        check(state !== "blocked" && state !== "rolled-back", "local-recovery");
        check(
          row.online || (h.state === "switch" && Date.now() < h.deadline),
          "offline",
        );
        check(
          compatible(target, info) &&
            [h.before, r.target].includes(info.digest),
          "unexpected-installation",
        );
        if (h.state === "complete") {
          check(
            info.digest === r.target &&
              state === "complete" &&
              info.session === h.afterSession,
          );
          continue;
        }
        if (h.state === "preflight" && state === "ready") h.state = "ready";
        if (preflight) {
          if (h.state === "preflight") {
            if (i === 0)
              localAction(
                this.home,
                h.id,
                this.session,
                this.catalog,
                message("preflight"),
              );
            else if (h.id === actor) reply = { listener: message("preflight") };
          }
          continue;
        }
        if (h.state === "ready") h.state = "stage";
        if (h.state === "stage" && state === "staged") {
          h.state = "staged";
          h.staged = Date.now();
        }
        if ((staging && h.state !== "stage") || (!staging && h !== next))
          continue;
        if (h.state === "staged") {
          check(info.session === h.session && info.digest === h.before);
          h.state = h.before === r.target ? "verify" : "switch";
          h.deadline = Date.now() + 300000;
        }
        if (h.state !== "stage")
          check(Date.now() < h.deadline, "handoff-timeout");
        if (h.state === "switch" && info.digest === r.target) {
          check(info.session !== h.session && state === "waiting");
          if (i === 0 && !rows.slice(1).every((x) => x.seen >= this.epoch))
            continue;
          h.state = "verify";
        }
        if (h.state === "verify" && state === "healthy") {
          check(info.digest === r.target);
          h.afterSession = info.session;
          h.state = "ack";
        }
        if (h.state === "ack" && state === "complete") {
          check(info.session === h.afterSession && info.digest === r.target);
          h.state = "complete";
          h.finished = Date.now();
          h.after = info.digest;
          continue;
        }
        if (h.state === "switch" && state === "pending") continue;
        if (i === 0) reply = { local: message(h.state) };
        else if (h.id === actor) reply = { listener: message(h.state) };
      }
      if (r.hosts.every((h) => h.state === "complete")) {
        r.state = "succeeded";
        r.finished = Date.now();
      }
      if (reply.local) {
        localAction(
          this.home,
          "coordinator",
          this.session,
          this.catalog,
          reply.local,
        );
        reply = {};
      }
      this.save(r);
      return reply;
    } catch (e) {
      r.state = "blocked";
      r.issue = /^[a-z-]+$/.test(e.message) ? e.message : "reconcile-locally";
      this.save(r);
      return {};
    }
  }
}
import { api, runtimeIdle } from "./inspect.mjs";
import { runtimeHome } from "./runtime.mjs";
import { jsonFile } from "./common.mjs";
export function heldIdle(p) {
  const q = p?.queue;
  return (
    p?.enabled === true &&
    p.job === null &&
    p.assignment_pending === false &&
    typeof q?.paused === "boolean" &&
    (q.run === null || (p.v3_operator === true && q.run?.finished === true &&
      Number.isSafeInteger(q.run.total) && q.run.total >= 0 && q.run.processed === q.run.total)) &&
    q.scanning === null &&
    q.counting === false &&
    p.workers?.active === 0 &&
    p.workers.waiting === 0
  );
}
// Browser workers run in the application, independently of a scoped listener
// handoff. Keep the fixed watchdog's check in sync across bootstrap versions.
export async function listenerUpdateCheck(home, catalog, get = api) {
  if (!fs.existsSync(path.join(home, "machine.json"))) return;
  if (!listenerOnly(home, catalog.release)) return liveCheck(home, catalog, get);
  check(!fs.existsSync(path.join(runtimeHome(), "maintenance.json")), "maintenance");
  const health = await get(3001, "readyz", jsonFile(home, "identity").ip);
  check(health?.status === "ready", "application-unavailable");
}
export async function liveCheck(home, catalog, get = api) {
  if (!fs.existsSync(path.join(home, "machine.json"))) return;
  const { ip } = jsonFile(home, "identity");
  const [p, h] = await Promise.all([
    get(3004, "mesh-production", ip),
    get(3001, "readyz", ip),
  ]);
  if (listenerOnly(home, catalog.release)) {
    check(
      !fs.existsSync(path.join(runtimeHome(), "maintenance.json")) &&
        h.status === "ready" &&
        heldIdle(p),
      "work-active-or-unavailable",
    );
    return;
  }
  check(
    !fs.existsSync(path.join(runtimeHome(), "HOLD")) &&
      !fs.existsSync(path.join(runtimeHome(), "maintenance.json")) &&
      runtimeIdle(p) &&
      p.queue.paused === false,
    "freeze-or-work-active",
  );
  check(
    h.status === "ready" &&
      Object.entries(catalog.commits).every(
        ([n, c]) =>
          h.build_info.repositories[n]?.revision === c &&
          h.build_info.repositories[n].dirty === false,
      ),
    "application-drift",
  );
}
