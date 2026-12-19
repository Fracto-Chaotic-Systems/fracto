import { isDeepStrictEqual as same } from "node:util";
import { persistRun } from "./common.mjs";
import { check, exact, uuid, hash, flight, digest } from "./common.mjs";
import {
  verifiedEvent,
  manifestId,
  inventoryIssues,
  needsUpgrade,
  makePlan,
  validateApproval,
  helperVersion,
} from "./runtime.mjs";

const active = (r) => r?.state === "running";
const targets = (registry) => [
  ...new Set([...Object.keys(flight), ...Object.keys(registry.agents).sort()]),
];
export function runtimeView(r) {
  const { ticket, ...view } = r;
  return { ...view, ok: r.state === "succeeded", done: !active(r) };
}
export class RuntimeJournal {
  constructor(db, catalog, clock, gate, inspect) {
    Object.assign(this, { db, catalog, clock, gate, inspect });
    db.exec(
      "CREATE TABLE IF NOT EXISTS node_runs(id TEXT PRIMARY KEY,body TEXT)",
    );
  }
  save(r) {
    persistRun(this.db, "node_runs", r);
    return runtimeView(r);
  }
  halt(r, issue) {
    r.issue = issue;
    r.state = "blocked";
    return this.save(r);
  }
  get(id) {
    const row = id
      ? this.db.prepare("SELECT body FROM node_runs WHERE id=?").get(id)
      : this.db
          .prepare("SELECT body FROM node_runs ORDER BY rowid DESC LIMIT 1")
          .get();
    if (!row) return;
    const r = JSON.parse(row.body);
    if (active(r) && this.clock() >= r.expires)
      this.halt(r, "deadline-inspect-helper");
    if (
      active(r) &&
      r.hosts.some(
        (h) => h.state === "handoff" && this.clock() - h.started > 900000,
      )
    )
      this.halt(r, "reconnect-timeout");
    return r;
  }
  locked() {
    const r = this.get();
    return r && (active(r) || r.state === "blocked");
  }
  plan(registry, host, run, packet) {
    const now = this.clock(),
      t = this.gate();
    const event = verifiedEvent(packet, t.publisher, this.catalog.commits, now);
    check(
      run.operation === "host.inspect" &&
        run.group === "lab" &&
        (run.applicationRelease ?? run.release) === event.release,
    );
    const issues = [],
      hosts = [];
    for (const id of targets(registry)) {
      const a = registry.agents[id],
        h = run.hosts.find((x) => x.id === id),
        current = host(id),
        x = h?.result?.runtime;
      if (
        !a?.enabled ||
        h?.cert !== a.cert ||
        !current.online ||
        current.busy ||
        !x ||
        !h.finished ||
        h.finished > now ||
        now - h.finished > 600000 ||
        x.session !== current.session ||
        current.agentNode !== x.agentNode
      ) {
        issues.push({ host: id, reason: "missing-stale-or-offline" });
        continue;
      }
      for (const reason of this.inspect(h.result)
        .filter((k) => k !== "runtime-drift")
        .concat(inventoryIssues(x, event.spec, manifestId(packet))))
        issues.push({ host: id, reason });
      hosts.push({
        host: id,
        cert: a.cert,
        session: x.session,
        before: x.windowsNode,
        image: x.running,
      });
    }
    const plan = makePlan(packet, event.release, hosts, t.until, now);
    plan.inspection = run.id;
    return {
      plan,
      digest: hash(JSON.stringify(plan)),
      target: event.spec.node,
      issues,
      ok: !issues.length,
    };
  }
  start(registry, host, run, ticket) {
    const { plan, event } = validateApproval(
      ticket,
      this.gate(),
      this.catalog.commits,
      this.clock(),
    );
    const existing = this.get(plan.id);
    if (existing) {
      check(same(existing.ticket, ticket));
      return runtimeView(existing);
    }
    check(!this.locked());
    const wanted = this.plan(registry, host, run, ticket.event);
    check(
      wanted.ok &&
        same({ ...wanted.plan, id: plan.id, expires: plan.expires }, plan),
      "stale-runtime-plan",
    );
    const hosts = plan.hosts.map((h) => ({
      ...h,
      state: needsUpgrade(h.before, event.spec.node)
        ? "stage"
        : h.before === event.spec.node
          ? "matched"
          : "compatible",
    }));
    return this.save({
      id: plan.id,
      operation: plan.operation,
      created: this.clock(),
      expires: plan.expires,
      manifest: plan.manifest,
      release: event.release,
      target: event.spec.node,
      sha256: event.spec.msi.sha256,
      hosts,
      ticket,
      state: hosts.every((h) => h.state !== "stage") ? "succeeded" : "running",
    });
  }
  allowed(r, registry, host) {
    try {
      validateApproval(
        r.ticket,
        this.gate(),
        this.catalog.commits,
        this.clock(),
      );
      check(
        same(
          targets(registry),
          r.hosts.map((h) => h.host),
        ),
      );
      for (const h of r.hosts) {
        const a = registry.agents[h.host],
          current = host(h.host);
        check(a?.enabled && a.cert === h.cert);
        if (h.state !== "handoff")
          check(
            current.online && current.session === (h.afterSession ?? h.session),
          );
      }
      return true;
    } catch {
      this.halt(r, "hold-or-host-changed");
      return false;
    }
  }
  poll(actor, registry, host) {
    const r = this.get();
    if (!active(r)) return;
    const h = r.hosts.find((x) => x.host === actor);
    if (!h || !["stage", "apply", "handoff", "ack"].includes(h.state))
      return {};
    if (!this.allowed(r, registry, host)) return {};
    if (h.state === "apply") {
      h.state = "handoff";
      h.started = this.clock();
      this.save(r);
    }
    return { runtime: { ticket: r.ticket, action: h.state } };
  }
  record(actor, agent, b, registry, host) {
    exact(b, ["id", "session", "phase", "evidence", "result"]);
    check(uuid(b.id) && uuid(b.session) && typeof b.phase === "string");
    const r = this.get(b.id),
      h = r?.hosts.find((x) => x.host === actor);
    check(h && agent.cert === h.cert);
    const token = hash(JSON.stringify(b));
    if (h.receipts?.includes(token)) return { accepted: true };
    if (!active(r) || !this.allowed(r, registry, host))
      return { accepted: false };
    check(host(actor).session === b.session);
    const e = b.evidence;
    exact(e, ["state", "beforeHash", "code", "rollbackCode"]);
    check(
      [
        "staged",
        "waiting",
        "complete",
        "blocked",
        "rolled-back",
        "reboot",
        "uncertain",
      ].includes(e.state) &&
        (e.beforeHash === null || digest(e.beforeHash)) &&
        [e.code, e.rollbackCode].every(
          (n) => n === null || Number.isSafeInteger(n),
        ),
    );
    if (["blocked", "reboot", "rolled-back", "uncertain"].includes(e.state)) {
      h.evidence = e;
      h.state = e.state;
      this.halt(r, "inspect-helper");
      return { accepted: true };
    }
    check(b.phase === h.state && digest(e.beforeHash));
    if (h.state === "stage") {
      check(
        e.state === "staged" && b.session === h.session && b.result === null,
      );
      h.beforeHash = e.beforeHash;
      h.state = "staged";
    } else if (h.state === "handoff") {
      check(
        e.state === "waiting" &&
          e.code === 0 &&
          e.beforeHash === h.beforeHash &&
          b.session !== h.session,
      );
      const issues = this.inspect(b.result),
        x = b.result.runtime;
      check(
        !issues.length &&
          !inventoryIssues(
            x,
            { node: r.target, helper: helperVersion },
            r.manifest,
          ).length &&
          x.session === b.session &&
          x.running === h.image &&
          x.agentNode === r.target,
      );
      h.afterSession = b.session;
      h.after = x.windowsNode;
      h.state = "ack";
    } else {
      check(
        h.state === "ack" &&
          b.session === h.afterSession &&
          e.state === "complete" &&
          e.code === 0 &&
          e.beforeHash === h.beforeHash &&
          b.result === null,
      );
      h.state = "complete";
      h.finished = this.clock();
    }
    (h.receipts ??= []).push(token);
    h.evidence = e;
    if (
      !r.hosts.some((a) =>
        ["stage", "apply", "handoff", "ack"].includes(a.state),
      )
    ) {
      const next = r.hosts.find((a) => a.state === "staged");
      if (next) next.state = "apply";
      else r.state = "succeeded";
    }
    this.save(r);
    return { accepted: true };
  }
}
