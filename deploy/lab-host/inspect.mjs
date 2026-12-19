import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import {
  check,
  localPath,
  codeHash,
  scripts,
  repos,
  revision,
  bounded,
  digest,
  marker,
  operations,
  flight,
  policy,
  jsonFile,
} from "./common.mjs";
import { drift, validate } from "./jobs.mjs";
import { activeApplication } from "./release.mjs";
import {
  inventory,
  nodeVersion,
  runtimeHome,
  supportedImage,
  supportedWindows,
  trust,
} from "./runtime.mjs";

export function empty(reason = "worker-failed") {
  const unknown = () => Object.fromEntries(repos.map((n) => [n, null]));
  return {
    reason,
    local: unknown(),
    remote: unknown(),
    running: unknown(),
    clean: "unknown",
    deployment: "unknown",
    image: "unknown",
    engine: "unknown",
    ready: "unknown",
    git: "unknown",
    context: "unknown",
    mode: "unknown",
    marker: "unknown",
    backup: "not-configured",
    mesh: null,
    runtime: inventory(),
  };
}
export function matchesImageNode(env, version) {
  const entries = env.filter((s) => s.startsWith("NODE_VERSION="));
  const image = entries[0]?.slice(13);
  return (
    entries.length === 1 &&
    supportedImage(image) &&
    (version === undefined
      ? supportedWindows(process.versions.node)
      : image === version)
  );
}
function command(bin, args, cwd, timeout = 12000) {
  return execFileSync(bin, args, {
    cwd,
    timeout,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1048576,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function git(dir, ...args) {
  return command(
    "git",
    ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", dir, ...args],
    dir,
  );
}
export function tree(root, catalog) {
  for (const name of scripts)
    check(
      codeHash(localPath(root, "scripts", name)) === catalog.scripts[name],
      "unapproved-script",
    );
}
export function repositories(r, root, catalog) {
  r.clean = r.deployment = r.git = "ok";
  for (const name of repos) {
    try {
      const dir = name === "fracto" ? root : localPath(root, "servers", name);
      const g = (...args) => git(dir, ...args);
      check(fs.lstatSync(localPath(dir, ".git")).isDirectory());
      const head = g("rev-parse", "HEAD");
      if (revision(head)) r.local[name] = head;
      if (
        g("branch", "--show-current") !== "main" ||
        g("rev-parse", "--abbrev-ref", "@{upstream}") !== "origin/main" ||
        g("status", "--porcelain", "--untracked-files=normal")
      )
        r.clean = "mismatch";
      const origin = "https://github.com/Fracto-Chaotic-Systems/" + name;
      check(
        [origin, origin + ".git"].some(
          (x) =>
            x.toLowerCase() === g("remote", "get-url", "origin").toLowerCase(),
        ),
      );
      const marker = "refs/tags/fracto-checked/" + catalog.release;
      const lines = g(
        "ls-remote",
        "--refs",
        "origin",
        "refs/heads/main",
        ...(name === "fracto" ? [marker] : []),
      );
      const refs = new Map(
        lines.split(/\r?\n/).map((line) => line.split("\t").reverse()),
      );
      if (revision(refs.get("refs/heads/main")))
        r.remote[name] = refs.get("refs/heads/main");
      if (name === "fracto")
        r.marker =
          refs.get(marker) === catalog.commits.fracto ? "ok" : "mismatch";
      try {
        check(
          g("config", "--get", "pull.ff") === "only" &&
            g("config", "--get", "merge.ff") === "only" &&
            g("config", "--get", "push.default") === "nothing" &&
            fs
              .readFileSync(
                localPath(dir, ".git", "hooks", "reference-transaction"),
                "utf8",
              )
              .includes("# Fracto deployment-only main"),
        );
      } catch {
        r.deployment = "mismatch";
      }
    } catch {
      r.git = "unavailable";
    }
  }
}
export async function api(port, route, ip, body) {
  const response = await fetch("http://127.0.0.1:" + port + "/" + route, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      Origin: "http://" + ip + ":3000",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  check(response.ok);
  return response.json();
}
export async function sharing(ip) {
  try {
    const { peers } = await api(3005, "mesh-sync/peers", ip);
    check(Array.isArray(peers) && peers.length <= 64);
    for (const server_url of peers) {
      const { settings, stats } = await api(3005, "mesh-sharing/status", ip, {
        server_url,
      });
      if (
        settings.enabled !== false ||
        ["pending", "active", "retrying", "conflicts"].some(
          (k) => stats[k] !== 0,
        )
      )
        return "mismatch";
    }
    return "ok";
  } catch {
    return "unavailable";
  }
}
export async function evidence(root, survey, m, info, live, tools) {
  check(/^m3-[A-Za-z0-9_-]+$/.test(survey));
  const dir = localPath(root, "tmp", survey);
  const report = bounded(localPath(dir, "survey.json"), 4 * 1024 * 1024);
  const sources = bounded(localPath(dir, "sources.json"), 4 * 1024 * 1024);
  check(
    report.schema === 1 &&
      same(report.info, info) &&
      same(report.before, report.after) &&
      same(sources.frozen, report.before) &&
      same(report.before, live) &&
      live.paused &&
      same(sources.codes, m.codes) &&
      digest(sources.windows) &&
      tools.qualified(report.qualification, info) &&
      report.issues.every((x) => x === "unsettled outbox") &&
      !report.state.outbox.some((o) => o.leases) &&
      report.audit_sha256 ===
        (await tools.hashFile(localPath(dir, "audit.json"))),
  );
  return sources.windows;
}
export function parseCheck(stdout, ip, catalog) {
  const start = stdout.indexOf("\n{");
  check(start >= 0);
  const m = JSON.parse(stdout.slice(start + 1));
  check(m.host === ip && m.release === catalog.release && m.profile === 1);
  return {
    profile: 1,
    codes: m.codes,
    levels: m.levels,
    paused: m.paused,
    idle: !m.job && m.workers.active === 0 && m.workers.waiting === 0,
    sharing: "unknown",
    freeze: "not-configured",
    windows: null,
  };
}
// A paused v1 queue is a migration hold. Only a stamped v2 flight store
// normally remains paused between batches.
export function runtimeIdle(p) {
  const q = p?.queue,
    fresh = p?.fresh;
  const pausedFlight =
    fresh &&
    digest(fresh.release) &&
    digest(fresh.coverage) &&
    fresh.first === 3 &&
    Number.isInteger(fresh.last) &&
    fresh.last >= 3 &&
    fresh.last <= 34 &&
    same(q?.targets, [
      { id: "flight", first: fresh.last, last: fresh.last, region: null },
    ]);
  return !!(
    p?.enabled === true &&
    q &&
    (fresh == null ? q.paused === false : q.paused === true && pausedFlight) &&
    p.job === null &&
    p.assignment_pending === false &&
    q.run === null &&
    q.scanning === null &&
    q.counting === false &&
    p.workers?.active === 0 &&
    p.workers?.waiting === 0
  );
}
// prepare_mesh resolves Compose and the managed registry against cwd.
// Only run its synchronous installation probe in the approved checkout.
export function checkoutInstallation(root, tools) {
  const previous = process.cwd();
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  process.chdir(root);
  try {
    return tools.installation(false);
  } finally {
    process.chdir(previous);
  }
}
export async function inspect(home, operation) {
  check(operations.includes(operation));
  const { catalog } = policy(home),
    { id, ip } = jsonFile(home, "identity");
  const { root, context, survey, backup } = jsonFile(home, "machine");
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  const r = empty("ok");
  repositories(
    r,
    root,
    operation === "host.inspect" ? activeApplication(home, catalog) : catalog,
  );
  const runtime = r.runtime;
  runtime.agentNode = process.versions.node;
  try {
    const selected =
      process.platform === "win32"
        ? path.join(process.env.ProgramFiles, "nodejs", "node.exe")
        : process.execPath;
    const v = command(selected, ["-p", "process.versions.node"], root);
    if (nodeVersion(v)) runtime.windowsNode = v;
    const helper = bounded(path.join(runtimeHome(), "helper.json"));
    if (
      nodeVersion(helper.version) &&
      helper.host === id &&
      selected.toLowerCase() === process.execPath.toLowerCase()
    )
      runtime.helper = helper.version;
  } catch {}
  try {
    const p = await api(3004, "mesh-production", ip);
    trust(runtimeHome(), marker(r.local), Date.now());
    runtime.hold = !!(
      fs.existsSync(path.join(home, "HOLD")) ||
      fs.existsSync(path.join(home, "maintenance.json")) ||
      !runtimeIdle(p)
    );
  } catch {}
  if (backup)
    try {
      fs.accessSync(backup, fs.constants.R_OK | fs.constants.W_OK);
      r.backup = fs.statSync(backup).isDirectory() ? "ok" : "missing";
    } catch {
      r.backup = "missing";
    }
  try {
    const h = await api(3001, "readyz", ip);
    r.ready = h.status === "ready" ? "ok" : "unavailable";
    for (const n of repos) {
      const b = h.build_info.repositories[n];
      if (b && !b.dirty && revision(b.revision)) r.running[n] = b.revision;
    }
  } catch {
    r.ready = "unavailable";
  }
  const docker = (...args) => command("docker", args, root);
  try {
    check(
      Object.values(os.networkInterfaces())
        .flat()
        .some((a) => a.address === ip),
    );
    check(
      docker("context", "show") === context &&
        /^(npipe|unix):/.test(
          docker(
            "context",
            "inspect",
            "--format",
            "{{.Endpoints.docker.Host}}",
          ),
        ),
    );
    r.context = "ok";
    check(docker("info", "--format", "{{.OSType}}") === "linux");
    r.engine = "ok";
    const record = bounded(localPath(root, ".git", "fracto-build.json"));
    if (digest(record.manifest)) runtime.manifest = record.manifest;
    if (/^sha256:[a-f0-9]{64}$/.test(record.image))
      runtime.record = record.image;
    const managed = fs.existsSync(path.join(root, ".fracto-production.json"));
    r.mode = managed ? "managed" : "compose";
    const container = managed
      ? bounded(localPath(root, ".fracto-production.json")).current.container_id
      : docker(
          "compose",
          "-f",
          "compose.yaml",
          "ps",
          "-q",
          "--no-trunc",
          "fracto",
        );
    check(digest(container));
    const [actual, state] = docker(
      "container",
      "inspect",
      "--format",
      "{{.Image}} {{.State.Running}}",
      container,
    ).split(" ");
    check(/^sha256:[a-f0-9]{64}$/.test(actual) && state === "true");
    runtime.running = actual;
    const env = JSON.parse(
      docker("image", "inspect", "--format", "{{json .Config.Env}}", actual),
    );
    const v = env.find((s) => s.startsWith("NODE_VERSION="))?.slice(13);
    if (nodeVersion(v) && matchesImageNode(env, v)) runtime.imageNode = v;
    check(
      same(record.commits, r.local) &&
        /^sha256:[a-f0-9]{64}$/.test(record.image) &&
        docker("image", "inspect", "--format", "{{.Id}}", "fracto:local") ===
          record.image &&
        actual === record.image &&
        runtime.imageNode,
    );
    r.image = "ok";
  } catch {
    if (r.engine !== "ok") r.engine = "unavailable";
    r.image = "mismatch";
  }
  if (operation === "host.inspect") return validate(r);
  if (flight[id] !== ip || drift(r, catalog, "host.inspect").length)
    return { ...r, reason: "preflight" };
  try {
    tree(root, catalog);
    // Only this exact checked executable and constant action can run.
    const stdout = command(
      process.execPath,
      ["scripts/mesh_m3.mjs", "check"],
      root,
      70000,
    );
    const m = parseCheck(stdout, ip, catalog);
    const tools = await import(
      pathToFileURL(localPath(root, "scripts", "prepare_mesh.mjs"))
    );
    const live = await tools.live(ip);
    m.idle =
      m.idle &&
      !live.discovery &&
      !live.hold &&
      !live.job &&
      !live.workers.active &&
      !live.workers.waiting;
    m.sharing = await sharing(ip);
    if (survey) {
      try {
        m.windows = await evidence(
          root,
          survey,
          m,
          checkoutInstallation(root, tools),
          live,
          tools,
        );
        m.freeze = "ok";
      } catch {
        m.freeze = "mismatch";
      }
    }
    r.mesh = m;
    return validate(r);
  } catch {
    return { ...r, reason: "m3-check", mesh: null };
  }
}
if (process.argv[1] === import.meta.filename) {
  try {
    const result = await inspect(process.argv[2], process.argv[3]);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.exitCode = 1;
  }
}
