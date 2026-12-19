// H5 has a separate authority and journal. A deployment never enters this path.
import fs from "node:fs";
import { persistRun } from "./common.mjs";
import path from "node:path";
import { randomUUID, createPublicKey } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual as same } from "node:util";
import {
  check,
  exact,
  bounded,
  localPath,
  hash,
  pin,
  digest,
  uuid,
  marker,
  repos,
  jsonFile,
  policy,
} from "./common.mjs";
import {
  activeApplication,
  releaseTrust,
  maintenanceWindow,
  hashOf,
  image,
} from "./release.mjs";
import { seal, unseal, manifestId, runtimeHome } from "./runtime.mjs";
import { bundleVersion, current, installed } from "./listener.mjs";
import { liveCheck } from "./listener-fleet.mjs";
import { api } from "./inspect.mjs";

export function verifyReboot(ticket, trust, now = Date.now()) {
  const w = trust.automation;
  check(
    !w?.routine || ![w.approver?.n, w.dispatch?.n].includes(w.routine.n),
    "separate-reboot-keys-required",
  );
  check(
    !trust.nodeApprover ||
      ![w?.approver?.n, w?.dispatch?.n].includes(trust.nodeApprover.n),
    "separate-reboot-keys-required",
  );
  check(
    w?.approver?.n &&
      w.dispatch?.n &&
      new Set([w.approver.n, w.dispatch.n, trust.approver.n, trust.publisher.n])
        .size === 4,
    "separate-reboot-keys-required",
  );
  const p = unseal(ticket, w.approver);
  exact(p, [
    "operation",
    "id",
    "release",
    "commits",
    "manifest",
    "window",
    "expires",
    "hosts",
  ]);
  check(
    p.operation === "host.reboot" &&
      uuid(p.id) &&
      marker(p.commits) === p.release &&
      digest(p.manifest) &&
      Array.isArray(p.hosts) &&
      p.hosts.length > 0 &&
      p.hosts.length <= 32,
  );
  const roster = p.hosts.map((h) => h.id);
  const window = maintenanceWindow(trust, "reboot", roster, now);
  check(
    same(window, p.window) &&
      window.start <= now &&
      Number.isSafeInteger(p.expires) &&
      p.expires > now &&
      p.expires <= Math.min(window.end, now + 3600000) &&
      new Set(roster).size === roster.length,
    "outside-reboot-window",
  );
  for (const h of p.hosts) {
    exact(h, ["id", "cert", "session", "boot", "bundle", "image"]);
    check(
      /^[a-z][a-z0-9-]{1,31}$/.test(h.id) &&
        digest(h.cert) &&
        uuid(h.session) &&
        digest(h.boot) &&
        digest(h.bundle) &&
        image(h.image),
    );
  }
  return p;
}
export function assertHealth(health, commits) {
  check(
    health.status === "ready" &&
      uuid(health.startup_id) &&
      repos.slice(1).every((n) => health.services?.[n] === "healthy") &&
      Object.values(health.services).every((x) => x === "healthy") &&
      repos.every((n) => {
        const r = health.build_info?.repositories?.[n];
        return r?.revision === commits[n] && r.dirty === false;
      }),
    "unhealthy-services",
  );
  return hash(health.startup_id);
}
const view = (r) => ({
  id: r.plan.id,
  operation: r.plan.operation,
  release: r.plan.release,
  state: r.state,
  issue: r.issue,
  ok: r.state === "succeeded",
  done: r.state !== "running",
  hosts: r.hosts.map(({ challenge, ...host }) => host),
});
export class Reboots {
  constructor(deploy, clock = Date.now) {
    this.deploy = deploy;
    this.db = deploy.db;
    this.clock = clock;
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS reboots(id TEXT PRIMARY KEY,body TEXT)",
    );
  }
  save(r) {
    persistRun(this.db, "reboots", r);
    return view(r);
  }
  halt(r, reason) {
    r.state = "blocked";
    r.issue = reason;
    r.blocked = this.clock();
    return this.save(r);
  }
  get(id) {
    const row = id
      ? this.db.prepare("SELECT body FROM reboots WHERE id=?").get(id)
      : this.db
          .prepare("SELECT body FROM reboots ORDER BY rowid DESC LIMIT 1")
          .get();
    if (!row) return;
    const r = JSON.parse(row.body);
    if (
      r.state === "running" &&
      this.clock() >= Math.min(r.plan.expires, r.deadline)
    )
      this.halt(r, "reboot-timeout");
    return r;
  }
  locked() {
    return ["running", "blocked"].includes(this.get()?.state);
  }
  status(id) {
    const r = this.get(id);
    return r && view(r);
  }
  cancel(id) {
    const r = this.get(id);
    check(r?.state === "running");
    return this.halt(r, "operator-stop");
  }
  plan(registry, host) {
    check(!this.locked() && !this.deploy.locked());
    const t = this.deploy.gate(),
      now = this.clock(),
      ids = this.deploy.roster(registry);
    const window = maintenanceWindow(t, "reboot", ids, now);
    check(
      now >= window.start && window.end - now > 600000,
      "outside-reboot-window",
    );
    const event = activeApplication(this.deploy.home, this.deploy.catalog);
    const manifest = manifestId(this.deploy.packet(event.release));
    check(
      event.kind === "fracto.release.v1" && manifest === hashOf(event),
      "verified-deployment-required",
    );
    const hosts = ids.map((id) => {
      const x = host(id),
        c = x.lastCheck,
        info = x.listener?.info;
      check(
        registry.agents[id]?.enabled &&
          x.online &&
          !x.busy &&
          x.listener?.readiness === "approval-required" &&
          info?.version === bundleVersion &&
          info.session === x.session &&
          c?.deployment &&
          now - c.at < 600000 &&
          c.at <= now &&
          !c.issues.length &&
          same(c.deployment.commits, event.commits) &&
          c.runtime.session === x.session &&
          c.runtime.manifest === manifest &&
          c.runtime.running === c.runtime.record &&
          c.runtime.imageNode === event.spec.node &&
          image(c.runtime.running),
        "fresh-healthy-inspection-required",
      );
      return {
        id,
        cert: registry.agents[id].cert,
        session: x.session,
        boot: x.boot,
        bundle: info.digest,
        image: c.runtime.running,
      };
    });
    this.deploy.verifyBundles(hosts);
    const plan = {
      operation: "host.reboot",
      id: randomUUID(),
      release: event.release,
      commits: event.commits,
      manifest,
      window,
      expires: Math.min(window.end, now + 3600000),
      hosts,
    };
    return { ok: true, plan, digest: hashOf(plan) };
  }
  start(registry, host, ticket) {
    const plan = verifyReboot(ticket, this.deploy.gate(), this.clock());
    const prior = this.get(plan.id);
    if (prior) {
      check(same(prior.ticket, ticket));
      return view(prior);
    }
    const fresh = this.plan(registry, host).plan;
    check(
      same({ ...fresh, id: plan.id, expires: plan.expires }, plan) &&
        plan.expires <= fresh.expires,
      "stale-reboot-approval",
    );
    return this.save({
      plan,
      ticket,
      state: "running",
      index: 0,
      phase: "probe",
      deadline: this.clock() + 240000,
      hosts: plan.hosts.map((h) => ({
        id: h.id,
        before: h.boot,
        state: "queued",
      })),
    });
  }
  guard(r, registry, host) {
    try {
      verifyReboot(r.ticket, this.deploy.gate(), this.clock());
      this.deploy.verifyBundles(r.plan.hosts);
      check(
        !this.deploy.locked() &&
          same(
            this.deploy.roster(registry),
            r.hosts.map((h) => h.id),
          ),
      );
      for (const [i, h] of r.plan.hosts.entries()) {
        const x = host(h.id),
          a = registry.agents[h.id],
          done = r.hosts[i];
        check(
          a?.enabled &&
            a.cert === h.cert &&
            x.listener?.info?.digest === h.bundle,
        );
        if (i === r.index && r.phase === "waiting") continue;
        check(
          x.online &&
            x.listener.readiness === "approval-required" &&
            x.boot === (done.after ?? h.boot) &&
            x.session === (done.session ?? h.session),
        );
      }
      return true;
    } catch {
      this.halt(r, "hold-revocation-or-drift");
      return false;
    }
  }
  poll(actor, registry, host) {
    const r = this.get();
    if (r?.state !== "running" || !this.guard(r, registry, host)) return {};
    const h = r.plan.hosts[r.index],
      x = host(actor);
    if (h.id !== actor) return {};
    if (r.phase === "waiting") {
      if (
        x.boot === h.boot ||
        x.session === h.session ||
        x.seen <= r.hosts[r.index].intent
      )
        return {};
      if (x.listener.readiness !== "approval-required") return {};
    }
    return { reboot: { ticket: r.ticket, phase: r.phase } };
  }
  record(actor, registry, host, b) {
    exact(b, ["id", "session", "phase", "startup", "challenge"]);
    check(uuid(b.id) && uuid(b.session));
    const r = this.get(b.id);
    if (r?.state !== "running" || !this.guard(r, registry, host)) return {};
    const i = r.index,
      h = r.plan.hosts[i],
      s = r.hosts[i],
      x = host(actor),
      now = this.clock();
    check(
      h.id === actor &&
        x.session === b.session &&
        x.online &&
        b.phase === r.phase,
    );
    if (b.startup === null) {
      this.halt(r, "local-check-failed");
      return {};
    }
    check(digest(b.startup));
    if (r.phase === "probe") {
      s.state = "drained";
      s.startup = b.startup;
      if (++r.index === r.hosts.length) {
        r.index = 0;
        r.phase = "arm";
      }
      r.deadline = now + 240000;
    } else if (r.phase === "arm") {
      check(uuid(b.challenge) && s.startup === b.startup && !s.intent);
      if (r.plan.expires - now < 180000) {
        this.halt(r, "insufficient-window");
        return {};
      }
      s.intent = now;
      s.state = "intent";
      s.challenge = b.challenge;
      r.phase = "waiting";
      r.deadline = now + 900000;
      this.save(r);
      // The caller signs only after the transaction has committed. A lost
      // response leaves this host waiting and can never generate a second permit.
      return {
        permit: {
          kind: "fracto.reboot.once.v1",
          id: r.plan.id,
          approval: manifestId(r.ticket),
          host: actor,
          boot: h.boot,
          session: h.session,
          challenge: b.challenge,
          expires: now + 15000,
        },
      };
    } else if (r.phase === "waiting") {
      check(
        x.boot !== h.boot &&
          x.session !== h.session &&
          x.seen > s.intent &&
          x.listener.readiness === "approval-required" &&
          b.startup !== s.startup,
        "stale-boot",
      );
      s.after = x.boot;
      s.session = x.session;
      s.started = b.startup;
      s.state = "healthy";
      s.finished = now;
      r.index++;
      if (r.index === r.hosts.length) {
        r.phase = "final";
        r.index = 0;
      } else r.phase = "arm";
      r.deadline = now + 240000;
    } else {
      check(r.phase === "final" && s.started === b.startup);
      s.state = "verified";
      if (++r.index === r.hosts.length) r.state = "succeeded";
      r.deadline = now + 240000;
    }
    this.save(r);
    return { accepted: true };
  }
  // Closing a failed run never authorizes a restart. Wait out all grants.
  closeBlocked(id, registry, host) {
    const r = this.get();
    check(
      r?.state === "blocked" &&
        r.plan.id === id &&
        this.clock() > r.plan.expires &&
        same(
          this.deploy.roster(registry),
          r.hosts.map((h) => h.id),
        ),
    );
    for (const h of r.plan.hosts) {
      const x = host(h.id),
        last = x.lastCheck;
      check(
        registry.agents[h.id]?.enabled &&
          registry.agents[h.id].cert === h.cert &&
          x.online &&
          !x.busy &&
          last?.at > r.plan.expires &&
          last.at <= this.clock() &&
          this.clock() - last.at < 600000 &&
          last.runtime.session === x.session &&
          last.runtime.manifest === r.plan.manifest &&
          last.runtime.running === h.image &&
          !last.issues.length &&
          same(last.deployment.commits, r.plan.commits),
        "manual-recovery-required",
      );
    }
    r.state = "closed";
    return this.save(r);
  }
}
export function signPermit(home, permit) {
  const key = fs.readFileSync(localPath(home, "reboot-dispatch.key"));
  check(
    createPublicKey(key).export({ format: "jwk" }).n ===
      jsonFile(home, "deployment").automation.dispatch.n,
  );
  return seal(permit, key);
}

