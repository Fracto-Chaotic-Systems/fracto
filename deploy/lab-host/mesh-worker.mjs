import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual as same } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import {
  check,
  digest,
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
  cachedLevel3,
  collectCurrent,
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
  if (["mesh.prepare", "mesh.activate"].includes(plan.operation))
    check(catalog.workflows.includes(plan.operation), "fresh-catalog-required");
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
// Fixed offline probe run in the installed image, with no network, no
// configuration mount and only read-only index and numerical volumes.
export async function stoppedLevel3(probe, vacant, base = "/var/lib/fracto") {
  const fs = await import("node:fs");
  const { load_tile_index_cache, validate_tile_index_cache } =
    await import("@fracto/sdk/FractoTileIndexCache.js");
  const { default: tiles } = await import("@fracto/sdk/FractoIndexedTiles.js");
  const { fingerprint } = validate_tile_index_cache().metadata;
  if (load_tile_index_cache().fingerprint !== fingerprint)
    throw Error("stale-index");
  const codes = new Set();
  for (const column of tiles.get_set_level("indexed", 3).columns) {
    for (const { short_code: c } of column.tiles) {
      if (!/^[01][0-3]{2}$/.test(c) || codes.has(c))
        throw Error("invalid-index");
      codes.add(c);
    }
  }
  const result = await probe(
    base,
    async () => ({
      source_id: JSON.stringify({
        source_generation: "remote-default",
        index_fingerprint: fingerprint,
        source_mode: "remote-cache",
      }),
      availability: Object.fromEntries(
        Array.from({ length: 32 }, (_, n) => {
          const c = n.toString(4).padStart(3, "0");
          return [c, codes.has(c)];
        }),
      ),
    }),
    true,
  );
  const root = base + "/tiles/meshes-v2";
  const entry = fs.lstatSync(root, { throwIfNoEntry: false });
  if (!entry) return { ...result, store: null };
  if (vacant || !entry.isDirectory()) throw Error("occupied-or-unsafe-store");
  // Hash the complete newly created empty store, including the closed
  // journal and sidecars. Never open an unknown database for writing.
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256");
  let bytes = 0;
  for (const file of fs.readdirSync(root, { recursive: true }).sort()) {
    const item = root + "/" + file;
    const stat = fs.lstatSync(item);
    hash.update(JSON.stringify([file, stat.isDirectory()]));
    if (stat.isDirectory()) continue;
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (bytes += stat.size) > 64 * 1024 * 1024
    )
      throw Error("unexpected-store");
    hash.update(createHash("sha256").update(fs.readFileSync(item)).digest());
  }
  for (const file of [
    "fresh-v2.json",
    "inventory.sqlite",
    ".fracto-mesh-store.json",
  ])
    if (!fs.lstatSync(root + "/" + file).isFile())
      throw Error("incomplete-store");
  return { ...result, store: hash.digest("hex") };
}

export function stoppedArgs(info, vacant = true) {
  const args = [
    "run",
    "--rm",
    "--network=none",
    "--pull=never",
    "--read-only",
    "--no-healthcheck",
  ];
  for (const key of ["tiles", "index"]) {
    const volume = info.volumes[key];
    check(/^[\w.-]+$/.test(volume));
    args.push(
      "--mount",
      "type=volume,src=" +
        volume +
        ",dst=/var/lib/fracto/" +
        key +
        ",readonly,volume-nocopy",
    );
  }
  return [
    ...args,
    "--entrypoint",
    "node",
    info.image,
    "--max-old-space-size=16384",
    "--input-type=module",
    "-e",
    "console.log(JSON.stringify(await (" +
      stoppedLevel3.toString() +
      ")(" +
      cachedLevel3.toString() +
      "," +
      JSON.stringify(vacant) +
      ")))",
  ];
}

