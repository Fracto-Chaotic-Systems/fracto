import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual as same } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import {
  check,
  exact,
  flight,
  uuid,
  pin,
  bounded,
  localPath,
  policy,
  jsonFile,
  hash,
} from "./common.mjs";
import { drift } from "./jobs.mjs";
import {
  empty,
  tree,
  api,
  inspect,
  sharing,
  repositories,
  matchesImageNode,
} from "./inspect.mjs";
import {
  authorize,
  maintenance,
  stages,
  validateStep,
  fingerprint,
} from "./workflow.mjs";

export function checkTicket(home, ticket) {
  exact(ticket, ["plan", "signature", "host", "stage", "lease", "job"]);
  const { plan, signature, host, stage, lease, job } = ticket;
  const { id, ip } = jsonFile(home, "identity");
  const { catalog } = policy(home);
  check(
    host === id &&
      Object.hasOwn(flight, id) &&
      flight[id] === ip &&
      catalog.release === plan.release &&
      uuid(lease) &&
      Number.isInteger(stage),
  );
  authorize(
    plan,
    signature,
    () => maintenance(home, plan.release, Date.now()),
    Date.now(),
  );
  check(
    plan.members[id] === pin(fs.readFileSync(path.join(home, "agent.crt"))),
  );
  const step = stages[plan.operation][stage]?.find((s) => s.host === host);
  check(step && (step.name === "track" ? uuid(job) : job === null));
  return step;
}

