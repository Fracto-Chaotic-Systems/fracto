import { validateListener } from "./listener-fleet.mjs";
import { bundleVersion } from "./listener.mjs";
import { uiTicket, uiFailures, chunkSize } from "./release.mjs";
import { DatabaseSync } from "node:sqlite";
import {
  validateInventory,
  nodeVersion,
  supportedImage,
  supportedWindows,
} from "./runtime.mjs";
import { RuntimeJournal, runtimeView } from "./runtime-journal.mjs";
import {
  Workflows,
  candidate,
  managedMesh,
  stages,
  planSteps,
  view,
  fingerprint,
} from "./workflow.mjs";
import { cleanReadiness, readinessSummary } from "./inspect.mjs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import {
  check,
  auditSinks,
  exact,
  flight,
  marker,
  operations,
  version,
  repos,
  digest,
  revision,
  uuid,
} from "./common.mjs";
export const roots = Array.from({ length: 32 }, (_, i) =>
  i.toString(4).padStart(3, "0"),
);
const terminal = [
  "succeeded",
  "blocked",
  "failed",
  "expired",
  "cancelled",
  "uncertain",
];
const statuses = [
  "ok",
  "unknown",
  "unavailable",
  "mismatch",
  "missing",
  "failed",
  "not-configured",
];
export function validate(result) {
  const failure = Object.hasOwn(result, "imageFailure");
  if (failure)
    check(
      result.image === "mismatch" &&
        [
          "build-record",
          "managed-registry",
          "compose-selection",
          "container-inspect",
          "container-state",
          "managed-identity",
          "record-image",
          "image-node",
          "record-commits",
          "image-tag",
        ].includes(result.imageFailure),
    );
  exact(result, [
    ...(failure ? ["imageFailure"] : []),
    "runtime",
    "local",
    "remote",
    "running",
    "clean",
    "deployment",
    "image",
    "engine",
    "ready",
    "git",
    "context",
    "mode",
    "marker",
    "backup",
    "mesh",
    "reason",
  ]);
  validateInventory(result.runtime);
  for (const k of ["local", "remote", "running"]) {
    exact(result[k], repos);
    check(Object.values(result[k]).every((x) => x === null || revision(x)));
  }
  for (const k of [
    "clean",
    "deployment",
    "image",
    "engine",
    "ready",
    "git",
    "context",
    "marker",
    "backup",
  ])
    check(statuses.includes(result[k]));
  check(["managed", "compose", "unknown"].includes(result.mode));
  check(
    [
      "ok",
      "worker-failed",
      "preflight",
      "m3-check",
      "invalid-result",
      "timeout",
    ].includes(result.reason),
  );
  if (result.mesh) {
    const m = result.mesh;
    const hasSurvey = Object.hasOwn(m, "survey");
    if (hasSurvey) {
      if (["configured", "discovered"].includes(m.survey))
        check(
          m.freeze === "ok" &&
            m.paused &&
            m.idle &&
            m.sharing === "ok" &&
            digest(m.windows),
        );
      else if (m.survey === "absent")
        check(m.freeze === "not-configured" && m.windows === null);
      else
        check(
          ["stale", "invalid", "ambiguous", "limit", "changed"].includes(
            m.survey,
          ) &&
            m.freeze === "mismatch" &&
            m.windows === null,
        );
    }
    const hasCurrent = Object.hasOwn(m, "current");
    if (hasCurrent) {
      const c = m.current;
      exact(c, [
        "state",
        "windows",
        "generator",
        "source",
        "cold",
        "invalid",
        "issues",
        "reserve",
        "free",
      ]);
      check(
        digest(c.state) &&
          [c.windows, c.generator, c.source].every(
            (x) => x === null || digest(x),
          ),
      );
      check(
        Number.isSafeInteger(c.reserve) &&
          c.reserve >= 2 ** 30 &&
          (c.free === null || (Number.isSafeInteger(c.free) && c.free >= 0)),
      );
      for (const list of [c.cold, c.invalid])
        check(
          Array.isArray(list) &&
            same(
              list,
              m.codes.filter((code) => list.includes(code)),
            ),
        );
      check(
        Array.isArray(c.issues) &&
          new Set(c.issues).size === c.issues.length &&
          c.issues.every((x) =>
            [
              "active-lease",
              "leases-unverified",
              "empty-coverage",
              "v2-generator-unavailable",
              "source-changed",
              "index-unverified",
              "space-unverified",
              "sharing-active-or-unknown",
              "writer-active",
              "writer-unverified",
              "live-changed",
              "coverage-changed",
            ].includes(x),
          ),
      );
    }
    exact(m, [
      ...(hasCurrent ? ["current"] : []),
      ...(hasSurvey ? ["survey"] : []),
      "paused",
      "idle",
      "codes",
      "levels",
      "profile",
      "sharing",
      "freeze",
      "windows",
    ]);
    check(
      [m.paused, m.idle].every((x) => typeof x === "boolean") &&
        m.profile === 1 &&
        statuses.includes(m.sharing) &&
        statuses.includes(m.freeze),
    );
    check(m.windows === null || digest(m.windows));
    check(
      Array.isArray(m.codes) &&
        same(
          m.codes,
          roots.filter((c) => m.codes.includes(c)),
        ) &&
        (m.codes.length > 0 ||
          (hasCurrent && m.current.issues.includes("empty-coverage"))),
    );
    check(
      Array.isArray(m.levels) &&
        m.levels.length <= 34 &&
        m.levels.every((l) => Number.isInteger(l) && l >= 2 && l <= 34),
    );
  }
  return result;
}
export function drift(r, catalog, op) {
  const issues = [];
  for (const kind of ["local", "remote", "running"])
    for (const name of repos) {
      if (r[kind][name] !== catalog.commits[name])
        issues.push({
          kind,
          name,
          actual: r[kind][name],
          expected: catalog.commits[name],
        });
    }
  for (const k of [
    "clean",
    "deployment",
    "image",
    "engine",
    "ready",
    "git",
    "context",
    "marker",
    "reason",
  ])
    if (r[k] !== "ok") issues.push(k);
  if (!["ok", "not-configured"].includes(r.backup)) issues.push("backup-root");
  if (
    r.runtime.imageNode &&
    (!supportedImage(r.runtime.imageNode) ||
      !supportedWindows(r.runtime.windowsNode) ||
      r.runtime.agentNode !== r.runtime.windowsNode)
  )
    issues.push("runtime-drift");
  if (op === "mesh.check") {
    if (r.mesh && !r.mesh.codes.length) issues.push("empty-coverage");
    if (!r.mesh?.idle) issues.push("mesh-not-idle-or-unavailable");
    if (r.mesh?.sharing !== "ok") issues.push("sharing-not-confirmed-off");
    if (r.mesh && r.mesh.freeze !== "not-configured" && r.mesh.freeze !== "ok")
      issues.push("freeze-evidence-invalid");
  }
  return issues;
}
export class Journal {
  constructor(
    file,
    catalog,
    clock = Date.now,
    gate = () => {
      throw Error("maintenance-held");
    },
    runtimeGate = () => {
      throw Error("runtime-held");
    },
  ) {
    this.catalog = catalog;
    this.clock = clock;
    this.db = new DatabaseSync(file);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS ui_jobs(id TEXT PRIMARY KEY,host TEXT,cert TEXT,expires INTEGER,request TEXT,result TEXT)",
    );
    this.work = new Workflows(
      this.db,
      catalog,
      gate,
      clock,
      (id, registry, clean) => {
        check(uuid(id), "inspection-required");
        const raw = this.load(id);
        const report = this.report(raw);
        const proof = clean
          ? cleanReadiness(report, catalog, clean.tools, clock())
          : readinessSummary(report, catalog, () => false, clock());
        if (clean) {
          const pair = this.db
            .prepare(
              "SELECT body FROM runs WHERE created>? ORDER BY created DESC,rowid DESC",
            )
            .all(clock() - 300000)
            .map((row) => JSON.parse(row.body))
            .filter((r) => r.operation === "mesh.check")
            .slice(0, 2);
          check(
            pair.length === 2 &&
              pair[0].id === id &&
              pair[1].id !== id &&
              pair[1].hosts.every(
                (h) =>
                  h.cert === registry.agents[h.id].cert &&
                  h.finished <= raw.created,
              ) &&
              cleanReadiness(
                this.report(pair[1]),
                catalog,
                clean.tools,
                clock(),
              ).binding === proof.binding,
            "repeat-paired-readiness",
          );
        }
        // A diagnostic management-only exception must never authorize a write.
        check(
          proof.ok && proof.classification === (clean ? "mesh-only" : "exact"),
          "fresh-exact-readiness-required",
        );
        const frozen = {};
        for (const h of proof.hosts) {
          const row = raw.hosts.find((x) => x.id === h.id);
          check(
            row.cert === registry.agents[h.id].cert,
            "inspection-member-changed",
          );
          const { codes, windows, source, generator, image, space } = h;
          frozen[h.id] = {
            codes,
            windows,
            source,
            generator,
            image,
            required: space.required,
            state: row.result.mesh.current.state,
            session: row.result.runtime.session,
            audit: proof.binding,
          };
        }
        return {
          inspection: id,
          binding: proof.binding,
          ...(clean ? { inputs: proof.inputs } : {}),
          frozen,
          validUntil: proof.expires,
        };
      },
    );
    this.runtime = new RuntimeJournal(
      this.db,
      catalog,
      clock,
      () => {
        const head = this.work.head();
        check(
          !head ||
            (head.plan.operation === "mesh.audit" &&
              head.state === "succeeded") ||
            (head.plan.operation === "mesh.report" &&
              head.state !== "succeeded"),
          "mesh-maintenance",
        );
        return runtimeGate();
      },
      (result) => drift(validate(result), this.runtime.catalog, "host.inspect"),
    );
    this.db.exec(
      "PRAGMA busy_timeout=3000;CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,created INTEGER,body TEXT);CREATE TABLE IF NOT EXISTS hosts(id TEXT PRIMARY KEY,body TEXT);CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, at INTEGER,actor TEXT,run TEXT,action TEXT)",
    );
  }
  close() {
    this.db.close();
  }
  save(r, actor, action) {
    this.db
      .prepare("INSERT OR REPLACE INTO runs VALUES(?,?,?)")
      .run(r.id, r.created, JSON.stringify(r));
    this.db
      .prepare("INSERT INTO events(at,actor,run,action) VALUES(?,?,?,?)")
      .run(this.clock(), actor, r.id, action);
  }
  load(id) {
    check(uuid(id));
    const row = this.db.prepare("SELECT body FROM runs WHERE id=?").get(id);
    check(row, "unknown-run");
    const r = JSON.parse(row.body);
    let changed = false;
    for (const h of r.hosts) {
      if (!terminal.includes(h.state) && this.clock() >= r.expires) {
        h.state = h.state === "running" ? "uncertain" : "expired";
        changed = true;
      }
    }
    if (changed) this.save(r, "system", "deadline");
    return r;
  }
  report(r) {
    const hosts = r.hosts.map(({ lease, cert, ...rest }) => rest);
    const done = hosts.every((h) => terminal.includes(h.state));
    const issues = [];
    if (r.operation === "mesh.check" && done) {
      const [a, b] = hosts.map((h) => h.result?.mesh);
      if (!a || !b || !same(a.codes, b.codes))
        issues.push("root-coverage-mismatch-or-missing");
      if (a?.windows !== b?.windows) issues.push("freeze-windows-mismatch");
    }
    const mesh = hosts.map((h) => h.result?.mesh);
    const evidence =
      r.operation === "mesh.check"
        ? {
            missingRoots: mesh[0]
              ? roots.filter((c) => !mesh[0].codes.includes(c))
              : null,
            matchingFrozenWindows:
              done &&
              !issues.length &&
              hosts.every((h) => h.state === "succeeded") &&
              mesh.every(
                (m) =>
                  m?.paused &&
                  m.freeze === "ok" &&
                  digest(m.windows) &&
                  m.windows === mesh[0].windows,
              ),
          }
        : undefined;
    return {
      ...r,
      hosts,
      done,
      issues,
      evidence,
      ok: done && !issues.length && hosts.every((h) => h.state === "succeeded"),
    };
  }
  dispatch(actor, registry, action, b, observed) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      auditSinks.set(this.db, (id, event) => {
        this.db
          .prepare("INSERT INTO events(at,actor,run,action) VALUES(?,?,?,?)")
          .run(this.clock(), actor, id, event);
      });
      const result = this.handle(actor, registry, action, b, observed);
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      auditSinks.delete(this.db);
    }
  }
  handle(actor, registry, action, b, observed) {
    const now = this.clock(),
      agents = registry.agents,
      agent = Object.hasOwn(agents, actor) ? agents[actor] : null;
    const { release } = this.catalog;
    const host = (id) => {
      const a = agents[id];
      const row = this.db.prepare("SELECT body FROM hosts WHERE id=?").get(id);
      const info = row ? JSON.parse(row.body) : {};
      const { cert, ...publicInfo } = info;
      const last = this.db
        .prepare(
          "SELECT body FROM runs WHERE created>? ORDER BY created DESC,rowid DESC LIMIT 30",
        )
        .all(now - 7 * 86400000)
        .map((r) =>
          JSON.parse(r.body).hosts.find(
            (h) => h.id === id && h.cert === a?.cert && h.result,
          ),
        )
        .find(Boolean);
      const online =
        !!a?.enabled &&
        cert === a.cert &&
        now >= info.seen &&
        now - info.seen < 45000;
      const currentCheck =
        last &&
        last.result.runtime.session === info.session &&
        last.finished <= now &&
        now - last.finished < 600000;
      const engine = currentCheck ? last.result.engine : info.engine;
      return {
        id,
        ip: a?.ip,
        enabled: !!a?.enabled,
        ...publicInfo,
        online,
        availability: !online
          ? "offline"
          : info.busy
            ? "busy"
            : engine === "unavailable"
              ? "waiting-for-engine"
              : !currentCheck
                ? "inspection-required"
                : last.issues.length
                  ? "blocked"
                  : "inspected",
        lastCheck: last && {
          at: last.finished,
          runningRelease: repos.every((name) =>
            revision(last.result.running[name]),
          )
            ? marker(last.result.running)
            : null,
          engine: last.result.engine,
          issues: last.issues,
          runtime: last.result.runtime,
          deployment: last.deployment,
        },
      };
    };
    const online = (id) => host(id).online;
    const fleet = this.listener;
    const deploy = this.deploy;
    const reboot = this.reboot;
    if (this.uiKey && ["uistart", "uiresult", "uistatus", "uichunk"].includes(action)) {
      if (action === "uistart") {
        check(
          actor === "operator" &&
            !fleet?.locked() &&
            !deploy?.locked() &&
            !reboot?.locked(),
        );
        const p = uiTicket(b, this.uiKey, release, now);
        check(Object.hasOwn(agents, p.host));
        const h = host(p.host);
        check(
          h.online &&
            !h.busy &&
            h.session === p.session &&
            h.listener?.info?.version === bundleVersion,
          "ui-unavailable",
        );
        this.db.prepare("UPDATE ui_jobs SET request=NULL WHERE expires<=?").run(now);
        check(
          !this.db
            .prepare("SELECT 1 FROM ui_jobs WHERE host=? AND request IS NOT NULL")
            .get(p.host),
        );
        this.db
          .prepare("INSERT INTO ui_jobs VALUES(?,?,?,?,?,NULL)")
          .run(p.id, p.host, agents[p.host].cert, p.issued + 90000, JSON.stringify(b));
        auditSinks.get(this.db)(p.id, p.operation);
        return { id: p.id, operation: p.operation, state: "queued" };
      }
      check(uuid(b.id));
      const row = this.db.prepare("SELECT * FROM ui_jobs WHERE id=?").get(b.id);
      check(row);
      if (action === "uistatus") {
        check(actor === "operator" || actor === "observer");
        exact(b, ["id"]);
        return row.result
          ? JSON.parse(row.result)
          : { id: b.id, state: now >= row.expires ? "uncertain" : "queued" };
      }
      check(agent?.enabled && row.host === actor && row.cert === agent.cert && row.request);
      const p = uiTicket(JSON.parse(row.request), this.uiKey, release, now);
      if (action === "uichunk") {
        exact(b,["id","session","offset"]);
        check(p.archive && b.session === p.session && host(actor).session === p.session &&
          Number.isSafeInteger(b.offset) && b.offset >= 0 && b.offset < p.size &&
          b.offset % chunkSize === 0);
        return {part:this.uiChunk(p,b.offset,Math.min(chunkSize,p.size-b.offset))};
      }
      exact(b, ["id", "session", "issue", "current", "backup"]);
      check(b.session === p.session && host(actor).session === p.session);
      check(b.issue === null || uiFailures.includes(b.issue));
      check(
        (b.current === null || digest(b.current)) &&
          (b.backup === null || digest(b.backup)),
      );
      if (!b.issue) {
        check(digest(b.current));
        if (p.operation === "ui.apply")
          check(b.current === p.target && b.backup === p.expected);
        if (p.operation === "ui.verify" && p.expected) check(b.current === p.expected);
        if (p.operation === "ui.undo") check(b.current !== p.expected && b.backup === null);
      }
      const result = {
        id: p.id,
        operation: p.operation,
        host: actor,
        file: p.file,
        current: b.current,
        backup: b.backup,
        issue: b.issue,
        ok: !b.issue,
        state: b.issue ? "failed" : "succeeded",
      };
      this.db
        .prepare("UPDATE ui_jobs SET request=NULL,result=? WHERE id=?")
        .run(JSON.stringify(result), b.id);
      auditSinks.get(this.db)(p.id, result.state);
      return { accepted: true };
    }
    if (reboot && action === "rebootresult") {
      check(agent?.enabled);
      return reboot.record(actor, registry, host, b);
    }
    if (reboot && action === "reconcile") {
      check(actor === "operator");
      exact(b, ["id"]);
      check(uuid(b.id));
      return reboot.closeBlocked(b.id, registry, host);
    }
    if (
      reboot &&
      [
        "run",
        "submit",
        "runtimestart",
        "listenerstart",
        "releasestart",
      ].includes(action)
    ) {
      const id =
        b.id ??
        b.plan?.id ??
        JSON.parse(Buffer.from((b.ticket.approval ?? b.ticket).body, "base64"))
          .id;
      check(uuid(id) && !reboot.get(id));
      check(
        !reboot.locked() ||
          (action === "run" &&
            b.operation === "host.inspect" &&
            reboot.get().state === "blocked"),
        "reboot-locked",
      );
    }
    if (deploy && action === "deploymentresult") {
      check(agent?.enabled);
      return deploy.record(actor, registry, host, b);
    }
    if (deploy?.locked())
      check(
        !["run", "submit", "runtimestart", "listenerstart"].includes(action) ||
          (action === "run" &&
            b.operation === "host.inspect" &&
            deploy.get().state === "blocked"),
        "deployment-locked",
      );
    if (
      deploy &&
      ["run", "submit", "runtimestart", "listenerstart"].includes(action)
    ) {
      const id =
        b.id ??
        b.plan?.id ??
        JSON.parse(Buffer.from((b.ticket.approval ?? b.ticket).body, "base64"))
          .id;
      check(uuid(id) && !deploy.get(id));
    }
    if (
      deploy &&
      ["releaseplan", "releasestart", "rebootplan", "rebootstart"].includes(
        action,
      )
    ) {
      check(
        actor === "operator" &&
          fleet &&
          !fleet.locked() &&
          !this.runtime.locked() &&
          this.work.current()?.state !== "running",
      );
      const head = this.work.head();
      check(
        !head ||
          (action.startsWith("release") && fleet.acceptsFrozenHead?.(head)) ||
          (head.plan.operation === "mesh.audit" &&
            head.state === "succeeded") ||
          (head.plan.operation === "mesh.report" && head.state !== "succeeded"),
        "mesh-maintenance",
      );
      for (const { id } of this.db
        .prepare("SELECT id FROM runs WHERE created>?")
        .all(now - 300000))
        check(this.report(this.load(id)).done, "pending-checks");
      if (action === "rebootplan" || action === "rebootstart") {
        check(reboot && !deploy.locked());
        if (action === "rebootplan") {
          exact(b, []);
          return reboot.plan(registry, host);
        }
        exact(b, ["ticket"]);
        const { id } = JSON.parse(Buffer.from(b.ticket.body, "base64"));
        check(
          uuid(id) &&
            !deploy.get(id) &&
            !fleet.get(id) &&
            !this.runtime.get(id) &&
            !this.work.get(id) &&
            !this.db.prepare("SELECT id FROM runs WHERE id=?").get(id),
        );
        return reboot.start(registry, host, b.ticket);
      }
      check(!reboot?.locked(), "reboot-locked");
      if (action === "releaseplan") {
        exact(b, [
          "release",
          "preparation",
          "upgradeNode",
          ...(Object.hasOwn(b, "scheduled") ? ["scheduled"] : []),
        ]);
        check(b.scheduled === undefined || typeof b.scheduled === "boolean");
        check(
          digest(b.release) && (b.preparation === null || uuid(b.preparation)),
        );
        return deploy.plan(registry, host, b);
      }
      exact(b, ["ticket"]);
      const { id } = JSON.parse(Buffer.from(b.ticket.approval.body, "base64"));
      check(
        uuid(id) &&
          !fleet.get(id) &&
          !this.runtime.get(id) &&
          !this.work.get(id) &&
          !this.db.prepare("SELECT id FROM runs WHERE id=?").get(id),
      );
      return deploy.start(registry, host, b.ticket);
    }
    if (fleet && action === "listenerfailure") {
      exact(b, ["id"]);
      const r = fleet.get();
      check(
        agent?.enabled &&
          r?.state === "running" &&
          r.id === b.id &&
          r.hosts.some((h) => h.id === actor && h.cert === agent.cert),
      );
      r.state = "blocked";
      r.issue = "agent-preflight";
      fleet.save(r);
      return { accepted: true };
    }
    if (fleet && ["listenerplan", "listenerstart"].includes(action)) {
      check(actor === "operator" && !this.runtime.locked());
      const head = this.work.head();
      if (this.work.current()?.state === "running") {
        check(head && this.work.checkPreparationUpdate(
          head, registry, host, fleet.available().target.digest,
        ));
      } else check(
        !head ||
          fleet.acceptsFrozenHead(head) ||
          (managedMesh(head.plan.operation) && head.state === "succeeded") ||
          (observed &&
            this.work.checkListenerRecovery(
              head,
              observed,
              registry,
              host,
              fleet.available().target.digest,
            )) ||
          (head.plan.operation === "mesh.audit" &&
            head.state === "succeeded") ||
          (head.plan.operation === "mesh.report" && head.state !== "succeeded"),
        "mesh-maintenance",
      );
      for (const { id } of this.db
        .prepare("SELECT id FROM runs WHERE created>?")
        .all(now - 300000))
        check(this.report(this.load(id)).done, "pending-checks");
      if (action === "listenerplan") {
        exact(b, ["digest"]);
        return fleet.plan(registry, host, b.digest);
      }
      exact(b, ["ticket"]);
      const p = JSON.parse(Buffer.from(b.ticket.body, "base64"));
      check(
        uuid(p.id) &&
          !this.runtime.get(p.id) &&
          !this.work.get(p.id) &&
          !this.db.prepare("SELECT id FROM runs WHERE id=?").get(p.id),
      );
      return fleet.start(registry, host, b.ticket);
    }
    if (fleet?.locked())
      check(
        !["run", "submit", "runtimestart"].includes(action),
        "listener-maintenance",
      );
    if (fleet && ["run", "submit", "runtimestart"].includes(action)) {
      const id =
        b.id ??
        b.plan?.id ??
        JSON.parse(Buffer.from(b.ticket.approval.body, "base64")).id;
      check(uuid(id) && !fleet.get(id));
    }
    if (agent) {
      check(agent.enabled);
      if (action === "runtime")
        return this.runtime.record(actor, agent, b, registry, host);
      if (action === "record") return this.work.finish(actor, agent, b);
      if (action === "probe") {
        exact(b, ["version", "release"]);
        check(b.version === version && b.release === release);
        return { id: actor, authenticated: true };
      }
      if (action === "finish") {
        exact(b, ["id", "lease", "result"]);
        const r = this.load(b.id),
          h = r.hosts.find((x) => x.id === actor);
        check(
          h && h.cert === agent.cert && uuid(b.lease) && h.lease === b.lease,
        );
        validate(b.result);
        if (h.result) {
          check(same(h.result, b.result));
          return { accepted: true };
        }
        if (h.state !== "running") return { accepted: false };
        h.result = b.result;
        if (
          deploy &&
          r.operation === "host.inspect" &&
          same(b.result.local, b.result.running) &&
          [
            "clean",
            "deployment",
            "image",
            "engine",
            "ready",
            "git",
            "context",
            "reason",
          ].every((k) => b.result[k] === "ok")
        )
          h.deployment = { commits: b.result.running, mode: b.result.mode };
        if (fleet && r.operation === "host.inspect")
          h.listener = fleet
            .summary(registry, host)
            .hosts.find((x) => x.id === actor);
        h.issues = drift(
          h.result,
          r.operation === "host.inspect" ? this.runtime.catalog : this.catalog,
          r.operation,
        );
        h.state =
          h.result.reason === "worker-failed" || h.result.reason === "timeout"
            ? "failed"
            : h.issues.length
              ? "blocked"
              : "succeeded";
        h.finished = now;
        this.save(r, actor, h.state);
        return { accepted: true };
      }
      check(action === "poll");
      const extra = Object.hasOwn(b, "session") ? ["session", "agentNode"] : [];
      if (Object.hasOwn(b, "listener")) {
        validateListener(b.listener, b.session);
        extra.push("listener");
      }
      if (Object.hasOwn(b, "meshTrust")) {
        check(Object.hasOwn(flight, actor) && b.listener);
        if (b.meshTrust !== null) {
          if (Object.hasOwn(b.meshTrust, "application")) {
            exact(b.meshTrust, ["authority", "image", "application"]);
            check(digest(b.meshTrust.application));
          } else exact(b.meshTrust, ["authority", "image"]);
          check(
            digest(b.meshTrust.authority) &&
              /^sha256:[a-f0-9]{64}$/.test(b.meshTrust.image),
          );
        }
        extra.push("meshTrust");
      }
      exact(b, ["version", "release", "boot", "busy", "engine", ...extra]);
      if (extra.length) check(uuid(b.session) && nodeVersion(b.agentNode));
      check(
        b.version === version &&
          b.release === release &&
          digest(b.boot) &&
          typeof b.busy === "boolean" &&
          statuses.includes(b.engine),
      );
      this.db
        .prepare("INSERT OR REPLACE INTO hosts VALUES(?,?)")
        .run(actor, JSON.stringify({ ...b, cert: agent.cert, seen: now }));
      if (b.busy) return {};
      if (reboot?.get()?.state === "running")
        return reboot.poll(actor, registry, host);
      if (deploy?.locked() && deploy.get().state !== "blocked")
        return deploy.poll(actor, registry, host);
      if (fleet?.locked()) return fleet.tick(actor, registry, host);
      if (
        fleet &&
        (!b.listener?.info?.digest ||
          !fleet.rows(registry, host)[0].listener?.info?.digest)
      )
        return {};
      const runtime = this.runtime.poll(actor, registry, host);
      if (runtime) return runtime;
      if (this.uiKey && b.listener?.info?.version === bundleVersion) {
        const row = this.db
          .prepare(
            "SELECT request FROM ui_jobs WHERE host=? AND cert=? AND expires>? AND request IS NOT NULL",
          )
          .get(actor, agent.cert, now);
        if (row) {
          const ui = JSON.parse(row.request);
          const p = uiTicket(ui, this.uiKey, release, now);
          if (p.session === b.session) return { ui, operation: p.operation, id: p.id };
        }
      }
      const claim = this.work.claim(actor, registry, online, host);
      if (claim) return claim;
      for (const { id } of this.db
        .prepare("SELECT id FROM runs WHERE created>? ORDER BY created")
        .all(now - 600000)) {
        const r = this.load(id),
          h = r.hosts.find((x) => x.id === actor);
        if (!h || h.cert !== agent.cert || r.release !== release) continue;
        if (h.state === "running") return {};
        if (h.state !== "queued" || now + 180000 > r.expires) continue;
        h.state = "running";
        h.lease = randomUUID();
        h.started = now;
        this.save(r, actor, "claimed");
        return {
          job: {
            id,
            lease: h.lease,
            host: actor,
            operation: r.operation,
            release,
            expires: r.expires,
          },
        };
      }
      return {};
    }
    check(["operator", "observer"].includes(actor));
    if (action === "events") {
      exact(b, ["id", "after"]);
      check(uuid(b.id) && Number.isSafeInteger(b.after) && b.after >= 0);
      const rows = this.db
        .prepare(
          "SELECT seq,at,actor,action FROM events WHERE run=? AND seq>? AND at>=? ORDER BY seq LIMIT 101",
        )
        .all(b.id, b.after, now - 90 * 86400000);
      const events = rows.slice(0, 100);
      return {
        id: b.id,
        events,
        after: events.at(-1)?.seq ?? b.after,
        more: rows.length > 100,
      };
    }
    if (action === "runtimeplan") {
      exact(b, ["inspection", "event"]);
      return this.runtime.plan(
        registry,
        host,
        this.load(b.inspection),
        b.event,
      );
    }
    if (action === "runtimestart") {
      check(actor === "operator");
      exact(b, ["inspection", "ticket"]);
      const plan = JSON.parse(Buffer.from(b.ticket.approval.body, "base64"));
      check(
        uuid(plan.id) &&
          plan.inspection === b.inspection &&
          !this.work.get(plan.id) &&
          !this.db.prepare("SELECT id FROM runs WHERE id=?").get(plan.id),
      );
      if (!this.runtime.get(plan.id)) {
        check(this.work.current()?.state !== "running");
        for (const { id } of this.db
          .prepare("SELECT id FROM runs WHERE created>?")
          .all(now - 300000))
          check(this.report(this.load(id)).done, "pending-checks");
      }
      return this.runtime.start(
        registry,
        host,
        this.load(b.inspection),
        b.ticket,
      );
    }
    if (action === "workflow" && managedMesh(b.operation)) {
      if (b.control) {
        exact(
          b,
          b.operation === candidate && b.control !== "status"
            ? ["operation", "control", "run"]
            : ["operation", "control"],
        );
        check(actor === "operator" || b.control === "status");
        return this.work.control(b.control, b.operation, b.run, observed);
      }
      exact(b, ["operation", "scope"]);
      check(actor === "operator");
      const plan = this.work.automaticPlan(
        registry,
        host,
        b.scope,
        b.operation,
      );
      return { plan, digest: fingerprint(plan) };
    }
    if (action === "workflow") {
      exact(
        b,
        b.operation === "mesh.prepare"
          ? ["operation", "inspection"]
          : b.operation === "mesh.activate" && Object.hasOwn(b, "reverify")
            ? ["operation", "reverify"]
            : ["operation"],
      );
      const plan = this.work.plan(
        b.operation,
        registry,
        b.inspection,
        host,
        b.reverify,
      );
      const hosts = Object.keys(flight).map(host);
      let held = false;
      if (plan.operation !== "mesh.report")
        try {
          this.work.gate();
        } catch {
          held = true;
        }
      return {
        plan,
        digest: fingerprint(plan),
        hosts,
        steps: planSteps(plan),
        held,
        ok: !held && hosts.every((h) => h.online && !h.busy),
      };
    }
    if (action === "submit") {
      check(actor === "operator");
      exact(b, ["plan", "signature"]);
      check(
        uuid(b.plan.id) &&
          !this.db.prepare("SELECT id FROM runs WHERE id=?").get(b.plan.id),
      );
      if (!this.work.get(b.plan.id)) {
        check(!this.runtime.get(b.plan.id) && !this.runtime.locked());
        check(this.work.current()?.state !== "running");
        for (const { id } of this.db
          .prepare("SELECT id FROM runs WHERE created>?")
          .all(now - 300000))
          check(this.report(this.load(id)).done, "pending-checks");
      }
      return this.work.submit(
        registry,
        b,
        (id) => online(id) && !host(id).busy,
        host,
      );
    }
    if (action === "hosts") {
      exact(b, []);
      return {
        release,
        applicationRelease: this.runtime.catalog.release,
        version,
        operations,
        listener: fleet?.summary(registry, host),
        deployment: deploy?.status(),
        reboot: reboot?.status(),
        runtimeUpdate: this.runtime.get()?.state ?? "idle",
        workflows: this.catalog.workflows ?? Object.keys(stages),
        ...(this.work.clean
          ? { meshAuthority: this.work.authorityStatus(registry, host) }
          : {}),
        hold: (() => {
          if (this.work.clean) return "read-only";
          try {
            this.work.gate();
            return "approval-required";
          } catch {
            return "read-only";
          }
        })(),
        hosts: [
          ...new Set([...Object.keys(flight), ...Object.keys(agents)]),
        ].map(host),
      };
    }
    if (["status", "results", "cancel"].includes(action)) {
      exact(b, ["id"]);
      check(uuid(b.id));
      const restart = reboot?.status(b.id);
      if (restart) {
        if (action === "cancel") {
          check(actor === "operator");
          return reboot.cancel(b.id);
        }
        return restart;
      }
      const deployment = deploy?.status(b.id);
      if (deployment) {
        if (action === "cancel") {
          check(actor === "operator");
          return deploy.abandon(b.id);
        }
        return deployment;
      }
      const listener = fleet?.status(b.id);
      if (listener) {
        check(action !== "cancel");
        return listener;
      }
      const update = this.runtime.get(b.id);
      if (update) {
        if (action === "cancel") {
          check(actor === "operator");
          if (update.state === "running")
            return this.runtime.halt(update, "cancelled-inspect-helper");
        }
        return runtimeView(update);
      }
      const flow = this.work.get(b.id);
      if (flow) {
        if (action === "cancel") {
          check(actor === "operator");
          if (flow.state === "running") {
            flow.state = flow.steps.flat().some((s) => s.state === "running")
              ? "uncertain"
              : "cancelled";
            flow.issue = "stop-at-barrier";
            this.work.save(flow);
          }
        }
        return view(flow);
      }
      const r = this.load(b.id);
      if (action === "cancel") {
        check(actor === "operator");
        for (const h of r.hosts)
          if (h.state === "queued") h.state = "cancelled";
        this.save(r, actor, "cancel-unclaimed");
      }
      return this.report(r);
    }
    check(["plan", "run"].includes(action));
    exact(
      b,
      action === "plan"
        ? ["operation", "group"]
        : ["operation", "group", "id", "release"],
    );
    const { operation, group, id } = b;
    check(
      operations.includes(operation) &&
        ["flight", "lab"].includes(group) &&
        (operation !== "mesh.check" || group === "flight"),
    );
    const targets = Object.keys(flight);
    if (group === "lab")
      for (const name of Object.keys(agents).sort())
        if (!targets.includes(name)) targets.push(name);
    const hosts = targets.map(host);
    if (action === "plan")
      return {
        release,
        operation,
        group,
        hosts,
        readOnly: true,
        approval: "operator",
        expected:
          operation === "host.inspect"
            ? this.runtime.catalog.commits
            : this.catalog.commits,
        ok: hosts.every((x) => x.online),
      };
    check(actor === "operator" && uuid(id) && release === b.release);
    check(
      !this.runtime.get(id) &&
        this.runtime.get()?.state !== "running" &&
        (!this.runtime.locked() || operation === "host.inspect"),
    );
    check(!this.work.get(id) && this.work.current()?.state !== "running");
    if (this.db.prepare("SELECT id FROM runs WHERE id=?").get(id)) {
      const existing = this.load(id);
      check(
        existing.operation === operation &&
          existing.group === group &&
          existing.release === release,
      );
      return this.report(existing);
    }
    this.db.prepare("DELETE FROM runs WHERE created<?").run(now - 7 * 86400000);
    this.db.prepare("DELETE FROM events WHERE at<?").run(now - 90 * 86400000);
    check(
      this.db.prepare("SELECT count(*) n FROM runs").get().n < 5000,
      "journal-full",
    );
    const run = {
      applicationRelease: this.runtime.catalog.release,
      id,
      created: now,
      expires: now + 300000,
      release,
      operation,
      group,
      hosts: hosts.map((x) => ({
        id: x.id,
        cert: agents[x.id]?.cert,
        state: x.online ? "queued" : "blocked",
        issues: x.online ? [] : ["not-enrolled-or-offline"],
      })),
    };
    if (
      operation === "mesh.check" &&
      run.hosts.some((x) => x.state === "blocked")
    )
      for (const h of run.hosts)
        if (h.state === "queued") {
          h.state = "blocked";
          h.issues = ["incomplete-group"];
        }
    this.save(run, actor, "submitted");
    return this.report(run);
  }
}