export function matchInputs(expected, actual) {
  check(
    same(expected.codes, actual.codes) &&
      ["source", "windows", "generator"].every(
        (k) => digest(expected[k]) && expected[k] === actual[k],
      ) &&
      [actual.issues, actual.invalid, actual.cold].every(
        (a) => Array.isArray(a) && !a.length,
      ) &&
      Number.isSafeInteger(actual.free) &&
      actual.free >= expected.required,
    "level-three-inputs-changed",
  );
}
export function checkStopped(expected, actual, store = null) {
  matchInputs(expected, actual);
  check(
    actual.store === store && (store === null || digest(store)),
    "occupied-or-changed-store",
  );
  check(
    typeof actual.generation === "string" &&
      /^[a-zA-Z0-9_-][\w.-]*$/.test(actual.generation),
    "invalid-generation",
  );
  return actual.generation;
}
function exclusive(file, data) {
  fs.writeFileSync(file, JSON.stringify(data), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}

export async function freshStep({
  home,
  ticket,
  name,
  tools,
  m3,
  info,
  guard,
  docker,
  service,
  root,
  get = api,
}) {
  const { host, plan } = ticket,
    { context: c, release } = plan;
  const f = c.frozen[host],
    ip = flight[host];
  const preparing = plan.operation === "mesh.prepare";
  const id = preparing ? plan.id : c.preparation;
  check(uuid(id) && info.image === f.image);
  const config = path.join(localPath(root, "config"), "mesh-m3");
  const seal = path.join(home, "fresh-" + id + ".json");
  const absent = () =>
    check(!fs.lstatSync(config, { throwIfNoEntry: false }), "already-armed");
  const installation = fingerprint(info);
  check(new Set(Object.values(info.volumes)).size === 3, "overlapping-volumes");
  m3.inspect(info);
  if (name === "recheck" || name === "stop") {
    absent();
    const live = await tools.live(ip);
    check(
      live.paused &&
        !live.job &&
        !live.hold &&
        !live.discovery &&
        !live.workers.active &&
        !live.workers.waiting,
    );
    const { local } = await get(3005, "mesh-levels/status", ip, {});
    check(uuid(local.id));
    const proof = { installation, member: local.id };
    let sample;
    const current = await collectCurrent(
      { codes: f.codes, paused: true },
      info,
      live,
      async () => {
        const code =
          "console.log(JSON.stringify(await (" +
          cachedLevel3.toString() +
          ")()))";
        sample = JSON.parse(
          docker("exec", info.id, "node", "--input-type=module", "-e", code)
            .split("\n")
            .at(-1),
        );
        check(
          same(sample.codes, plan.context.frozen[host].codes),
          "p1-coverage-changed",
        );
        return sample;
      },
      async () =>
        same(info, tools.installation(false)) &&
        same(live, await tools.live(ip)),
      get,
    );
    check(current.issues.length === 0, "live-guard-failed");
    matchInputs(plan.context.frozen[host], sample);
    check(
      current.state === f.state && Date.now() < c.validUntil,
      "repeat-readiness",
    );
    if (name === "recheck") return proof;
    check(same(jsonFile(home, "step-" + id + "-0").result, proof));
    guard();
    service("stop");
    tools.offline(info);
    return { ok: true };
  }
  const probe = (vacant = false) => {
    guard();
    tools.offline(info);
    const result = JSON.parse(
      docker(...stoppedArgs(info, vacant))
        .split("\n")
        .at(-1),
    );
    tools.offline(info);
    return result;
  };
  const before = jsonFile(home, "step-" + id + "-0").result;
  check(installation === before.installation);
  if (preparing) {
    absent();
    check(!fs.lstatSync(seal, { throwIfNoEntry: false }));
    const generation = checkStopped(f, probe(true));
    if (name === "vacant") return { ok: true };
    check(name === "initialize");
    guard();
    tools.offline(info);
    const output = docker(...m3.initArgs(info, release, generation));
    const receipt = JSON.parse(output.split("\n").at(-1));
    const proof = {
      host: ip,
      image: info.image,
      audit: c.binding,
      windows: f.windows,
      roots: f.codes,
      receipt,
    };
    validateStep(plan, { host, name }, proof);
    check(receipt.server !== before.member);
    const after = probe();
    check(
      digest(after.store) && checkStopped(f, after, after.store) === generation,
    );
    exclusive(seal, { proof, store: after.store });
    return proof;
  }
  check(f.member === before.member && f.installation === installation);
  const { proof, store } = bounded(seal);
  check(digest(store) && same(proof, c.receipts[host]));
  const peer = c.receipts[host === "lab98" ? "lab182" : "lab98"];
  const roster = m3.pair([proof, peer], release);
  checkStopped(f, probe(), store);
  if (name === "receipts" || name === "arm") absent();
  if (name === "receipts") return proof;
  if (name === "arm") {
    guard();
    m3.armPair(proof, peer, info, release);
  }
  check(
    same(bounded(localPath(config, "roster.json")), roster) &&
      same(bounded(localPath(config, "launch.json")), {
        host: ip,
        mode: "fresh-level-3",
        release,
        windows: f.windows,
      }),
  );
  if (name === "start") {
    guard();
    tools.offline(info);
    service("start");
    return { ok: true };
  }
  check(name === "arm" || name === "armed");
  return { sha256: fingerprint(roster) };
}

// Check the owner that backs the live HTTP inventory and level policy.
// This only reads the v2 journal. No synthetic mesh or test grant is written.
export async function runningStore(base = "/var/lib/fracto/tiles") {
  const fs = await import("node:fs");
  const { DatabaseSync } = await import("node:sqlite");
  const root = base + "/meshes-v2";
  const file = root + "/inventory.sqlite";
  if (
    !fs.lstatSync(root).isDirectory() ||
    !fs.lstatSync(file).isFile() ||
    fs.lstatSync(file).nlink !== 1
  )
    throw Error("unsafe-v2-store");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const read = db.prepare(
      "SELECT value FROM inventory_values WHERE collection=? AND key=?",
    );
    const get = (collection, key) =>
      JSON.parse(read.get(collection, key).value);
    const stamp = get("meta", "fresh-v2");
    const policy = get("mesh-production-settings", "policy-v1");
    return {
      schema: get("meta", "schema"),
      epoch: get("meta", "epoch"),
      stamp,
      owner: get("meta", "flight-owner"),
      members: get("meta", "fresh-members"),
      server: policy.server_id,
      levels: policy.levels,
      queue: get("mesh-targets", stamp.namespace),
      empty:
        !db.prepare("SELECT 1 FROM meshes LIMIT 1").get() &&
        !db.prepare("SELECT 1 FROM mesh_level_claims LIMIT 1").get(),
    };
  } finally {
    db.close();
  }
}
export function verifyEmptyStore(db, inventory, stamp, roster, server) {
  check(
    db.schema === 2 &&
      db.empty &&
      uuid(db.epoch) &&
      db.epoch === inventory.inventory_epoch &&
      inventory.total === 0 &&
      inventory.namespace === stamp.namespace &&
      same(db.stamp, stamp) &&
      db.owner === roster[0].server &&
      db.server === server &&
      same(db.levels, []) &&
      same(db.members, roster.map((r) => r.server).sort()) &&
      db.queue.paused === true &&
      same(db.queue.targets, [
        { id: "flight", first: 3, last: 3, region: null },
      ]),
    "wrong-active-store",
  );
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
  const fresh = ["mesh.prepare", "mesh.activate"].includes(plan.operation);
  const offline = [
    "vacant",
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
    if (
      ["mesh.start", "mesh.activate"].includes(plan.operation) &&
      name === "verify"
    ) {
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
  if (
    frozen &&
    plan.operation !== "mesh.freeze" &&
    plan.operation !== "mesh.prepare"
  )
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
  if (fresh && name !== "verify")
    return freshStep({
      home,
      ticket,
      name,
      tools,
      m3,
      info,
      guard,
      docker,
      service,
      root,
    });
  const tmp = () => localPath(root, "tmp");
  const surveyId = name === "freeze" ? plan.id : c.surveyId;
  if (surveyId) check(uuid(surveyId));
  const survey = surveyId ? "m3-" + surveyId : machine.survey;
  const dir = () => {
    check(typeof survey === "string" && /^m3-[A-Za-z0-9_-]+$/.test(survey));
    return localPath(tmp(), survey);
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
    if (name === "freeze")
      mesh("freeze", path.join(tmp(), survey), "--pause-v1");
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
        if (fresh) {
          check(
            i.total === 0 &&
              i.ready === 0 &&
              !p.assigned_levels.length &&
              !p.fresh.extensions?.length,
          );
          check(
            info.image === frozen.image && (await sharing(ip, true)) === "ok",
          );
          const actual = JSON.parse(
            docker(
              "exec",
              info.id,
              "node",
              "--input-type=module",
              "-e",
              "console.log(JSON.stringify(await (" +
                cachedLevel3.toString() +
                ")(undefined,undefined,true)))",
            )
              .split("\n")
              .at(-1),
          );
          matchInputs(frozen, actual);
        }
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
        if (fresh) {
          const code =
            "console.log(JSON.stringify(await (" +
            runningStore.toString() +
            ")()))";
          const db = JSON.parse(
            docker("exec", info.id, "node", "--input-type=module", "-e", code),
          );
          verifyEmptyStore(
            db,
            i,
            stamp,
            roster,
            c.receipts[host].receipt.server,
          );
        }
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
  return { sha256: await tools.hashFile(localPath(tmp(), file)) };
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
