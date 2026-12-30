import { verifyApplication } from "./listener.mjs";
import { randomUUID } from "node:crypto";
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
  repos,
  marker,
  uuid,
  pin,
  bounded,
  localPath,
  policy,
  jsonFile,
  hash,
  write,
} from "./common.mjs";
import { drift } from "./jobs.mjs";
import {
  cleanCheckout,
  cleanScripts,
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
  priorRelease,
  populatedFiles,
  deploymentPaused,
  managedMesh,
  persistentProduction,
  candidate,
  cleanRelease,
  checkCleanApplication,
  cleanGate,
  authorize,
  maintenance,
  planSteps,
  validateStep,
  fingerprint,
  handoffStages,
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
      (plan.operation === candidate
        ? plan.context.scope.application
        : plan.context.authority
          ? cleanRelease
          : catalog.release) === plan.release &&
      uuid(lease) &&
      Number.isInteger(stage),
  );
  authorize(
    plan,
    signature,
    () =>
      plan.context.authority
        ? cleanGate(home)
        : maintenance(home, plan.release, Date.now()),
    Date.now(),
  );
  check(
    plan.members[id] === pin(fs.readFileSync(path.join(home, "agent.crt"))),
  );
  if (plan.context.authority) checkCleanApplication(home, id, plan);
  if (["mesh.prepare", "mesh.activate"].includes(plan.operation))
    check(
      plan.context.authority || catalog.workflows.includes(plan.operation),
      "fresh-catalog-required",
    );
  const step = planSteps(plan)[stage]?.find((s) => s.host === host);
  if (plan.context.reverify) verifyLocalStart(home, plan, host);
  check(step && (step.name === "track" ? uuid(job) : job === null));
  return step;
}