export async function frozenSummary(dir, info, commits, tools, m3, live) {
  const file = (n) => localPath(dir, n + ".json");
  for (const n of ["survey", "sources", "audit"]) file(n);
  const set = await tools.loadSurvey(dir);
  const r = set.report,
    s = bounded(file("sources"));
  m3.frozenEvidence(set, info, commits);
  check(
    r.before.paused &&
      same(r.before, live) &&
      same(s.frozen, live) &&
      same(s.codes, [...r.state.roots].sort()),
  );
  return {
    installation: fingerprint(info),
    image: info.image,
    member: hash(r.state.server),
    audit: r.audit_sha256,
    survey: await tools.hashFile(file("survey")),
    sources: await tools.hashFile(file("sources")),
    windows: s.windows,
    codes: s.codes,
    inventory: r.before.inventory.total,
    missingSources: r.missingSources,
    outbox: r.state.outbox.reduce((n, o) => n + o.n, 0),
    qualified: true,
    paused: true,
    holds: 0,
  };
}
export async function track(job, level, namespace, get, until) {
  while (Date.now() < until) {
    const { job: j } = await get("terrain-cache/jobs/" + job);
    check(
      j.id === job &&
        j.level === level &&
        j.namespace === namespace &&
        j.total > 0 &&
        j.total <= 4096,
    );
    if (j.status !== "running") {
      check(
        j.status === "completed" &&
          j.processed === j.total &&
          !j.failed &&
          !j.held,
      );
      return { job };
    }
    await wait(3000);
  }
  throw Error("job-timeout");
}
export async function resumeLevel(level, proof, read, run) {
  let p = await read();
  if (p.fresh.last === level - 1) {
    await run("probe");
    p = await read();
    check(same(p.flight_preview, proof));
    await run("admit");
    p = await read();
  }
  check(p.fresh.last === level && same(p.fresh.extensions.at(-1), proof));
  return proof;
}
async function execute(home, ticket) {
  const { host, plan, job } = ticket,
    { context: c, level, release } = plan;
  const { name } = checkTicket(home, ticket);
  const { catalog } = policy(home),
    machine = jsonFile(home, "machine"),
    { root, backup, context } = machine,
    ip = flight[host];
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  process.chdir(root);
  const run = (bin, args) =>
    execFileSync(bin, args, {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      shell: false,
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 1024 * 1024,
      timeout: Math.max(1, plan.expires - Date.now()),
    }).trim();
  const docker = (...args) => run("docker", args);
  const guard = () => {
    checkTicket(home, ticket);
    tree(root, catalog);
  };
  const node = (file, ...args) => {
    guard();
    return run(process.execPath, ["scripts/" + file, ...args]);
  };
  const mesh = (...args) => node("mesh_m3.mjs", ...args);
  const next = (action) => mesh(action, "--level-" + level);
  const get = (route) => api(3004, route, ip);
  const production = () => get("mesh-production");
  const ok = { ok: true };
  const offline = [
    "rehearse",
    "restored",
    "initialize",
    "receipts",
    "arm",
    "armed",
    "start",
  ].includes(name);
  if (offline) {
    const r = empty("ok");
    repositories(r, root, catalog);
    check(
      same(r.local, catalog.commits) &&
        same(r.remote, catalog.commits) &&
        [r.clean, r.git, r.deployment, r.marker].every((x) => x === "ok"),
    );
  } else {
    let r = await inspect(home, "host.inspect");
    if (plan.operation === "mesh.start" && name === "verify") {
      const until = Math.min(plan.expires, Date.now() + 180000);
      while (r.ready !== "ok" && Date.now() < until) {
        await wait(5000);
        r = await inspect(home, "host.inspect");
      }
    }
    check(!drift(r, catalog, "host.inspect").length);
  }
  guard();
  check(
    docker("context", "show") === context &&
      /^(npipe|unix):/.test(
        docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}"),
      ),
  );
  const load = (n) => import(pathToFileURL(localPath(root, "scripts", n)));
  const tools = await load("prepare_mesh.mjs"),
    m3 = await load("mesh_m3.mjs");
  const info = tools.installation(offline);
  check(
    info.host === ip &&
      info.image ===
        bounded(localPath(root, ".git", "fracto-build.json")).image &&
      docker("image", "inspect", "--format", "{{.Id}}", "fracto:local") ===
        info.image &&
      matchesImageNode(
        JSON.parse(
          docker(
            "image",
            "inspect",
            "--format",
            "{{json .Config.Env}}",
            info.image,
          ),
        ),
      ),
  );
  const frozen = c.frozen?.[host];
  if (frozen && plan.operation !== "mesh.freeze")
    check(frozen.installation === fingerprint(info));
  if (offline) tools.offline(info);
  const managed = fs.existsSync(path.join(root, ".fracto-production.json"));
  const service = (action) => {
    if (managed) {
      const controller = localPath(
        root,
        ".fracto-managed",
        "manage-production.mjs",
      );
      check(
        hash(fs.readFileSync(controller)) === machine.controller,
        "unapproved-controller",
      );
      node("managed_production.js", action);
    } else {
      guard();
      docker("compose", "-f", "compose.yaml", action, "fracto");
    }
  };
  const tmp = localPath(root, "tmp");
  const surveyId = name === "freeze" ? plan.id : c.surveyId;
  if (surveyId) check(uuid(surveyId));
  const survey = surveyId ? "m3-" + surveyId : machine.survey;
  const dir = () => {
    check(typeof survey === "string" && /^m3-[A-Za-z0-9_-]+$/.test(survey));
    return localPath(tmp, survey);
  };
  const dest = () => {
    check(
      backup &&
        path.isAbsolute(backup) &&
        fs.realpathSync.native(backup) === backup &&
        !backup.includes(","),
    );
    const rel = path.relative(root, backup);
    check(path.isAbsolute(rel) || rel.startsWith(".." + path.sep));
    const id = plan.operation === "mesh.rehearse" ? plan.id : c.backupId;
    check(uuid(id));
    return path.join(backup, "m3-" + id);
  };
  if (["report", "ready", "freeze", "confirm", "stop"].includes(name)) {
    // The peer may already be offline after the shared confirm barrier.
    const m = name === "stop" ? null : await inspect(home, "mesh.check");
    if (m) check(m.reason === "ok" && m.mesh?.idle && m.mesh.sharing === "ok");
    else check((await sharing(ip)) === "ok");
    if (name === "ready") return ok;
    if (name === "freeze") mesh("freeze", path.join(tmp, survey), "--pause-v1");
    const summary = await frozenSummary(
      dir(),
      info,
      catalog.commits,
      tools,
      m3,
      await tools.live(ip),
    );
    if (m) check(same(summary.codes, m.mesh.codes));
    if (name === "report" || name === "freeze") return summary;
    check(same(summary, frozen) && !fs.existsSync(dest()));
    const { report, snapshot } = await tools.loadSurvey(dir());
    const budget = tools.budget(report, snapshot.records.length, 0);
    const disk = fs.statfsSync(backup);
    check(
      budget.restoreFits &&
        disk.bavail * disk.bsize >= budget.copy + budget.reserve,
    );
    if (managed)
      check(
        machine.controller ===
          hash(
            fs.readFileSync(
              localPath(root, ".fracto-managed", "manage-production.mjs"),
            ),
          ),
      );
    if (name === "confirm") return summary;
    service("stop");
    tools.offline(info);
    return ok;
  }
  const json = (base, n) =>
    bounded(localPath(base, n + ".json"), 4 * 1024 * 1024);
  if (offline) {
    const folder = dir();
    for (const n of ["audit", "survey", "sources"])
      check(
        (await tools.hashFile(localPath(folder, n + ".json"))) === frozen[n],
      );
    if (name === "rehearse")
      node("prepare_mesh.mjs", "rehearse", folder, dest());
    if (["rehearse", "restored", "initialize"].includes(name)) {
      const archive = dest();
      check(fs.realpathSync.native(archive) === archive);
      const b = json(archive, "backup"),
        restore = json(archive, "rehearsal");
      m3.backupEvidence(json(folder, "survey"), b, restore);
      check(
        (await tools.hashFile(localPath(archive, "rollback.tar"))) === b.sha256,
      );
      docker("volume", "inspect", restore.volume);
      if (name !== "initialize") return { sha256: b.sha256 };
      check(c.backups[host] === b.sha256);
      mesh("initialize", folder, archive, "--create-empty");
      return json(folder, "receipt");
    }
    const proof = json(folder, "receipt");
    check(same(proof, c.receipts[host]));
    const peer = c.receipts[host === "lab98" ? "lab182" : "lab98"];
    const roster = m3.pair([proof, peer], release);
    if (name === "receipts") return proof;
    if (name === "arm") {
      const file = path.join(folder, "peer-" + plan.id + ".json");
      fs.writeFileSync(file, JSON.stringify(peer), { flag: "wx", mode: 0o600 });
      mesh("arm", folder, file, "--next-start-v2");
    }
    const config = localPath(root, "config", "mesh-m3");
    check(
      same(json(config, "roster"), roster) &&
        same(json(config, "launch"), {
          host: ip,
          mode: "fresh-level-3",
          release,
          windows: frozen.windows,
        }),
    );
    if (name === "start") {
      tools.offline(info);
      service("start");
      return ok;
    }
    return { sha256: fingerprint(roster) };
  }
  const roster = Object.keys(flight).map((id) => c.receipts[id].receipt);
  const config = localPath(root, "config", "mesh-m3");
  check(
    same(json(config, "roster"), roster) &&
      same(json(config, "launch"), {
        host: ip,
        mode: "fresh-level-3",
        release,
        windows: frozen.windows,
      }),
  );
  if (name === "track")
    return track(job, level, roster[0].namespace, get, plan.expires);
  if (["verify", "assigned", "position"].includes(name)) {
    const deadline = Math.min(Date.now() + 120000, plan.expires);
    for (;;) {
      try {
        if (name !== "position") mesh("verify");
        const p = await production(),
          i = await get("mesh_inventory"),
          policy = await api(3005, "mesh-levels/status", ip, {});
        const n = p.fresh.last,
          assigned = [policy.local, ...policy.members].some((m) =>
            m.levels.includes(n),
          );
        const stamp = m3.launchGate(
          ip,
          roster,
          release,
          { policy, p, i },
          assigned,
        );
        if (name === "position" && n === level)
          check(same(stamp.extensions.at(-1), c.proof));
        return validateStep(
          plan,
          { host, name },
          {
            level: n,
            assigned,
            ready: i.levels.find((r) => r.level === n)?.ready ?? 0,
            total: stamp.counts[n],
            coverage: stamp.coverage,
          },
        );
      } catch {
        if (Date.now() >= deadline) throw Error("verification-failed");
        await wait(3000);
      }
    }
  }
  if (name === "probe" || name === "preview") {
    if (name === "probe") next("probe");
    return (await production()).flight_preview;
  }
  if (name === "resume") return resumeLevel(level, c.proof, production, next);
  if (name === "admit") {
    check(same((await production()).flight_preview, c.proof));
    next("admit");
    return (await production()).fresh.extensions.at(-1);
  }
  if (name === "assign") {
    next("assign");
    return ok;
  }
  if (name === "begin") {
    const out = next("begin");
    const id = out.match(
      /Submitted level \d+ job ([a-f0-9-]{36}) and paused further discovery\./,
    )?.[1];
    check(uuid(id));
    return { job: id };
  }
  check(name === "audit");
  const out = next("audit");
  const file = out.match(/\b(m3-audit-\d+-\d+\.json)\b/)?.[1];
  check(file?.startsWith("m3-audit-" + level + "-"));
  return { sha256: await tools.hashFile(localPath(tmp, file)) };
}
if (import.meta.filename === process.argv[1]) {
  try {
    const home = process.argv[2],
      ticket = JSON.parse(fs.readFileSync(0, "utf8"));
    const step = checkTicket(home, ticket);
    const result = validateStep(ticket.plan, step, await execute(home, ticket));
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.exitCode = 1;
  }
}
