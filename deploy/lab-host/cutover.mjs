// Installed host code. No deployment instructions or executable paths come from the wire.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual as same } from "node:util";
import {
  bounded,
  check,
  flight,
  digest,
  hash,
  jsonFile,
  localPath,
  marker,
  pin,
  policy,
  repos,
  uuid,
  write,
} from "./common.mjs";
import { current, ensurePath, installed } from "./listener.mjs";
import { heldIdle, liveCheck } from "./listener-fleet.mjs";
import { supportedWindows, runtimeHome } from "./runtime.mjs";
import {
  api,
  sharing,
  cachedLevel3,
  empty,
  repositories,
  matchesImageNode,
  managedContainer,
} from "./inspect.mjs";
import {
  frozenScope,
  saveApplication,
  checkPrepared,
  hashOf,
  image,
  isNodePhase,
  nodePlan,
  releaseTrust,
  schedule,
  verifyRelease,
} from "./release.mjs";

// These probes never import code from the checkout. The same storage and
// discovery configuration must survive the application container replacement.
export function frozenStorage(root, container, config) {
  const svc = config.services.fracto;
  const normalize = (s) => s.replaceAll("\\", "/").toLowerCase();
  const source = normalize(localPath(root, "config"));
  const linux = source.replace(/^([a-z]):\//, "$1/");
  check(
    !fs
      .readdirSync(path.join(root, "config"))
      .some((n) => n.toLowerCase() === "mesh-m3"),
    "armed-mesh",
  );
  const pins = {};
  for (const dest of [
    "/app/config",
    "/var/lib/fracto/tiles",
    "/var/lib/fracto/index",
    "/var/lib/fracto/configuration",
  ]) {
    const mounts = container.Mounts.filter(
      (m) => m.Destination === dest || m.Destination.startsWith(dest + "/"),
    );
    const bindings = svc.volumes.filter(
      (m) => m.target === dest || m.target.startsWith(dest + "/"),
    );
    const [m] = mounts,
      [b] = bindings;
    check(
      mounts.length === 1 &&
        bindings.length === 1 &&
        m.Destination === dest &&
        b.target === dest,
      "ambiguous-storage",
    );
    if (dest === "/app/config") {
      check(
        b.type === "bind" &&
          b.read_only === true &&
          m.Type === "bind" &&
          m.RW === false &&
          [
            source,
            "/run/desktop/mnt/host/" + linux,
            "/host_mnt/" + linux,
          ].includes(normalize(m.Source)) &&
          normalize(b.source) === source,
        "config-bind-drift",
      );
      pins[dest] = source;
    } else {
      check(
        b.type === "volume" &&
          !b.read_only &&
          m.Type === "volume" &&
          m.RW === true &&
          m.Name &&
          config.volumes[b.source].name === m.Name,
        "mesh-volume-drift",
      );
      pins[dest] = m.Name;
    }
  }
  const env = Object.fromEntries(
    container.Config.Env.map((x) => [
      x.split("=")[0],
      x.slice(x.indexOf("=") + 1),
    ]),
  );
  for (const [name, value] of Object.entries({
    FRACTO_MESH_PRODUCTION: "true",
    FRACTO_TILE_DATA_DIR: "/var/lib/fracto/tiles",
    FRACTO_TILE_INDEX_DIR: "/var/lib/fracto/index",
    FRACTO_CONFIGURATION_DIR: "/var/lib/fracto/configuration",
  }))
    check(
      env[name] === value &&
        (svc.environment[name] === value ||
          (name === "FRACTO_TILE_DATA_DIR" &&
            !Object.hasOwn(svc.environment, name))),
      "mesh-environment-drift",
    );
  for (const k of new Set([
    ...Object.keys(env),
    ...Object.keys(svc.environment),
  ])) {
    if (!k.startsWith("FRACTO_MESH_")) continue;
    check(env[k] === svc.environment[k], "mesh-environment-drift");
    pins[k] = env[k];
  }
  return hashOf(Object.entries(pins).sort());
}
export async function frozenState(ip, expected, inside, get = api) {
  const [p, i, h] = await Promise.all([
    get(3004, "mesh-production", ip),
    get(3004, "mesh_inventory", ip),
    get(3001, "readyz", ip),
  ]);
  const { local } = await get(3005, "mesh-levels/status", ip, {});
  check(
    local.boot_id &&
      !local.hold &&
      [local.pending, local.membership_pending, local.busy].every(
        (x) => x === false,
      ),
    "writer-active",
  );
  check(
    heldIdle(p) &&
      p.queue.paused === true &&
      p.fresh == null &&
      i.namespace === "6dc74a0dea24f3b04e50e984402c821f" &&
      Array.isArray(p.assigned_levels) &&
      Array.isArray(p.queue.targets) &&
      Number.isSafeInteger(p.queue.revision) &&
      h.status === "ready" &&
      h.startup_id &&
      i.inventory_epoch &&
      same([h.startup_id, i.inventory_epoch], inside) &&
      repos.every(
        (n) =>
          h.build_info.repositories[n]?.revision === expected[n] &&
          h.build_info.repositories[n].dirty === false,
      ) &&
      (await sharing(ip, true, get)) === "ok",
    "paused-v1-required",
  );
  return hashOf([
    i.namespace,
    p.assigned_levels,
    p.queue.targets,
    p.queue.revision,
  ]);
}
export function verifyCheckout(r, previous, event) {
  check(
    ["git", "deployment", "clean", "marker"].every((k) => r[k] === "ok") &&
      same(r.local, previous) &&
      same(r.remote, event.commits),
    "release-checkout-drift",
  );
}
export function verifyImage(record, actual, env, event, manifest) {
  check(
    record.manifest === manifest &&
      same(record.commits, event.commits) &&
      image(actual) &&
      actual === record.image &&
      matchesImageNode(env, event.spec.node),
    "release-image-drift",
  );
}
export function verifiedStep(home, message, session) {
  const { ticket, phase, lease } = message,
    { catalog } = policy(home);
  const trust = releaseTrust(home, catalog);
  check(
    !["HOLD", "maintenance.json"].some((f) =>
      fs.existsSync(path.join(runtimeHome(), f)),
    ),
    "maintenance-held",
  );
  const { event, plan } = verifyRelease(ticket, trust);
  if (plan.window)
    check(Date.now() >= plan.window.start, "outside-cutover-window");
  const id = jsonFile(home, "identity").id;
  const host = plan.hosts.find((h) => h.id === id);
  const upgraded = nodePlan(plan, event)?.hosts.some((h) => h.host === id);
  check(
    host &&
      uuid(lease) &&
      host.cert === pin(fs.readFileSync(path.join(home, "agent.crt"))) &&
      host.bundle === current(home) &&
      installed(home, host.bundle) &&
      schedule(plan, event).some((s) => s.phase === phase && s.host === id),
    "wrong-release-host",
  );
  if (!upgraded || !["handoff", "ack", "verify"].includes(phase))
    check(session === host.session, "stale-release-session");
  return { ticket, phase, lease, plan, host, event, trust };
}
function runCommand(root, cmd, args, env = {}, timeout = 90000) {
  return execFileSync(cmd, args, {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
export async function cutover(
  home,
  message,
  session,
  {
    run = runCommand,
    inspectSources = repositories,
    health = liveCheck,
    probe = api,
    authorize = verifiedStep,
    programFiles = process.env.ProgramFiles,
    systemRoot = process.env.SystemRoot,
  } = {},
) {
  const {
    phase,
    plan,
    host: h,
    event,
    ticket,
    trust,
  } = authorize(home, message, session);
  check(!isNodePhase(phase));
  const frozen = plan.scope === frozenScope;
  const machine = jsonFile(home, "machine"),
    root = machine.root;
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  if (frozen) {
    const identity = jsonFile(home, "identity");
    check(
      identity.ip === flight[h.id] && identity.id === h.id,
      "wrong-flight-host",
    );
    machine.backup = bounded(localPath(home, "freeze-backup.json")).root;
  }
  const docker = (...args) => run(root, "docker", args, {}, 900000);
  const compose = (...args) => docker("compose", "-f", "compose.yaml", ...args);
  const node = (script, args = [], env = {}) =>
    run(
      root,
      process.execPath,
      [localPath(root, "scripts", script), ...args],
      env,
      5400000,
    );
  const managed = h.mode === "managed",
    registry = path.join(root, ".fracto-production.json");
  const dir = ensurePath(home, "deployments");
  const prep = plan.preparation ?? plan.id;
  const retained = "fracto:retained-" + prep;
  const prepared = h.prepared;
  const record = () => bounded(localPath(root, ".git", "fracto-build.json"));
  const config = () =>
    hash(compose("--profile", "maintenance", "config", "--format", "json"));
  const windows = process.versions.node;
  const expectedWindows =
    phase === "verify" &&
    nodePlan(plan, event)?.hosts.some((x) => x.host === h.id)
      ? event.spec.node
      : h.windows;
  check(
    supportedWindows(windows) &&
      windows === expectedWindows &&
      run(root, path.join(programFiles, "nodejs", "node.exe"), [
        "-p",
        "process.versions.node",
      ]) === windows,
    "windows-runtime-drift",
  );
  const guard = () => authorize(home, message, session);
  const sources = (expected) => {
    const r = empty("ok");
    inspectSources(r, root, event);
    verifyCheckout(r, expected, event);
  };
  const exclusive = () => {
    check(
      docker("context", "show") === machine.context &&
        /^(npipe|unix):/.test(
          docker(
            "context",
            "inspect",
            "--format",
            "{{.Endpoints.docker.Host}}",
            machine.context,
          ),
        ) &&
        docker("info", "--format", "{{.OSType}}") === "linux",
      "wrong-engine",
    );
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
    check(managed === fs.existsSync(registry), "ownership-changed");
    if (managed)
      check(
        machine.controller &&
          hash(
            fs.readFileSync(
              localPath(root, ".fracto-managed", "manage-production.mjs"),
            ),
          ) === machine.controller,
        "controller-changed",
      );
  };
  const actual = (expected, running = true) => {
    const container = managed
      ? managedContainer(root).container_id
      : compose("ps", "-a", "-q", "--no-trunc", "fracto");
    check(
      digest(container) &&
        docker(
          "container",
          "inspect",
          "--format",
          "{{.Image}} {{.State.Running}}",
          container,
        ) ===
          expected + " " + running,
      "container-changed",
    );
    return container;
  };
  const envFor = (id) =>
    JSON.parse(
      docker("image", "inspect", "--format", "{{json .Config.Env}}", id),
    );
  const tag = (name) => docker("image", "inspect", "--format", "{{.Id}}", name);
  const backup = () => {
    const proof = plan.recovery;
    check(
      machine.backup &&
        fs.realpathSync.native(machine.backup) === machine.backup &&
        fs.statSync(machine.backup).isDirectory(),
      "backup-root-unavailable",
    );
    fs.accessSync(machine.backup, fs.constants.R_OK);
    check(
      proof.verified === true &&
        proof.until > Date.now() &&
        proof.release === event.release &&
        proof.previous === marker(plan.previous) &&
        proof.hosts.includes(h.id) &&
        digest(proof.backup),
      "recovery-unavailable",
    );
    return proof;
  };
  const baselineFile = path.join(dir, prep + "-freeze.json");
  const storage = (container) =>
    frozenStorage(
      root,
      JSON.parse(docker("container", "inspect", container))[0],
      JSON.parse(
        compose("--profile", "maintenance", "config", "--format", "json"),
      ),
    );
  const baseline = () => bounded(localPath(dir, prep + "-freeze.json"));
  const freezeCheck = async (id, commits) => {
    const inside = JSON.parse(
      docker(
        "exec",
        id,
        "node",
        "--input-type=module",
        "-e",
        "const get=async route=>(await fetch('http://127.0.0.1:'+route,{redirect:'error',signal:AbortSignal.timeout(5000)})).json();" +
          "const issues=await (" +
          cachedLevel3.toString() +
          ")(undefined,undefined,false,true);if(issues.length) throw Error();" +
          "console.log(JSON.stringify([(await get('3001/readyz')).startup_id,(await get('3004/mesh_inventory')).inventory_epoch]));",
      ),
    );
    const proof = {
      storage: storage(id),
      state: await frozenState(flight[h.id], commits, inside, probe),
    };
    if (phase === "preflight") write(baselineFile, proof);
    else check(same(proof, baseline()), "frozen-state-drift");
  };
  const configuration = () =>
    frozen ? hashOf([config(), baseline()]) : config();
  const checkOld = async () => {
    actual(h.before);
    check(matchesImageNode(envFor(h.before), h.node));
    if (frozen) await freezeCheck(actual(h.before), plan.previous);
    else await health(home, { commits: plan.previous });
  };
  const verifyBuild = () => {
    const id = tag("fracto:local");
    verifyImage(record(), id, envFor(id), event, plan.manifest);
    if (prepared)
      check(
        id === prepared.image && configuration() === prepared.config,
        "prepared-drift",
      );
    check(tag(retained) === h.before, "missing-retained-image");
    return id;
  };
  const database = (...args) =>
    compose(
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "node",
      "database-init",
      "scripts/initialize_database.js",
      ...args,
    );
  const review = () => JSON.parse(database("--review").split(/\r?\n/).at(-1));
  exclusive();
  const recovery = backup();
  if (["preflight", "prepare"].includes(phase)) {
    sources(plan.previous);
    await checkOld();
    check(
      same(record().commits, plan.previous) &&
        record().image === h.before &&
        tag("fracto:local") === h.before,
    );
    const paths = repos.map((n) => [
      n,
      n === "fracto" ? root : localPath(root, "servers", n),
    ]);
    for (const [name, cwd] of paths) {
      run(cwd, "git", [
        "fetch",
        "--no-tags",
        "origin",
        "refs/heads/main:refs/remotes/origin/main",
      ]);
      check(
        run(cwd, "git", ["rev-parse", "origin/main"]) === event.commits[name],
      );
      run(cwd, "git", [
        "merge-base",
        "--is-ancestor",
        plan.previous[name],
        event.commits[name],
      ]);
    }
    if (phase === "preflight") return { ok: true };
    sources(plan.previous);
    guard();
    write(path.join(dir, prep + "-before.json"), record());
    docker("tag", h.before, retained);
    const progress = {};
    for (const [name, cwd] of paths.reverse()) {
      guard();
      check(
        !run(cwd, "git", ["status", "--porcelain"]) &&
          run(cwd, "git", ["rev-parse", "HEAD"]) === plan.previous[name],
      );
      run(cwd, "git", ["merge", "--ff-only", event.commits[name]]);
      progress[name] = event.commits[name];
      write(path.join(dir, prep + "-checkout.json"), progress);
    }
    sources(event.commits);
    const releases = ensurePath(home, "build-releases");
    write(path.join(releases, "publisher.json"), trust.publisher);
    write(path.join(releases, event.release + ".json"), ticket.event);
    guard();
    node(
      "cold_boot_preflight.js",
      ["prod"],
      frozen ? { FRACTO_PRESERVE_FREEZE: "1" } : {},
    );
    await checkOld();
    guard();
    node("production_release.js", ["build"], {
      FRACTO_RUNTIME_RELEASES: releases,
    });
    sources(event.commits);
    await checkOld();
    guard();
    const result = {
      image: verifyBuild(),
      node: event.spec.node,
      db: review(),
      recovery: hashOf(recovery),
      config: configuration(),
    };
    if (frozen) {
      check(result.db.pending.length === 0, "migration-forbidden");
      await checkOld();
      guard();
    }
    checkPrepared(result, event);
    return result;
  }
  const receipt = bounded(localPath(dir, prep + "-prepare.json"));
  check(
    same(receipt.result, prepared) &&
      receipt.release === event.release &&
      prepared.recovery === hashOf(recovery),
    "stale-preparation",
  );
  sources(event.commits);
  verifyBuild();
  guard();
  const done = (phase) =>
    bounded(localPath(dir, plan.id + "-" + phase + ".json")).result;
  if (["validate", "stop"].includes(phase)) {
    await checkOld();
    check(same(review(), prepared.db), "migration-drift");
    if (phase === "stop") {
      check(done("validate").ok);
      if (frozen) await checkOld();
      guard();
      if (managed) node("managed_production.js", ["stop"]);
      else compose("stop", "fracto");
      actual(h.before, false);
    }
    return { ok: true };
  }
  check(done("stop").ok);
  if (phase === "migrate") {
    actual(h.before, false);
    guard();
    database("--reviewed", prepared.db.review);
    return { ok: true };
  }
  const db = review();
  check(
    db.id === prepared.db.id &&
      db.schema === prepared.db.schema &&
      db.pending.length === 0,
    "migration-incomplete",
  );
  if (phase === "start") {
    const stopped = actual(h.before, false);
    if (frozen)
      check(storage(stopped) === baseline().storage, "frozen-storage-drift");
    guard();
    node("windows_host_startup.js", ["--port", "3001"]);
    if (managed) node("managed_production.js", ["upgrade"]);
    else compose("up", "-d", "--no-build", "fracto");
    run(
      root,
      path.join(
        systemRoot,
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
      {},
      360000,
    );
  } else check(phase === "verify" && done("start").image === prepared.image);
  node("production_release.js", ["ready"]);
  actual(prepared.image);
  verifyBuild();
  if (frozen) await freezeCheck(actual(prepared.image), event.commits);
  else await health(home, event);
  guard();
  if (phase === "verify") saveApplication(home, plan, ticket);
  return {
    image: prepared.image,
    node: event.spec.node,
    release: event.release,
    windows,
  };
}
export async function once(home, message, session, execute = cutover) {
  const { plan, phase, lease } = verifiedStep(home, message, session);
  const file = path.join(
    ensurePath(home, "deployments"),
    plan.id + "-" + phase + ".json",
  );
  const receipt = {
    id: plan.id,
    lease,
    session,
    release: plan.release,
    result: null,
  };
  try {
    fs.writeFileSync(file, JSON.stringify(receipt), {
      flag: "wx",
      flush: true,
    });
  } catch (e) {
    check(e.code === "EEXIST");
    const old = bounded(localPath(home, "deployments", path.basename(file)));
    check(old.lease === lease && old.session === session);
    return old.result;
  }
  receipt.result = await execute(home, message, session);
  write(file, receipt);
  return receipt.result;
}
if (process.argv[1] === import.meta.filename) {
  try {
    const input = fs.readFileSync(0, "utf8");
    check(input.length <= 65536);
    const { message, session } = JSON.parse(input);
    console.log(JSON.stringify(await once(process.argv[2], message, session)));
  } catch {
    process.exitCode = 1;
  }
}