// Require this agent's durable receipts from the same startup, even after
// an agent restart. No recovery ticket can run a start or write a store.
export function verifyLocalStart(home, plan, host) {
  const { reverify, preparation, receipts } = plan.context;
  check(
    plan.operation === "mesh.activate" && uuid(reverify) && uuid(preparation),
  );
  const seal = bounded(localPath(home, "fresh-" + preparation + ".json"));
  check(
    digest(seal.store) && same(seal.proof, receipts[host]),
    "wrong-store-receipt",
  );
  for (const [stage, name] of ["receipts", "arm", "armed", "start"].entries()) {
    const saved = jsonFile(home, "step-" + reverify + "-" + stage);
    check(
      saved.id === reverify && saved.stage === stage && saved.result,
      "missing-start-receipt",
    );
    validateStep(plan, { host, name }, saved.result);
  }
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
export async function track(job, level, namespace, get, until, sleep = wait, now = Date.now) {
  let processed = -1, lastProgress = now();
  while (until === null || now() < until) {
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
    if (until === null) {
      if (j.processed > processed) {
        processed = j.processed;
        lastProgress = now();
        process.send?.("progress");
      } else if (now() - lastProgress >= 3600000) {
        throw Error("job-stalled");
      }
    }
    await sleep(3000);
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
        !db.prepare("SELECT 1 FROM mesh_level_claims LIMIT 1").get() &&
        (!db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='mesh_outbox'",
          )
          .get() ||
          !db.prepare("SELECT 1 FROM mesh_outbox LIMIT 1").get()),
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

// The reviewed checkout predates the exported inspect/armPair functions.
// Keep the adapter in the signed listener and resolve config from enrollment.
export function cleanAdapter(root, m3, tools, docker, guard) {
  return {
    ...m3,
    inspect(info) {
      const [container] = JSON.parse(docker("container", "inspect", info.id));
      m3.checkInstall(info, container);
      const normalize = (p) => p.replaceAll("\\", "/").toLowerCase();
      const target = normalize(localPath(root, "config"));
      const linux = target.replace(/^([a-z]):\//, "$1/");
      const bind = container.Mounts.find(
        (m) => m.Destination === "/app/config",
      );
      check(
        bind.Type === "bind" &&
          bind.RW === false &&
          [
            target,
            "/run/desktop/mnt/host/" + linux,
            "/host_mnt/" + linux,
          ].includes(normalize(bind.Source)),
        "config-bind-drift",
      );
    },
    armPair(local, peer, info, release) {
      check(
        release === cleanRelease &&
          local.host === info.host &&
          local.image === info.image,
      );
      const roster = m3.pair([local, peer], release);
      const dest = path.join(localPath(root, "config"), "mesh-m3");
      const vacant = () => {
        guard();
        tools.offline(info);
        check(!fs.lstatSync(dest, { throwIfNoEntry: false }), "already-armed");
      };
      vacant();
      const tmp = dest + "-" + randomUUID();
      fs.mkdirSync(tmp);
      exclusive(path.join(tmp, "roster.json"), roster);
      exclusive(path.join(tmp, "launch.json"), {
        host: info.host,
        mode: "fresh-level-3",
        release,
        windows: local.windows,
      });
      vacant();
      fs.renameSync(tmp, dest);
    },
  };
}
async function cleanRouting(info, commits, docker, addresses = Object.values(flight)) {
  const inside = JSON.parse(
    docker(
      "exec",
      info.id,
      "node",
      "--input-type=module",
      "-e",
      "const get=async s=>(await fetch('http://127.0.0.1:'+s,{redirect:'error',signal:AbortSignal.timeout(5000)})).json();console.log(JSON.stringify([(await get('3001/readyz')).startup_id,(await get('3004/mesh_inventory')).inventory_epoch]))",
    ),
  );
  const h = await api(3001, "readyz", info.host),
    i = await api(3004, "mesh_inventory", info.host);
  check(
    h.status === "ready" &&
      h.startup_id &&
      i.inventory_epoch &&
      same(inside, [h.startup_id, i.inventory_epoch]),
    "routing-changed",
  );
  for (const ip of addresses) {
    const res = await fetch("http://" + ip + ":3000/api/main/healthz", {
      headers: { Connection: "close" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    check(res.ok);
    const peer = await res.json();
    check(
      peer.status === "ready" &&
        Object.entries(commits).every(
          ([k, v]) =>
            peer.build_info.repositories[k]?.revision === v &&
            peer.build_info.repositories[k].dirty === false,
        ),
      "peer-application-changed",
    );
  }
}
export async function cleanLevel3({
  name,
  host,
  roster,
  m3,
  frozen,
  guard,
  sample,
  saveAudit,
  get = api,
  peerRequest = fetch,
}) {
  const ip = flight[host],
    owner = host === "lab98",
    peer = "http://" + (owner ? flight.lab182 : flight.lab98) + ":3000";
  const headers = { "X-Fracto-Mesh-Client": randomUUID() };
  const call = (route, body) =>
    get(
      3004,
      route,
      ip,
      body,
      headers,
      route === "mesh-work/audit" ? 600000 : 120000,
    );
  const p = await call("mesh-production"),
    i = await call("mesh_inventory"),
    policy = await get(3005, "mesh-levels/status", ip, {});
  const assigned = [policy.local, ...policy.members].some((m) =>
    same(m.levels, [3]),
  );
  const stamp = m3.launchGate(
    ip,
    roster,
    cleanRelease,
    { p, i, policy },
    assigned,
  );
  check(
    // Require the pinned store identity independently of legacy sharing.
    stamp.release === cleanRelease &&
      stamp.first === 3 &&
      stamp.last === 3 &&
      !stamp.extensions?.length &&
      same(p.fresh, stamp) &&
      i.namespace === stamp.namespace,
    "wrong-flight-state",
  );
  const res = await peerRequest(peer + "/api/tiles/mesh-production", {
    headers: { Origin: peer, ...headers, Connection: "close" },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  check(res.ok);
  const other = await res.json();
  check(
    same(other.fresh, stamp) &&
      other.enabled &&
      !other.assignment_pending &&
      !other.job &&
      other.workers.active === 0 &&
      other.workers.waiting === 0 &&
      other.queue.paused === true &&
      same(other.queue.targets, p.queue.targets) &&
      !other.queue.run &&
      !other.queue.counting &&
      !other.queue.scanning &&
      same(other.assigned_levels, owner || !assigned ? [] : [3]) &&
      !other.invalid &&
      !other.stale &&
      (!owner ||
        !other.ready ||
        (assigned &&
          m3.replicaInventory(other, stamp, [3]) &&
          other.ready <= i.ready)),
    "peer-not-paused",
  );
  if (["verify", "assigned"].includes(name)) return;
  check(owner && ["assign", "begin", "audit"].includes(name), "wrong-owner");
  const ready = i.levels.find((r) => r.level === 3)?.ready ?? 0,
    count = stamp.counts[3];
  check(count === frozen.codes.length);
  guard();
  if (name === "assign") {
    check(!assigned && ready === 0);
    const result = await get(
      3005,
      "mesh-levels/save",
      ip,
      {
        levels: [3],
        request_id: randomUUID(),
        expected_revision: policy.local.revision,
        membership_revision: policy.local.membership_revision,
      },
      headers,
      120000,
    );
    check(result.operation?.phase === "committed", "assignment-incomplete");
    return { ok: true };
  }
  check(assigned);
  if (name === "begin") {
    const disk = p.performance?.resources;
    check(
      ready < count &&
        disk?.free > disk.reserve + 2 ** 31 + 1250000 * (count - ready),
      "level-three-capacity",
    );
    matchInputs(frozen, sample());
    guard();
    const job = await m3.submitLevel(p, count - ready, call);
    check(uuid(job));
    return { job };
  }
  check(ready === count);
  const audit = await call("mesh-work/audit", { level: 3 });
  check(
    audit.passed &&
      audit.namespace === stamp.namespace &&
      audit.level === 3 &&
      audit.levels[0].indexed === count,
    "audit-failed",
  );
  saveAudit(audit);
  return { sha256: fingerprint(audit) };
}
async function execute(home, ticket) {
  const { host, plan, job } = ticket,
    { context: c, level, release } = plan;
  const step = checkTicket(home, ticket);
  const { name } = step;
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
      timeout: persistentProduction(plan) ? 86400000 : Math.max(1, plan.expires - Date.now()),
    }).trim();
  const docker = (...args) => run("docker", args);
    if (managedMesh(plan.operation)) {
      const timings = {};
    try {
      if (plan.operation === candidate && c.scope.action === "activate")
        return await activateV3(home, ticket, step, root, docker);
      if (plan.operation === candidate && c.scope.action === "deploy")
          return await deployV3(home, ticket, step, root, docker, timings);
      return await runAutomatic(home, ticket, step, root, docker);
    } catch (error) {
      const transient =
        error.name === "TimeoutError" ||
        error.message === "fetch failed" ||
        ["peer-offline", "inventory-changed"].includes(error.message);
      if (error.message === "job-stalled" && persistentProduction(plan))
        return { issue: "job-stalled", retry: true };
      return {
        issue: transient
          ? "service-unavailable"
          : /^[a-z0-9-]{1,90}$/.test(error.message)
            ? error.message
            : "check-" + step.name,
          retry: transient,
          ...(Object.keys(timings).length ? {timings} : {}),
      };
    }
  }
  const clean = c.authority ? cleanGate(home).clean : null;
  const guard = () => {
    checkTicket(home, ticket);
    if (clean) cleanScripts(root);
    else tree(root, catalog);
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
  let application;
  if (offline) {
    const r = empty("ok");
    repositories(r, root, catalog);
    if (clean) cleanCheckout(root, r, catalog, clean.tools);
    else
      check(
        same(r.local, catalog.commits) &&
          same(r.remote, catalog.commits) &&
          [r.clean, r.git, r.deployment, r.marker].every((x) => x === "ok"),
      );
  } else {
    let r = await inspect(home, "host.inspect");
    // Retry an unavailable Git read only before work. Never retry a
    // mismatched revision, host action or submitted production job.
    if (clean && r.git === "unavailable" && Date.now() + 60000 < plan.expires) {
      await wait(3000);
      r = await inspect(home, "host.inspect");
    }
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
    if (clean) {
      cleanCheckout(root, r, catalog, clean.tools);
      application = r.local;
      check(
        same(r.local, r.running) &&
          r.runtime.imageNode === "22.24.0" &&
          drift(r, catalog, "host.inspect").every((x) => x.name === "fracto"),
        "application-drift",
      );
    } else check(!drift(r, catalog, "host.inspect").length);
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
    original = await load("mesh_m3.mjs"),
    m3 = clean ? cleanAdapter(root, original, tools, docker, guard) : original;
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
  if (clean) {
    check(info.image === frozen.image);
    if (!fresh || name === "verify") m3.inspect(info);
    if (name === "recheck") await cleanRouting(info, application, docker);
  }
  if (
    frozen &&
    plan.operation !== "mesh.freeze" &&
    plan.operation !== "mesh.prepare"
  )
    check(frozen.installation === fingerprint(info));
  if (offline) tools.offline(info);
  const managed = fs.existsSync(path.join(root, ".fracto-production.json"));
  const service = (action) => {
    if (clean) {
      check(["start", "stop"].includes(action) && digest(info.id));
      guard();
      check(
        same(tools.installation(action === "start"), info),
        "container-changed",
      );
      return docker("container", action, info.id);
    }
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
  const level3 = () =>
    cleanLevel3({
      name,
      host,
      roster,
      m3,
      frozen,
      guard,
      saveAudit: (audit) =>
        exclusive(
          path.join(tmp(), "m3-audit-3-" + Date.now() + ".json"),
          audit,
        ),
      sample: () =>
        JSON.parse(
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
        ),
    });
  const route = () => cleanRouting(info, application, docker);
  if (clean && ["assign", "begin", "audit"].includes(name)) {
    await route();
    return level3();
  }
  if (name === "track")
    return track(job, level, roster[0].namespace, get, plan.expires);
  if (["verify", "assigned", "position"].includes(name)) {
    const deadline = Math.min(Date.now() + 120000, plan.expires);
    for (;;) {
      try {
        if (clean) {
          await route();
          await level3();
        } else if (name !== "position") mesh("verify");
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
            info.image === frozen.image &&
              (clean || (await sharing(ip, true)) === "ok"),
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

// Runs inside the already selected container. No data or host paths are
// supplied by the operator. Only the bounded digest leaves the machine.
export async function flightSnapshot(
  level,
  mode,
  base = "/var/lib/fracto/tiles",
  request = fetch,
  version = 2,
) {
  const { DatabaseSync } = await import("node:sqlite");
  const { statfsSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const v3 = version === 3;
  const receiptsOnly = v3 && mode === "receipts";
  const directory = base + (v3 ? "/meshes-v3" : "/meshes-v2");
  const db = new DatabaseSync(directory + "/inventory.sqlite", {
    readOnly: true,
  });
  try {
    const meta = (k) =>
      JSON.parse(
        db
          .prepare(
            "SELECT value FROM inventory_values WHERE collection='meta' AND key=?",
          )
          .get(k)?.value ?? "null",
      );
    const space = statfsSync(base);
    const result = {
      audit: meta("flight-audit"),
      revision: meta("revision"),
      inodes: space.ffree,
      free: space.bavail * space.bsize,
    };
    if (!receiptsOnly && mode !== "manifest" && mode !== "v3") return result;
    const { gunzipSync } = await import("node:zlib");
    const decode = receiptsOnly ? null : v3
      ? (await import("@fracto/sdk/terrain/MeshV3.js")).decode_terrain_bytes_v3
      : (await import("@fracto/sdk/terrain/MeshV2.js")).decode_terrain_bytes_v2;
    const stamp = meta(v3 ? "fresh-v3" : "fresh-v2"),
      page = db.prepare(
        `SELECT m.*,v.value FROM meshes m LEFT JOIN inventory_values v
    ON v.collection='validations' AND v.key=m.code WHERE m.level=? AND m.code>? ORDER BY m.code LIMIT 512`,
      );
    const sources = createHash("sha256"),
      coverage = createHash("sha256"),
      windows = createHash("sha256"),
      manifest = createHash("sha256");
    let bytes = 0,
      count = 0,
      after = "";
    function* entries() {
      for (;;) {
        const rows = page.all(level, after);
        if (!rows.length) return;
        yield* rows;
        after = rows.at(-1).code;
      }
    }
    for (const row of entries()) {
      count++;
      const code = row.code;
      if (!/^[01][0-3]{2,33}$/.test(code) || code.length !== level)
        throw Error("invalid-code");
      try {
        // Publication and transfer already validated the payload. Compare
        // their recorded checksums without reading the files a second time.
        const sha = row.sha256;
        const receipt = JSON.parse(row.value);
        let m;
        if (!receiptsOnly) {
          const response = await request(
            "http://127.0.0.1:3004/meshes/" + code +
              (v3 ? "?profile=3&namespace=" + stamp.namespace : ""),
            { redirect: "error", signal: AbortSignal.timeout(15000) },
          );
          if (!response.ok) throw Error();
          const data = Buffer.from(await response.arrayBuffer());
          if (data.length !== row.bytes ||
              createHash("sha256").update(data).digest("hex") !== sha) throw Error();
          m = (await decode(gunzipSync(data, { maxOutputLength: 16777216 }))).metadata;
        }
        if (
          (m &&
            (m.short_code !== code ||
              m.namespace !== stamp.namespace ||
              m.source_generation !== stamp.source ||
              m.neighbor_mask !== row.neighbor_mask ||
              m.window_sha256 !== row.window_sha256)) ||
          row.namespace !== stamp.namespace ||
          row.status !== "ready" ||
          !/^[a-f0-9]{64}$/.test(sha) ||
          !Number.isSafeInteger(row.bytes) || row.bytes <= 0 ||
          !/^[a-f0-9]{64}$/.test(row.window_sha256) ||
          receipt.version !== version ||
          receipt.neighbor_mask !== row.neighbor_mask ||
          receipt.namespace !== row.namespace ||
          receipt.sha256 !== sha ||
          receipt.window_sha256 !== row.window_sha256
        )
          throw Error();
        if (m) sources.update(code + " " + m.source_sha256 + "\n");
        coverage.update(code + "\n");
        windows.update(code + " " + row.window_sha256 + "\n");
        manifest.update(code).update(Buffer.from(sha, "hex"));
        bytes += row.bytes;
      } catch {
        return { issue: "invalid-mesh-" + code };
      }
    }
    if (result.revision !== meta("revision"))
      return { issue: "inventory-changed" };
    return {
      ...result,
      ...(mode === "v3" && { sources: sources.digest("hex") }),
      coverage: coverage.digest("hex"),
      windows: windows.digest("hex"),
      digest: manifest.digest("hex"),
      bytes,
      count,
    };
  } finally {
    db.close();
  }
}
export function flightBudget(disk, stat, missing, inputs = 0, queued = 0) {
  check(
    [
      missing,
      inputs,
      queued,
      disk?.free,
      disk?.reserve,
      stat.free,
      stat.inodes,
    ].every((n) => Number.isSafeInteger(n) && n >= 0),
    "unknown-capacity",
  );
  // Count each possible cached input once. Missing replica rows already
  // include deliveries in flight, so reserve the larger of the two.
  check(
    Math.min(disk.free, stat.free) >
      disk.reserve +
        2 ** 31 +
        Math.max(queued, missing * 1250000) +
        inputs * 1250000 && stat.inodes > missing + inputs + 128,
    "insufficient-capacity",
  );
}
function autoReceipt(count, digest, revision, bytes = 0, job = null) {
  return { count, digest, revision: fingerprint(revision), bytes, job };
}
function assignedThrough(n) {
  return Array.from({ length: n - 2 }, (_, i) => i + 3);
}
// The legacy diagnostic enumerates only levels four and five.
export async function differingCodes(level, local, peer) {
  check([4, 5].includes(level));
  const size = 2 * 4 ** (level - 1);
  const differences = [];
  for (let start = 0; start < size; start += 32) {
    const page = Array.from({ length: 32 }, (_, offset) =>
      (start + offset).toString(4).padStart(level, "0"),
    );
    const route = "tile_availability?short_codes=" + page.join(",");
    const [a, b] = await Promise.all([local(route), peer(route)]);
    for (const code of page) {
      const left = a.availability?.[code],
        right = b.availability?.[code];
      check(
        typeof left === "boolean" && typeof right === "boolean",
        "bad-index-" + code,
      );
      if (left !== right)
        differences.push((left ? "owner" : "replica") + "-" + code);
    }
  }
  return differences;
}
export async function automaticStep({
  step,
  plan,
  roster,
  m3,
  read,
  remote,
  call,
  compareIndex,
  saveCoverage,
  snapshot,
  saveProof,
  setLimit,
  saveAudit,
  guard,
  trackJob,
}) {
  const { level: n, name, host } = step,
    owner = host === "lab98",
    ip = flight[host];
  const { scope } = plan.context;
  let { p, i, policy } = await read();
  const remoteState = await remote();
  const s = p.fresh;
  const v3 = scope.v3;
  const release = v3?.release ?? cleanRelease;
  if (v3) {
    for (const state of [p, remoteState])
      check(
        state.fresh?.schema === 3 &&
          state.fresh.run === v3.run &&
          state.fresh.proof === v3.proof &&
          state.replication?.settings.maxLevel === state.fresh.last,
        "wrong-v3-flight",
      );
    check(i.profile?.version === 3 && plan.level <= 34, "invalid-v3-flight");
  } else check(s?.schema !== 3 && plan.level <= 5, "expected-v2-flight");
  const role = owner ? "send" : "receive";
  const settings = p.replication?.settings;
  check(
    p.enabled &&
      s?.namespace === scope.namespace &&
      s.release === release &&
      s.first === 3 &&
      s.last <= plan.level &&
      settings?.enabled &&
      settings.revision === "flight" &&
      settings.direction === role &&
      !p.rollout?.browserPrefix &&
      !p.assignment_pending &&
      !p.invalid &&
      !p.stale &&
      !i.invalid &&
      !i.stale,
    "invalid-local-flight",
  );
  check(
    remoteState.enabled &&
      remoteState.fresh?.namespace === s.namespace &&
      remoteState.fresh.release === s.release &&
      remoteState.queue.paused &&
      !remoteState.job &&
      !remoteState.invalid &&
      !remoteState.stale &&
      remoteState.replication?.settings.direction ===
        (owner ? "receive" : "send"),
    "check-peer-flight",
  );
  check(
    !p.replication.stats.conflicts && !remoteState.replication.stats.conflicts,
    "replication-conflict",
  );
  const row = () => i.levels.find((r) => r.level === n)?.ready ?? 0;
  const receipt = (digest, count = s.counts[n]) =>
    autoReceipt(count, digest, policy.local.revision);
  const grant = [policy.local, ...policy.members].find(
    (x) => x.id === roster[0].server,
  )?.levels;
  check(grant?.includes(3), "missing-owner-grant");
  let recoveredJob = null;
  // A lost submission reply may leave discovery open or a live owner job.
  if (name === "produce" && owner && s.last === n && grant.includes(n)) {
    if (!p.queue.paused) {
      guard();
      check(
        (
          await call("mesh-work/targets", {
            action: "pause",
            revision: p.queue.revision,
          })
        ).paused,
        "discovery-open",
      );
      ({ p, i, policy } = await read());
    }
    if (p.job) {
      check(
        p.job.level === n && p.job.namespace === s.namespace && uuid(p.job.id),
        "unrelated-job",
      );
      recoveredJob = p.job.id;
      await trackJob(recoveredJob);
      ({ p, i, policy } = await read());
    }
  }
  const assigned = grant.includes(s.last);
  m3.launchGate(ip, roster, release, { p, i, policy }, assigned);
  const proof = s.extensions?.find((e) => e.level === n);
  const verify = async () => {
    const count = s.counts[n];
    if (owner && p.replication.stats.pending)
      return { issue: "waiting-replication", retry: true };
    if (row() !== count) {
      if (!owner && row() < count)
        return { issue: "waiting-replication", retry: true };
      throw Error("missing-owner-mesh");
    }
    const manifest = await snapshot(n, v3 ? "receipts" : "manifest");
    check(!manifest.issue, manifest.issue);
    check(
      manifest.revision === i.revision &&
        manifest.count === count &&
        manifest.coverage === (n === 3 ? roster[0].coverage : proof.coverage) &&
        (!proof || manifest.windows === proof.windows),
      "manifest-mismatch",
    );
    return autoReceipt(count, manifest.digest, i.revision, manifest.bytes);
  };
  if (name === "baseline") {
    const other = remoteState.fresh;
    const primary = owner ? s : other,
      replica = owner ? other : s;
    check(
      same(primary, replica) ||
        (replica.last === primary.last + 1 &&
          same(m3.extension(primary, replica.extensions.at(-1)), replica)),
      "seed-mismatch",
    );
    flightBudget(p.performance.resources, await snapshot(n, "space"), 0);
    check(settings.maxLevel <= plan.level, "unexpected-limit");
  }
  if (name === "baseline" || name === "compare") return verify();
  if (name === "limit") {
    check(
      !p.job && !p.workers.active && settings.maxLevel <= plan.level,
      "unexpected-limit",
    );
    if (!v3 && settings.maxLevel !== plan.level) {
      guard();
      await setLimit(plan.level);
      check(
        (await read()).p.replication.settings.maxLevel === plan.level,
        "restart-readiness",
      );
    }
    return receipt(fingerprint(roster));
  }
  if (name === "accept") {
    check(owner && row() === s.counts[n], "incomplete-owner");
    if (s.last > n) return receipt(proof?.coverage ?? roster[0].coverage);
    const key = { level: n, revision: i.revision, coverage: s.coverage };
    const previous = (await snapshot(n, "audit")).audit;
    if (!same(previous, key)) {
      guard();
      const report = await call(
        v3 ? "mesh-work/flight-check" : "mesh-work/audit",
        { level: n },
      );
      saveAudit(report);
      check(
        report.passed &&
          report.level === n &&
          report.namespace === s.namespace &&
          report.levels[0].indexed === row(),
        "audit-failed",
      );
      check(
        same((await snapshot(n, "audit")).audit, key),
        "audit-revision-changed",
      );
    }
    return autoReceipt(row(), fingerprint(key), i.revision);
  }
  check(
    v3 ||
      (settings.maxLevel === plan.level &&
        remoteState.replication.settings.maxLevel === plan.level),
    "ceiling-mismatch",
  );
  if (name === "index") {
    if (v3 && !owner && !proof && n >= 6) {
      const coverage = await remote("mesh-work/next-coverage");
      check(
        coverage.run === s.run &&
          coverage.proof?.level === n &&
          coverage.proof.namespace === s.namespace &&
          coverage.proof.release === release &&
          coverage.proof.previous === s.coverage &&
          digest(coverage.proof.coverage) &&
          (n > 10
            ? typeof coverage.shortcodes === "string" && coverage.shortcodes.length === n * coverage.proof.count
            : typeof coverage.bitmap === "string" &&
          coverage.bitmap.length <= 87384 &&
          Buffer.from(coverage.bitmap, "base64").length ===
            (2 * 4 ** (n - 1)) / 8),
        "invalid-owner-coverage",
      );
      guard();
      saveCoverage(n, coverage);
    }
    const index = proof ?? (await call("mesh-work/next-index"));
    const { windows, ...candidate } = index;
    check(
      index.level === n &&
        index.namespace === s.namespace &&
        index.release === s.release &&
        index.count > 0,
      "bad-next-index",
    );
    if (owner && compareIndex && !(v3 && n >= 6))
      await compareIndex(candidate, remoteState.fresh);
    flightBudget(
      p.performance.resources,
      await snapshot(n, "space"),
      index.count - row(),
      index.count,
    );
    return receipt(fingerprint(candidate), index.count);
  }
  if (name === "warm" || name === "extend") {
    if (proof) return receipt(fingerprint(proof));
    check(s.last === n - 1 && assigned, "unexpected-level");
    guard();
    let preview =
      name === "extend" && p.flight_preview
        ? p.flight_preview
        : await call("mesh-work/probe", { level: n });
    let scanned = 0;
    while (v3 && preview.scanned !== undefined) {
      check(
        preview.level === n &&
          preview.scanned > scanned &&
          preview.scanned < preview.count,
        "bad-scan-progress",
      );
      scanned = preview.scanned;
      guard();
      preview = await call("mesh-work/probe", { level: n });
    }
    check(preview.level === n && digest(preview.windows), "bad-window-proof");
    if (name === "extend") {
      if (!owner && !remoteState.flight_preview)
        return { issue: "preview-lost", retry: true };
      const evidence = m3.approval(
        s,
        n,
        preview,
        remoteState,
        roster.map((r) => r.server),
        ip,
      );
      guard();
      saveProof(n, evidence);
      check(
        same(
          await call("mesh-work/admit", { level: n }),
          m3.extension(s, preview),
        ),
        "unexpected-admission",
      );
    }
    return receipt(fingerprint(preview), preview.count);
  }
  check(proof && s.last >= n, "missing-admission");
  if (s.last > n) return receipt(fingerprint(proof));
  check(same(remoteState.fresh, s), "peer-not-admitted");
  flightBudget(
    p.performance.resources,
    await snapshot(n, "space"),
    s.counts[n] - row(),
  );
  if (name === "position-auto" || name === "granted") {
    if (name === "granted") check(assigned, "grant-missing");
    return receipt(fingerprint([proof, grant, roster]));
  }
  check(owner, "wrong-owner");
  if (name === "grant") {
    if (!assigned) {
      guard();
      const saved = await call("mesh-levels/save", {
        levels: assignedThrough(n),
        request_id: plan.id.slice(0, -2) + n.toString(16).padStart(2, "0"),
        expected_revision: policy.local.revision,
        membership_revision: policy.local.membership_revision,
      });
      check(saved.operation?.phase === "committed", "assignment-incomplete");
    }
    return receipt(fingerprint(proof));
  }
  check(name === "produce" && assigned, "wrong-production-level");
  let job = recoveredJob;
  while (row() < s.counts[n]) {
    const before = row();
    if (job) {
      const peer = await remote();
      check(
        same(peer.fresh, s) &&
          peer.queue.paused &&
          !peer.job &&
          !peer.replication.stats.conflicts &&
          peer.replication.settings.maxLevel === (v3 ? n : plan.level),
        "check-peer-flight",
      );
      flightBudget(
        p.performance.resources,
        await snapshot(n, "space"),
        s.counts[n] - before,
      );
    }
    guard();
    if (!before) await call("mesh-work/verify-windows", { level: n });
    job = await m3.submitLevel(
      p,
      s.counts[n] - before,
      v3
        ? (route, body) =>
            route === "mesh-transforms/jobs"
              ? call("mesh-work/flight-batch", { level: n })
              : call(route, body)
        : call,
    );
    check(uuid(job), "bad-job");
    await trackJob(job);
    ({ p, i, policy } = await read());
    m3.launchGate(ip, roster, release, { p, i, policy }, true);
    check(row() > before, "no-progress");
    if (v3 && row() < s.counts[n])
      return { issue: "batch-complete", retry: true };
  }
  return autoReceipt(row(), fingerprint(proof), i.revision, 0, job);
}
// G6 never edits the running service or its v2 configuration. The only
// writable targets are the fixed sibling and this agent's preparation record.
export async function v3Step({
  home,
  plan,
  host,
  name,
  guard,
  read,
  launch,
  roster,
  invoke,
}) {
  const { scope } = plan.context;
  check(launch.replicaMaxLevel === 5, "unexpected-launch-limit");
  const binding = fingerprint([
    scope.run,
    plan.release,
    plan.members,
    roster,
    scope.profile,
    scope.namespace,
  ]);
  const file = "v3-" + scope.run + ".json";
  const state = async () => {
    const { p, i } = await read();
    v3DeployIdle(p, scope.namespace, true);
    check(
      !p.rollout?.browserPrefix &&
        i.inventory_epoch &&
        i.revision != null &&
        p.fresh.source,
      "unknown-source-state",
    );
    return {
      stamp: p.fresh,
      local: fingerprint([
        i.inventory_epoch,
        i.revision,
        p.queue.revision,
        p.fresh.source,
        launch,
      ]),
    };
  };
  const { stamp, local } = await state();
  const args = {
    source: stamp.source,
    release: plan.release,
    run: scope.run,
    binding,
  };
  const data = await invoke({ ...args, action: "probe" });
  check(
    data.profile === scope.profile &&
      digest(data.proof) &&
      [3, 4, 5].every((level, j) => {
        const w = data.windows?.[j];
        return (
          w?.level === level &&
          w.count === [20, 64, 206][j] &&
          digest(w.windows) &&
          digest(w.coverage) &&
          w.coverage === data.coverage[j] &&
          digest(data.sources[j])
        );
      }),
    "inconsistent-sources",
  );
  const baseline = fingerprint([
    stamp.source,
    data.coverage,
    data.sources,
    data.windows,
  ]);
  const result = {
    baseline,
    local,
    binding,
    proof: data.proof,
    profile: data.profile,
    bytes: data.budget.outputs,
    reserve: Object.values(data.budget).reduce((s, n) => s + n, 0),
    server: null,
    namespace: null,
  };
  const verify = async () => {
    check((await state()).local === local, "changed-local-inventory");
    guard();
  };
  await verify();
  if (scope.action === "check") return result;
  const save = (record) => write(path.join(home, file), record);
  if (name === "v3-probe") {
    save({ plan: plan.id, result });
  } else {
    const saved = bounded(localPath(home, file));
    check(same(saved.result, result), "changed-preparation");
    if (name === "v3-rollback") {
      check(saved.receipt?.binding === binding, "wrong-preparation");
      save({ ...saved, withdrawn: true });
    } else {
      const confirm = name === "v3-confirm";
      check(
        saved.plan === plan.id &&
          !saved.withdrawn &&
          (!confirm || saved.receipt),
        "wrong-preparation",
      );
      const { receipt } = await invoke({
        ...args,
        action: confirm ? "confirm" : "initialize",
        expected: result.proof,
      });
      check(
        receipt.binding === binding &&
          receipt.run === scope.run &&
          receipt.release === plan.release &&
          receipt.proof === result.proof &&
          receipt.paused === true &&
          receipt.namespace !== scope.namespace &&
          (!saved.receipt || same(saved.receipt, receipt)),
        "changed-v3-receipt",
      );
      await verify();
      save({ ...saved, receipt, confirmed: confirm });
      result.server = receipt.server;
      result.namespace = receipt.namespace;
    }
  }
  return result;
}
// The signed listener manifest fixes the release and the root commit. No
// caller-supplied command, path, repository, image or launch setting is used.
export function v3DeployIdle(p, namespace, updated, scope, host) {
  const q = p?.queue;
  const completed = typeof scope?.populated?.operatorPaused === "boolean";
  const operator = completed && (host === "lab98" || typeof scope.populated.replicaPaused === "boolean");
  if (completed) check((host === "lab98" || host === "lab182") &&
    (p?.v3_operator === true) === operator && !q?.waiting, "unexpected-operator-mode");
  const level=scope?.populated?p?.fresh?.last:5;
  const rolling = operator && scope.populated.replicaFiles &&
    Number.isSafeInteger(scope.populated.readyFloor?.[host]);
  const job = p?.job;
  // Between default batches the tab's discovery cursor is only in memory.
  // A refreshed Automate tab reconstructs remaining work from inventory.
  const idleCursor = rolling && !job && q?.run?.finished === false &&
    q.scanning?.id === "default" && p.assigned_levels.includes(q.scanning.level) &&
    !p.blocks?.active && !p.blocks?.queued && !p.blocks?.writing;
  const parked = rolling && job?.paused === true && job.status === "running" &&
    job.target_id === "default" && job.distributed === true && job.namespace === namespace &&
    uuid(job.id) && p.assigned_levels.includes(job.level) && job.leased === 0 && job.clients === 0 &&
    !job.cancelling && !p.blocks?.active && !p.blocks?.queued && !p.blocks?.writing;
  check(Number.isInteger(level)&&level>=3&&level<=34,"wrong-running-v3-store");
  check(
    p?.enabled === true &&
      p.fresh?.namespace === namespace &&
      p.fresh.last === level &&
      q?.paused === (operator ? deploymentPaused(scope, host) : true) &&
      (!q.run || parked || idleCursor || (operator && q.run.finished === true && Number.isSafeInteger(q.run.total) &&
        q.run.total >= 0 && q.run.processed === q.run.total)) &&
      (!q.scanning || idleCursor || (parked && q.scanning.id === job.target_id && q.scanning.level === job.level)) &&
      !q.counting &&
      (!job || parked) &&
      !p.assignment_pending &&
      p.workers?.active === 0 &&
      p.workers.waiting === 0 &&
      p.replication?.settings.maxLevel === level &&
      ["pending", "active", "retrying", "conflicts"].every(k => {
        const count = p.replication.stats[k];
        return count === 0 || (rolling && k !== "conflicts" &&
          Number.isSafeInteger(count) && count > 0);
      }),
    "mesh-not-quiescent",
  );
  if (scope?.populated) {
    const validCount = scope.populated.replicaFiles
      ? operator && Number.isSafeInteger(p.ready) && p.ready >= 0 &&
        p.ready <= Object.values(p.fresh.counts).reduce((a,b)=>a+b,0)
      : p.ready === (level===3?20:Array.from({length:level-3+Number(completed)},(_,i)=>p.fresh.counts[i+3]).reduce((a,b)=>a+b,0));
    check(p.fresh.schema === 3 && p.fresh.proof === scope.populated.proof &&
      p.fresh.run === scope.run && validCount && !p.invalid && !p.stale &&
      same(q.targets, operator ? [{id:"default",first:3,last:34,region:null}] :
        [{id: "flight", first: level, last: level, region: null}]),
      "wrong-running-v3-store");
  } else if (updated) check(p.v3_preparation === 1, "missing-readiness-support");
}
export function v3ReleaseSources(r, release, source) {
  check(
    r.clean === "ok" && r.git === "ok" && r.deployment === "ok",
    "checkout-unavailable",
  );
  check(
    r.marker === "ok" &&
      r.remote.fracto === source &&
      marker(r.remote) === release,
    "release-drift",
  );
}
async function deployV3(home, ticket, step, root, docker, timings) {
  const add = (stage, ms) => { timings[stage] = (timings[stage] || 0) + ms; };
  function timed(stage, fn) {
    const start = performance.now();
    try { return fn(); } finally { add(stage,Math.round(performance.now()-start)); }
  }
  const engine = docker;
  docker = (...args) => timed("engine",()=>engine(...args));
  const { plan, host } = ticket,
    { scope, images } = plan.context;
  const { commits } = verifyApplication(scope.applicationProof, cleanGate(home).publisher, plan.release);
  const ip = flight[host],
    target = plan.release,
    previous = priorRelease(scope, host);
  const guard = () => checkTicket(home, ticket);
  const file = path.join(home, "v3-deploy-" + plan.id + ".json");
  const config = () =>
    [["launch.json"], scope.populated ? ["v3", "roster.json"] : ["roster.json"]].map((parts) =>
      bounded(localPath(root, "config", "mesh-m3", ...parts)),
    );
  const before = config();
  const [launch] = before;
  check(
    launch.host === ip &&
      (scope.populated
        ? launch.mode === "fresh-v3" && launch.replicaMaxLevel === 3 &&
          launch.run === scope.run && launch.proof === scope.populated.proof
        : launch.mode === "fresh-level-3" && launch.replicaMaxLevel === 5),
    "launch-drift",
  );
  const live = async (addr, updated, verifyFiles = false) => {
    const start = performance.now();
    try {return await checkLive(addr,updated,verifyFiles)}
    finally {add(addr === ip ? "local-readiness" : "peer-readiness",Math.round(performance.now()-start))}
  };
  const checkLive = async (addr, updated, verifyFiles) => {
    const origin = "http://" + addr + ":3000";
    async function get(route) {
      const r = await fetch(origin + "/api/" + route, {
        headers: { Origin: origin, Connection: "close" },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      check(r.ok, "service-not-ready");
      return r.json();
    }
    const health = await get("main/healthz");
    const commits = Object.fromEntries(
      repos.map((n) => {
        const row = health.build_info?.repositories?.[n];
        check(row?.dirty === false, "unverified-application");
        return [n, row.revision];
      }),
    );
    const release = marker(commits);
    check(
      health.status === "ready" && release === (updated ? target : priorRelease(scope, addr === flight.lab98 ? "lab98" : "lab182")),
      "unexpected-running-release",
    );
    const p = await get("tiles/mesh-production");
    const operatorMode = typeof scope.populated?.operatorPaused === "boolean";
    v3DeployIdle(p, scope.namespace, updated, scope, addr === flight.lab98 ? "lab98" : "lab182");
    if (scope.populated) {
      check(p.replication.settings.direction === (p.v3_operator ? "both" : addr === flight.lab98 ? "send" : "receive") &&
        (scope.populated.replicaFiles || same(p.assigned_levels, addr === flight.lab98 ? Object.keys(p.fresh.counts).map(Number) : [])), "unexpected-level-grant");
      if (scope.populated.replicaFiles) {
        const expected = addr === flight.lab98 ? scope.populated.files : scope.populated.replicaFiles;
        const floor = scope.populated.readyFloor?.[addr === flight.lab98 ? "lab98" : "lab182"];
        check(await populatedFiles(addr, p.fresh, fetch, true, p, floor, scope.populated.indexes) === expected,
          "changed-mesh-inventory");
        return release;
      }
      // Hash the local store once during preflight and once after restart.
      // Peer checks during the handoff only need current readiness and grants.
      if (verifyFiles)
        check(await populatedFiles(addr, p.fresh, fetch, operatorMode) === scope.populated.files, "changed-mesh-inventory");
    }
    return release;
  };
  const record = () => bounded(localPath(root, ".git", "fracto-build.json"));
  const sources = () => timed("source-check", () => {
    const r = empty("ok");
    repositories(r, root, {
      release: target,
      commits,
    });
    v3ReleaseSources(r, target, commits.fracto);
    return r;
  });
  const machine = jsonFile(home, "machine");
  check(
    docker("context", "show") === machine.context &&
      /^(npipe|unix):/.test(
        docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}"),
      ),
    "wrong-engine",
  );
  const compose = (...args) => docker("compose", "-f", "compose.yaml", ...args);
  check(
    !docker(
      "compose",
      "-f",
      "compose.yaml",
      "-f",
      "compose.dev.yaml",
      "ps",
      "--status",
      "running",
      "-q",
      "fracto-dev",
    ),
    "development-active",
  );
  const managed = fs.existsSync(path.join(root, ".fracto-production.json"));
  const container = () =>
    managed
      ? bounded(localPath(root, ".fracto-production.json"), 2 ** 21).current
          .container_id
      : compose("ps", "-a", "-q", "--no-trunc", "fracto");
  const actual = () => {
    const id = container();
    check(digest(id), "missing-production-container");
    return docker(
      "container",
      "inspect",
      "--format",
      "{{.Image}} {{.State.Running}}",
      id,
    );
  };
  const receipt = (application, image) => ({
    timings,
    application,
    image,
    namespace: scope.namespace,
    paused: deploymentPaused(scope, host),
  });
  const prior = images[host];
  const verifyOld = async (verifyFiles = false) => {
    check(
      actual() === prior + " true" && same(before, config()),
      "production-drift",
    );
    await live(ip, false, verifyFiles);
  };
  const r = sources();
  const saved = fs.existsSync(file)
    ? bounded(localPath(home, path.basename(file)))
    : null;
  if (step.name === "v3-preflight") {
    await verifyOld(true);
    check(
      marker(record().commits) === previous && record().image === prior,
      "previous-image-drift",
    );
    write(file, { target, prior, config: before, managed, local: r.local });
    return receipt(previous, prior);
  }
  check(
    ["v3-build", "v3-deploy"].includes(step.name) &&
      saved?.target === target &&
      saved.prior === prior &&
      same(saved.config, before) &&
      saved.managed === managed,
    "deployment-preflight-required",
  );
  const building = step.name === "v3-build";
  const peer = () =>
    live(host === "lab98" ? flight.lab182 : flight.lab98, host === "lab98");
  if (!building) {
    check(saved.built === record().image && marker(record().commits) === target,
      "missing-prepared-image");
  }
  function command(bin, args, issue, env = {}) {
    guard();
    const start = performance.now();
    try {
      execFileSync(bin, args, {
        cwd: root,
        env: { ...process.env, ...env },
        shell: false,
        windowsHide: true,
        stdio: "ignore",
        timeout: Math.min(5400000, plan.expires - Date.now()),
      });
    } catch {
      throw Error(issue);
    } finally {
      add(issue.replace(/-failed$/, ""), Math.round(performance.now()-start));
    }
  }
  const node = (script, args, issue, env) =>
    command(
      process.execPath,
      [localPath(root, "scripts", script + ".js"), ...args],
      issue,
      env,
    );
  const verifyNew = async () => {
    const build = record();
    check(
      marker(build.commits) === target &&
        actual() === build.image + " true" &&
        same(before, config()),
      "wrong-deployed-image",
    );
    node("production_release", ["ready"], "application-not-ready");
    // Health may turn ready while assignment and inventory load. Poll
    // only the reads, never repeat a stop or a build for this startup lag.
    for (let attempt = 0; ; attempt++) {
      try {
        await live(ip, true, true);
        break;
      } catch (error) {
        if (!scope.populated || attempt >= 29 ||
          !["mesh-not-quiescent", "unexpected-level-grant", "wrong-running-v3-store","unexpected-operator-mode",
            "service-not-ready", "fetch failed"].includes(error.message)) throw error;
        guard();
        await wait(2000);
      }
    }
    return receipt(target, build.image);
  };
  if (
    marker(record().commits) === target &&
    actual() === record().image + " true"
  )
    return verifyNew();
  const stopped = saved.stopping === true && actual() === prior + " false";
  if (building) {
    await verifyOld();
    const paths = Object.keys(r.remote).sort(
      (a, b) => Number(a === "fracto") - Number(b === "fracto"),
    );
    for (const name of paths) {
      check(
        [saved.local[name], r.remote[name]].includes(r.local[name]),
        "checkout-drift",
      );
      if (r.local[name] === r.remote[name]) continue;
      const cwd = name === "fracto" ? root : localPath(root, "servers", name);
      const git = (...args) =>
        command("git", ["-C", cwd, ...args], "git-" + args[0] + "-failed");
      git(
        "fetch",
        "--no-tags",
        "origin",
        "refs/heads/main:refs/remotes/origin/main",
      );
      git("merge-base", "--is-ancestor", r.local[name], r.remote[name]);
      git("merge", "--ff-only", r.remote[name]);
    }
    check(same(sources().local, r.remote), "checkout-drift");
    cleanScripts(root, "v3");
    guard();
    docker("tag", prior, "fracto:retained-" + plan.id);
    node("cold_boot_preflight", ["prod"], "configuration-preflight-failed", {
      FRACTO_PRESERVE_FREEZE: "1",
    });
    node("production_release", ["build"], "application-build-failed");
    await verifyOld();
    const built = record();
    check(marker(built.commits) === target, "unchecked-build");
    write(file, { ...saved, built: built.image });
    return receipt(target, built.image);
  }
  check(
    same(sources().local, r.remote) && marker(record().commits) === target,
    "unchecked-build",
  );
  node("production_release", ["verify-tag"], "wrong-image-tag");
  const review = JSON.parse(
    compose(
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "node",
      "database-init",
      "scripts/initialize_database.js",
      "--review",
    )
      .split("\n")
      .at(-1),
  );
  check(review.pending?.length === 0, "database-migration-required");
  await peer();
  if (!stopped) {
    await verifyOld();
    guard();
    write(file, { ...saved, stopping: true });
    if (managed) node("managed_production", ["stop"], "managed-stop-failed");
    else compose("stop", "fracto");
  }
  check(
    actual() === prior + " false" && same(before, config()),
    "stop-unconfirmed",
  );
  node("windows_host_startup", ["--port", "3001"], "port-startup-failed");
  if (managed) {
    const log = path.join(home, "handoff-" + randomUUID() + ".jsonl");
    try {
      node("managed_production", ["upgrade"], "managed-upgrade-failed", {
        FRACTO_PREPARED_IMAGE: saved.built, FRACTO_HANDOFF_LOG: log,
      });
    } finally {
      try {
        if (fs.statSync(log).size <= 262144) {
          for (const line of fs.readFileSync(log,"utf8").trim().split("\n")) {
            const [stage,ms] = JSON.parse(line);
            if (handoffStages.includes(stage) && Number.isSafeInteger(ms) && ms >= 0 && ms <= 5400000)
              add("child-"+stage,ms);
          }
        }
      } catch { /* Optional counters never hold up a replacement. */ }
      try { fs.unlinkSync(log); } catch { /* no child timings */ }
    }
  }
  else {
    guard();
    compose("up", "-d", "--no-deps", "--no-build", "--pull", "never", "fracto");
  }
  command(
    path.join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      localPath(root, "scripts", "clear_stale_wsl_relays.ps1"),
      "-Mode",
      "prod",
    ],
    "relay-check-failed",
  );
  return verifyNew();
}

// Only the coordinator's successful preparation can supply these identities.
// Reconstruct the peer receipt from the common stamp and the paired IDs.
export function activationFiles(plan, host, saved, roster) {
  const { scope: s, prepared: a } = plan.context,
    r = saved.receipt;
  check(
    s.action === "activate" &&
      saved.plan === a.plan &&
      saved.confirmed === true &&
      !saved.withdrawn &&
      r?.server === a.members[Object.keys(flight).indexOf(host)] &&
      r.paused === true &&
      r.schema === 3 &&
      r.profile?.version === 3 &&
      fingerprint(r.profile) === s.profile &&
      r.source === "remote-default" &&
      r.run === s.run &&
      r.release === plan.release &&
      r.proof === a.proof &&
      r.binding === a.binding &&
      r.namespace === a.namespace &&
      r.first === 3 &&
      r.last === 3 &&
      r.ceiling === 5 &&
      same(r.counts, { 3: 20 }) &&
      a.binding ===
        fingerprint([
          s.run,
          plan.release,
          plan.members,
          roster,
          s.profile,
          s.namespace,
        ]),
    "wrong-prepared-store",
  );
  const { server, paused, ...stamp } = r;
  return {
    server,
    stamp,
    roster: a.members.map((server) => ({ ...r, server })),
    launch: {
      mode: "fresh-v3",
      host: flight[host],
      release: plan.release,
      run: s.run,
      binding: a.binding,
      proof: a.proof,
      replicaMaxLevel: 3,
    },
  };
}

// The first replica boot cannot discover its stopped peer. Its startup
// hold is distinct from an allocation, membership change or active job.
export function verifyReplicaHold(local, server, release) {
  check(
    local?.id === server &&
      local.group_id === "flight-" + release &&
      local.hold === "mesh_policy_starting" &&
      local.pending === false &&
      local.membership_pending === false &&
      local.busy === false &&
      local.members === null &&
      local.membership_revision === null &&
      local.migration === "new" &&
      same(local.levels, []) &&
      same(local.effective_levels, []),
    "not-a-vacant-startup-hold",
  );
}

// Read-only recovery for the signed 1.14.0 run. No synthetic receipts.
// The original agents repeat their full checks once both apps are up.
export async function observePausedReplica(plan, request = fetch) {
  const { prepared, scope } = plan.context;
  const origin = "http://" + flight.lab182 + ":3000";
  const read = async (route, post = false) => {
    const response = await request(origin + "/api/" + route, {
      headers: {
        Origin: origin,
        Connection: "close",
        "Content-Type": "application/json",
      },
      ...(post && { method: "POST", body: "{}" }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    check(response.ok, "replica-unavailable");
    return response.json();
  };
  const [p, i, h, policy] = await Promise.all([
    read("tiles/mesh-production"),
    read("tiles/mesh_inventory"),
    read("main/healthz"),
    read("admin/mesh-levels/status", true),
  ]);
  const stamp = p.fresh;
  check(
    plan.operation === candidate &&
      scope.action === "activate" &&
      h.status === "ready" &&
      repos.every((id) => h.build_info.repositories[id]?.dirty === false) &&
      marker(
        Object.fromEntries(
          repos.map((id) => [id, h.build_info.repositories[id].revision]),
        ),
      ) === plan.release &&
      stamp?.schema === 3 &&
      stamp.namespace === prepared.namespace &&
      stamp.release === plan.release &&
      stamp.run === scope.run &&
      stamp.binding === prepared.binding &&
      stamp.proof === prepared.proof &&
      fingerprint(stamp.profile) === scope.profile &&
      stamp.source === "remote-default" &&
      stamp.first === 3 &&
      stamp.last === 3 &&
      stamp.ceiling === 5 &&
      same(stamp.counts, { 3: 20 }) &&
      p.assignment_pending === true,
    "changed-replica",
  );
  verifyReplicaHold(policy.local, prepared.members[1], plan.release);
  verifyPausedV3({ p, i }, stamp, false, policy.local, prepared.members[1]);
  return fingerprint(plan);
}

export function verifyPausedV3({ p, i }, stamp, owner, starting, member) {
  if (starting) {
    check(!owner && uuid(member), "invalid-startup-replica");
    verifyReplicaHold(starting, member, stamp.release);
  }
  const q = p.queue,
    repl = p.replication;
  check(
    same(p.fresh, stamp) &&
      p.enabled === true &&
      !p.job &&
      q?.paused === true &&
      !q.run &&
      !q.scanning &&
      !q.counting &&
      p.workers?.active === 0 &&
      p.workers.waiting === 0 &&
      p.assignment_pending === Boolean(starting) &&
      same(p.assigned_levels, []) &&
      [p.ready, p.stale, p.invalid, i.ready, i.stale, i.invalid, i.total].every(
        (v) => v === 0,
      ) &&
      i.namespace === stamp.namespace &&
      same(i.profile, stamp.profile) &&
      i.inventory_epoch &&
      repl?.settings.maxLevel === 3 &&
      repl.settings.direction === (owner ? "send" : "receive") &&
      ["pending", "active", "retrying", "conflicts"].every(
        (k) => repl.stats[k] === 0,
      ),
    "expected-empty-paused-v3",
  );
}

// Both v2 services must be down before the first v3 service is started.
// Stages can be reconciled after a lost reply without restarting a live v3.
export async function switchPausedV3({
  name,
  config,
  files,
  installed,
  guard,
  preflight,
  stop,
  start,
  verify,
  original,
}) {
  const dir = path.join(config, "v3");
  const launch = localPath(config, "launch.json");
  const current = () => bounded(launch);
  const checkRoster = () =>
    check(
      same(fs.readdirSync(localPath(config, "v3")), ["roster.json"]) &&
        same(bounded(localPath(config, "v3", "roster.json")), files.roster),
      "changed-v3-roster",
    );
  const checkLegacy = () =>
    check(
      same(current(), original) &&
        original.mode === "fresh-level-3" &&
        original.replicaMaxLevel === 5 &&
        original.host === files.launch.host,
      "changed-v2-launch",
    );
  guard();
  if (name === "v3-arm") {
    checkLegacy();
    check(installed(), "application-offline");
    await preflight(true);
    guard();
    checkLegacy();
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })) {
      const tmp = dir + "-" + randomUUID();
      fs.mkdirSync(tmp);
      exclusive(path.join(tmp, "roster.json"), files.roster);
      fs.renameSync(tmp, dir);
    }
    checkRoster();
    return;
  }
  checkRoster();
  if (name === "v3-stop") {
    checkLegacy();
    if (installed()) {
      await preflight(false);
      guard();
      checkLegacy();
      checkRoster();
      stop();
    }
    check(!installed(), "still-running");
    return;
  }
  check(["v3-select", "v3-verify"].includes(name));
  if (name === "v3-select" && !installed()) {
    guard();
    if (!same(current(), files.launch)) {
      checkLegacy();
      write(launch, files.launch);
    }
    checkRoster();
    check(same(current(), files.launch), "changed-v3-launch");
    start();
  }
  check(same(current(), files.launch) && installed(), "not-running-v3");
  await verify();
  guard();
  checkRoster();
  check(same(current(), files.launch), "changed-v3-launch");
}

async function activateV3(home, ticket, step, root, docker) {
  const { plan, host } = ticket,
    { scope } = plan.context,
    ip = flight[host];
  const guard = () => {
    checkTicket(home, ticket);
    cleanScripts(root, "v3");
  };
  guard();
  const config = localPath(root, "config", "mesh-m3"),
    roster = bounded(localPath(config, "roster.json")),
    saved = bounded(localPath(home, "v3-" + scope.run + ".json")),
    files = activationFiles(plan, host, saved, roster),
    build = bounded(localPath(root, ".git", "fracto-build.json")),
    tools = await import(
      pathToFileURL(localPath(root, "scripts", "prepare_mesh.mjs"))
    ),
    m3 = await import(pathToFileURL(localPath(root, "scripts", "mesh_m3.mjs")));
  const seal = "v3-launch-" + scope.run + ".json";
  const setup = step.name === "v3-arm";
  const original = setup
    ? bounded(localPath(config, "launch.json"))
    : bounded(localPath(home, seal)).launch;
  check(
    original.host === ip && original.mode === "fresh-level-3",
    "unexpected-launch",
  );
  let info;
  const installed = () => {
    let running = true,
      live;
    try {
      live = tools.installation(false);
    } catch {
      running = false;
      live = tools.installation(true);
    }
    check(
      live.host === ip &&
        live.image === build.image &&
        (!info || same(live, info)),
      "unexpected-container",
    );
    cleanAdapter(root, m3, tools, docker, guard).inspect(live);
    if (!running) tools.offline(live);
    info = live;
    if (!setup)
      check(
        same(bounded(localPath(home, seal)), {
          id: plan.id,
          info,
          launch: original,
        }),
        "changed-installation",
      );
    return running;
  };
  const read = async () => ({
    p: await api(3004, "mesh-production", ip),
    i: await api(3004, "mesh_inventory", ip),
  });
  const preflight = async (full) => {
    const baseline = async () => {
      const { p, i } = await read();
      v3DeployIdle(p, scope.namespace, true);
      check(
        i.namespace === scope.namespace &&
          i.profile.version === 2 &&
          saved.result.local ===
            fingerprint([
              i.inventory_epoch,
              i.revision,
              p.queue.revision,
              p.fresh.source,
              original,
            ]),
        "changed-local-inventory",
      );
    };
    await baseline();
    if (!full) return;
    await cleanRouting(info, build.commits, docker);
    const args = {
      source: files.stamp.source,
      action: "confirm",
      run: scope.run,
      release: plan.release,
      binding: files.stamp.binding,
      expected: files.stamp.proof,
    };
    const result = JSON.parse(
      docker(
        "exec",
        info.id,
        "node",
        "--input-type=module",
        "-e",
        "import {prepareSibling} from '/app/servers/fracto-tiles-server/terrain/PrepareV3.js';console.log(JSON.stringify(await prepareSibling(" +
          JSON.stringify(args) +
          ")))",
      )
        .split("\n")
        .at(-1),
    );
    check(same(result.receipt, saved.receipt), "changed-v3-receipt");
    await baseline();
    guard();
    const record = { id: plan.id, info, launch: original };
    const file = path.join(home, seal);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })) exclusive(file, record);
    check(same(record, bounded(localPath(home, seal))), "changed-installation");
  };
  const verify = async () => {
    const final = step.name === "v3-verify";
    for (let n = 0; ; n++) {
      try {
        await cleanRouting(
          info,
          build.commits,
          docker,
          final ? Object.values(flight) : [ip],
        );
        break;
      } catch (e) {
        if (e.message === "peer-application-changed") throw e;
        if (n >= 29) throw Error("fetch failed");
        await wait(2000);
      }
    }
    const live = await read();
    const startup = !final && host === "lab182" && live.p.assignment_pending
      ? (await api(3005, "mesh-levels/status", ip, {})).local : undefined;
    if (!final && host === scope.owner && live.p.assignment_pending)
      throw Error("fetch failed");
    verifyPausedV3(live, files.stamp, host === scope.owner, startup, files.server);
  };
  await switchPausedV3({
    name: step.name,
    config,
    files,
    installed,
    original,
    preflight,
    guard,
    verify,
    stop: () => docker("stop", "--time", "60", info.id),
    start: () => docker("start", info.id),
  });
  return {
    server: files.server,
    namespace: files.stamp.namespace,
    proof: files.stamp.proof,
    stage: step.name,
    paused: true,
    empty: true,
  };
}

async function runAutomatic(home, ticket, step, root, docker) {
  const { host, plan } = ticket,
    ip = flight[host],
    peer =
      "http://" + (host === "lab98" ? flight.lab182 : flight.lab98) + ":3000";
  const headers = { "X-Fracto-Mesh-Client": randomUUID() };
  const guard = () => {
    checkTicket(home, ticket);
    cleanScripts(root, plan.operation === candidate ? "v3" : true);
    if (persistentProduction(plan)) process.send?.("progress");
  };
  guard();
  const config = localPath(root, "config", "mesh-m3");
  const v3 = plan.context.scope.v3;
  const approvals = v3 ? localPath(config, "v3") : config;
  const launchFile = localPath(config, "launch.json"),
    launch = bounded(launchFile),
    roster = bounded(localPath(approvals, "roster.json"));
  check(
    launch.host === ip && (v3
        ? launch.mode === "fresh-v3" && launch.run === v3.run && launch.proof === v3.proof &&
          launch.release === v3.release && launch.replicaMaxLevel === 3
        : launch.mode === "fresh-level-3" && (plan.operation === candidate ||
          (launch.release === cleanRelease && digest(launch.windows)))),
    "unexpected-launch",
  );
  const build = bounded(localPath(root, ".git", "fracto-build.json"));
  const load = (n) => import(pathToFileURL(localPath(root, "scripts", n)));
  const tools = await load("prepare_mesh.mjs"),
    m3 = await load("mesh_m3.mjs");
  const info = tools.installation(false);
  check(info.host === ip && info.image === build.image, "unexpected-container");
  cleanAdapter(root, m3, tools, docker, guard).inspect(info);
  try {
    await cleanRouting(info, build.commits, docker);
  } catch (e) {
    if (e.message === "peer-application-changed") throw e;
    return { issue: "waiting-for-services", retry: true };
  }
  const call = (route, body) =>
    api(
      route.startsWith("mesh-levels/") ? 3005 : 3004,
      route,
      ip,
      body,
      headers,
      600000,
    );
  const read = async () => ({
    p: await call("mesh-production"),
    i: await call("mesh_inventory"),
    policy: await call("mesh-levels/status", {}),
  });
  const remote = async (route = "mesh-production") => {
    const res = await fetch(peer + "/api/tiles/" + route, {
      headers: { Origin: peer, ...headers, Connection: "close" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    check(res.ok, "peer-offline");
    return res.json();
  };
  const snapshot = (level, mode) =>
    JSON.parse(
      docker(
        "exec",
        info.id,
        "node",
        "--input-type=module",
        "-e",
        "console.log(JSON.stringify(await (" +
          flightSnapshot.toString() +
          ")(" +
          level +
          "," +
          JSON.stringify(mode) +
          (v3 ? ",undefined,undefined,3" : "") +
          ")))",
      )
        .split("\n")
        .at(-1),
    );
  if (plan.operation === candidate) {
    const invoke = (args) => {
      guard();
      const code =
        "import {prepareSibling} from '/app/servers/fracto-tiles-server/terrain/PrepareV3.js'; console.log(JSON.stringify(await prepareSibling(" +
        JSON.stringify(args) +
        ")))";
      return JSON.parse(
        docker("exec", info.id, "node", "--input-type=module", "-e", code)
          .split("\n")
          .at(-1),
      );
    };
    return v3Step({
      home,
      plan,
      host,
      name: step.name,
      guard,
      read: async () => ({
        p: await call("mesh-production"),
        i: await call("mesh_inventory"),
      }),
      launch,
      roster,
      invoke,
    });
  }
  const setLimit = async (limit) => {
    check(
      limit === plan.level &&
        [4, 5].includes(limit) &&
        same(launch, bounded(launchFile)) &&
        (launch.replicaMaxLevel ?? 3) <= limit,
      "unexpected-launch-limit",
    );
    if (launch.replicaMaxLevel !== limit)
      write(launchFile, { ...launch, replicaMaxLevel: limit });
    // Preserve the exact container, mounts, image and original flight seed.
    docker("restart", "--time", "60", info.id);
    for (let n = 0; n < 60; n++) {
      await wait(2000);
      try {
        const { p } = await read();
        if (
          p.queue.paused &&
          p.replication.settings.maxLevel === limit &&
          !p.assignment_pending
        ) {
          await cleanRouting(info, build.commits, docker);
          return;
        }
      } catch {}
    }
    throw Error("restart-readiness");
  };
  const saveProof = (n, evidence) => {
    const file = path.join(approvals, "level-" + n + ".json");
    if (fs.existsSync(file))
      check(
        same(bounded(localPath(approvals, path.basename(file))), evidence),
        "conflicting-admission",
      );
    else exclusive(file, evidence);
  };
  const compareIndex = async (candidate, stamp) => {
    const n = candidate.level;
    const { windows, ...other } =
      stamp.extensions?.find((e) => e.level === n) ??
      (await remote("mesh-work/next-index"));
    if (same(candidate, other)) return;
    const differences = await differingCodes(n, call, remote);
    if (differences.length) {
      write(path.join(home, "auto-index-" + plan.id + "-" + n + ".json"), {
        candidate,
        other,
        differences,
      });
      throw Error("index-only-on-" + differences[0]);
    }
    throw Error("index-proof-mismatch");
  };
  return automaticStep({
    step,
    plan,
    m3,
    call,
    roster,
    guard,
    read,
    remote,
    snapshot,
    setLimit,
    saveProof,
    saveCoverage: (n, coverage) => {
      const name = "coverage-" + n + ".json";
      const file = path.join(approvals, name);
      if (fs.existsSync(file))
        check(same(bounded(localPath(approvals,name), 100000 + (coverage.shortcodes?.length ?? 0)), coverage), "changed-owner-coverage");
      else exclusive(file, coverage);
    },
    compareIndex,
    saveAudit: (report) =>
      write(
        path.join(home, "auto-audit-" + plan.id + "-" + step.level + ".json"),
        report,
      ),
    trackJob: (job) => {
      // Keep the active id on the owner even if the coordinator disconnects.
      // The live job and inventory, not this diagnostic, decide what to retry.
      write(
        path.join(home, "auto-job-" + plan.id + "-" + step.level + ".json"),
        { job, level: step.level, namespace: plan.context.scope.namespace },
      );
      return track(
        job,
        step.level,
        plan.context.scope.namespace,
        call,
        plan.expires,
      );
    },
  });
}