export function rebootBootId(home) {
  if (
    !fs.existsSync(path.join(home, "deployment.json")) ||
    !jsonFile(home, "deployment").automation?.reboot
  )
    return null;
  const id = execFileSync(
    path.join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-File", localPath(home, "boot-id.ps1")],
    { timeout: 15000, encoding: "utf8", windowsHide: true },
  ).trim();
  check(digest(id), "unknown-boot");
  return id;
}
export async function rebootAgent(
  home,
  { ticket, phase },
  boot,
  session,
  send,
  inspect,
  validate,
) {
  const { catalog } = policy(home),
    { id, ip } = jsonFile(home, "identity");
  const root = path.join(process.env.ProgramData, "FractoReboot");
  const gate = () => {
    check(digest(boot), "unknown-boot");
    const t = releaseTrust(home, catalog);
    const plan = verifyReboot(ticket, t);
    const h = plan.hosts.find((x) => x.id === id);
    check(
      h &&
        h.cert === pin(fs.readFileSync(path.join(home, "agent.crt"))) &&
        h.bundle === current(home) &&
        installed(home, h.bundle) &&
        hashOf(activeApplication(home, catalog)) === plan.manifest &&
        !fs.existsSync(path.join(root, "HOLD")) &&
        !fs.existsSync(path.join(runtimeHome(), "HOLD")),
      "reboot-held",
    );
    const keys = bounded(localPath(root, "reboot-trust.json"));
    check(
      keys.reboot === true &&
        keys.h4 === true &&
        keys.group === plan.window.group &&
        same(
          keys.hosts,
          plan.hosts.map((x) => x.id),
        ) &&
        keys.start === plan.window.start &&
        keys.end === plan.window.end,
    );
    check(
      keys.host === id &&
        keys.cert === h.cert &&
        keys.freeze === false &&
        keys.until >= plan.expires &&
        keys.approver.n === t.automation.approver.n &&
        keys.dispatch.n === t.automation.dispatch.n,
    );
    return { plan, h, t };
  };
  const run = JSON.parse(Buffer.from(ticket.body, "base64")).id;
  check(uuid(run));
  const report = (startup, challenge = null) =>
    send("rebootresult", { id: run, session, phase, startup, challenge });
  let ready = false;
  try {
    const { plan, h, t } = gate();
    const prior = ["arm", "probe"].includes(phase);
    check(
      prior
        ? boot === h.boot && session === h.session
        : boot !== h.boot && session !== h.session,
    );
    const app = activeApplication(home, catalog);
    const result = await inspect();
    check(
      validate(result, app) &&
        result.runtime.running === h.image &&
        result.runtime.manifest === plan.manifest &&
        result.runtime.session === session,
    );
    await liveCheck(home, app);
    const startup = assertHealth(await api(3001, "readyz", ip), plan.commits);
    gate();
    if (phase !== "arm") {
      if (!prior) {
        const intent = bounded(localPath(root, run + ".used"));
        check(
          intent.boot === h.boot &&
            intent.id === run &&
            intent.approval === manifestId(ticket),
        );
      }
      return await report(startup);
    }
    const post = (message) => {
      gate();
      const file = localPath(root, "request.json");
      check(fs.lstatSync(file).isFile());
      fs.writeFileSync(file, JSON.stringify(message), {
        flag: "w",
        flush: true,
      });
    };
    const request = { ticket, session, boot, host: id, time: Date.now() };
    post(request);
    const status = path.join(root, "challenge.json");
    for (let i = 0; i < 90; i++) {
      await wait(1000);
      if (!fs.existsSync(status)) continue;
      const c = bounded(localPath(root, "challenge.json"));
      if (c.id !== run || c.expires < Date.now() + 5000 || !uuid(c.nonce))
        continue;
      await liveCheck(home, app);
      gate();
      ready = true;
      const { permit } = await report(startup, c.nonce);
      const grant = unseal(permit, t.automation.dispatch);
      check(
        grant.id === run &&
          grant.host === id &&
          grant.challenge === c.nonce &&
          grant.expires > Date.now(),
      );
      post({ ...request, permit });
      return;
    }
    throw Error("no-helper");
  } catch {
    // Readiness may lag the initial authenticated post-boot heartbeat.
    if (!ready && phase !== "waiting") await report(null);
  }
}
