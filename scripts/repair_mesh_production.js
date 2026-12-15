import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  managed_docker,
  assert_registered_container,
  valid_id,
} from "./managed_recovery.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const hosts = { "10.0.0.98": 12, "10.0.0.182": 13 };
const fields = [
  "FRACTO_MESH_PRODUCTION",
  "FRACTO_MESH_LAB_BYPASS",
  "FRACTO_AUTH_MODE",
  "FRACTO_AUTH_REQUIRED",
  "FRACTO_ADMIN_SYNC_LAB_BYPASS",
  "FRACTO_UI_ORIGIN",
  "FRACTO_MESH_BROWSER_LIMIT",
];
const need = (condition, message) => {
  if (!condition) throw Error(message);
};

export function mesh_runtime_policy(container) {
  const selected = {};
  for (const entry of container.Config?.Env || []) {
    const at = entry.indexOf("="),
      key = entry.slice(0, at);
    if (!fields.includes(key)) continue;
    need(
      !Object.hasOwn(selected, key),
      "Duplicate running mesh setting: " + key,
    );
    selected[key] = entry.slice(at + 1);
  }
  return selected;
}

function public_policy(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      if (key === "FRACTO_UI_ORIGIN") {
        try {
          const url = new URL(value);
          if (
            !["http:", "https:"].includes(url.protocol) ||
            url.username ||
            url.password ||
            url.search ||
            url.hash ||
            url.pathname !== "/"
          )
            throw Error();
          return [key, url.origin];
        } catch {
          return [key, "<invalid>"];
        }
      }
      const valid =
        key === "FRACTO_AUTH_MODE"
          ? ["none", "oidc"].includes(value)
          : key === "FRACTO_MESH_BROWSER_LIMIT"
            ? /^[0-8]$/.test(value)
            : ["true", "false"].includes(value);
      return [key, valid ? value : "<invalid>"];
    }),
  );
}

/** Repair only an existing anonymous lab; never alter credentials or level policy. */
export function mesh_production_repair(source, running) {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const declared = parseEnv(source.replace(/^\uFEFF/, ""));
  for (const env of [running, declared]) {
    need(
      env.FRACTO_AUTH_MODE === undefined || env.FRACTO_AUTH_MODE === "none",
      "Authenticated installations require their existing operator workflow",
    );
    need(
      env.FRACTO_AUTH_REQUIRED !== "true",
      "Refusing to disable required authentication",
    );
  }
  need(
    running.FRACTO_AUTH_MODE === "none" &&
      running.FRACTO_ADMIN_SYNC_LAB_BYPASS === "true",
    "Running installation is not an opted-in anonymous lab",
  );
  need(
    declared.FRACTO_ADMIN_SYNC_LAB_BYPASS === undefined ||
      declared.FRACTO_ADMIN_SYNC_LAB_BYPASS === "true",
    "The file explicitly disables lab administration; reconcile it explicitly",
  );
  const origin = new URL(running.FRACTO_UI_ORIGIN || "http://localhost:3006");
  need(
    ["http:", "https:"].includes(origin.protocol) &&
      !origin.username &&
      !origin.password &&
      origin.pathname === "/" &&
      !origin.search &&
      !origin.hash,
    "Invalid existing worker UI origin",
  );
  if (declared.FRACTO_UI_ORIGIN)
    need(
      new URL(declared.FRACTO_UI_ORIGIN).origin === origin.origin,
      "Configured UI origin differs from the running container; reconcile it explicitly",
    );
  need(
    running.FRACTO_MESH_BROWSER_LIMIT === undefined ||
      /^[1-8]$/.test(running.FRACTO_MESH_BROWSER_LIMIT),
    "Browser workers were deliberately drained or have invalid limits; restart through the operator workflow",
  );
  const updates = {
    FRACTO_MESH_PRODUCTION: "true",
    FRACTO_MESH_LAB_BYPASS: "true",
    FRACTO_AUTH_REQUIRED: "false",
    FRACTO_AUTH_MODE: "none",
    FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
    FRACTO_UI_ORIGIN: origin.origin,
  };
  let text = source.replace(/^\uFEFF/, "");
  for (const [key, value] of Object.entries(updates)) {
    const pattern = new RegExp(
      "^[ \\t]*(?:export[ \\t]+)?" + key + "[ \\t]*=.*$",
      "gm",
    );
    const matches = text.match(pattern) || [];
    need(
      matches.length === (Object.hasOwn(declared, key) ? 1 : 0),
      "Duplicate or multiline setting: " + key,
    );
    if (matches.length)
      need(
        parseEnv(matches[0])[key] === declared[key],
        "Multiline setting: " + key,
      );
    text = matches.length
      ? text.replace(pattern, () => `${key}='${value}'`)
      : text + (text.endsWith("\n") ? "" : "\n") + `${key}='${value}'\n`;
  }
  const result = parseEnv(text);
  for (const [key, value] of Object.entries({ ...declared, ...updates }))
    need(result[key] === value, "Unexpected setting change: " + key);
  return { text: bom + text, updates, origin: origin.origin };
}

function checked(run, root, args, env) {
  const result = run("docker", args, {
    cwd: root,
    env,
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 30000,
    maxBuffer: 16 * 1024 ** 2,
  });
  need(
    !result.error && result.status === 0,
    "Docker " +
      args.slice(0, 2).join(" ") +
      " failed; inspect locally without sharing secrets",
  );
  return result.stdout.trim();
}

function host_task(run, root, script, args, env) {
  const result = run(
    process.execPath,
    [path.join(root, "scripts", script), ...args],
    {
      cwd: root,
      env,
      stdio: "inherit",
      windowsHide: true,
      shell: false,
      timeout: 900000,
    },
  );
  need(
    !result.error && result.status === 0,
    script + " failed; inspect its local output before retrying",
  );
}

function inspect(root, run, env) {
  need(
    !env.DOCKER_HOST || /^(npipe|unix):/.test(env.DOCKER_HOST),
    "Run the repair using this host's local Docker engine",
  );
  const endpoint = JSON.parse(
    checked(
      run,
      root,
      ["context", "inspect", "--format", "{{json .Endpoints.docker.Host}}"],
      env,
    ),
  );
  need(
    /^(npipe|unix):/.test(endpoint),
    "Remote Docker contexts are not permitted by this host repair",
  );
  const registry = path.join(root, ".fracto-production.json");
  const docker = managed_docker(root, (command, args, options) =>
    run(command, args, { ...options, env }),
  );
  if (fs.existsSync(registry))
    return {
      managed: true,
      container: assert_registered_container(
        JSON.parse(fs.readFileSync(registry, "utf8")),
        docker,
      ),
    };
  const id = checked(
    run,
    root,
    ["compose", "-f", "compose.yaml", "ps", "-q", "--no-trunc", "fracto"],
    env,
  );
  need(
    valid_id(id),
    "Expected exactly one running production Compose container",
  );
  const container = docker.inspect(id);
  need(
    container.Config?.Labels?.["com.docker.compose.service"] === "fracto",
    "Not the production Compose service",
  );
  return { managed: false, container };
}

export async function mesh_probe(server, origin, fetcher = fetch) {
  const headers = { Origin: origin, "X-Fracto-Mesh-Client": randomUUID() };
  const call = async (route, body) => {
    const response = await fetcher(server + route, {
      method: body ? "POST" : "GET",
      headers: { ...headers, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    need(response.ok, "Public mesh API returned HTTP " + response.status);
    return response.json();
  };
  return {
    policy: await call("/api/admin/mesh-levels/status", {}),
    production: await call("/api/tiles/mesh-production"),
  };
}

function inside_owner(root, run, env, container) {
  need(valid_id(container.Id), "Invalid registered container identity");
  const code =
    'const origin=new URL(process.env.FRACTO_UI_ORIGIN||"http://localhost:3006").origin;const r=await fetch("http://127.0.0.1:"+(process.env.FRACTO_ADMIN_PORT||3005)+"/mesh-levels/status",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error("Owner status unavailable");const s=(await r.json()).local;console.log(JSON.stringify({id:s.id,boot_id:s.boot_id,membership_revision:s.membership_revision}));';
  return JSON.parse(
    checked(
      run,
      root,
      [
        "container",
        "exec",
        container.Id,
        "node",
        "--input-type=module",
        "-e",
        code,
      ],
      env,
    ),
  );
}

function same_process(inside, public_owner) {
  need(
    inside.id === public_owner.id &&
      typeof inside.boot_id === "string" &&
      inside.boot_id === public_owner.boot_id &&
      inside.membership_revision === public_owner.membership_revision,
    "The public API does not reach the registered container's policy process; repair the proxy or localhost routing first",
  );
}

export function verify_mesh_owner(snapshot, expectedLevel, previous) {
  const local = snapshot.policy.local,
    members = [local, ...snapshot.policy.members];
  need(
    local && JSON.stringify(local.levels) === JSON.stringify([expectedLevel]),
    "Saved level differs from the requested host; no assignment was edited",
  );
  if (previous)
    need(
      local.id === previous.id &&
        local.membership_revision === previous.membership_revision,
      "Server identity or membership changed during repair",
    );
  need(
    !snapshot.policy.issue && members.length === 3 && local.membership_revision,
    "Lab membership is not verified",
  );
  const levels = members.flatMap((member) => member.levels || []);
  need(
    new Set(members.map((member) => member.id)).size === 3 &&
      new Set(levels).size === levels.length &&
      JSON.stringify(levels.slice().sort((a, b) => a - b)) === "[11,12,13]",
    "Duplicate identity or overlapping levels; repair stopped",
  );
  need(
    members.every(
      (member) =>
        member.membership_revision === local.membership_revision &&
        !member.hold &&
        !member.pending &&
        !member.membership_pending &&
        (member === local || member.reachable),
    ),
    "A lab member is unavailable or held",
  );
  return local;
}

export async function repair_mesh_host({
  server,
  apply = false,
  root = ROOT,
  interfaces = os.networkInterfaces(),
  host_environment = process.env,
  run = spawnSync,
  inspect_runtime = inspect,
  probe = mesh_probe,
  probe_inside = inside_owner,
  preflight,
  restart,
  sleep = delay,
  now = Date.now,
  log = console.log,
} = {}) {
  const url = new URL(server);
  need(
    server === url.origin &&
      url.protocol === "http:" &&
      url.port === "3000" &&
      Object.hasOwn(hosts, url.hostname),
    "Expected the canonical .98 or .182 lab URL on port 3000",
  );
  need(
    Object.values(interfaces)
      .flat()
      .some((item) => item?.address === url.hostname),
    "Run this command on the named server machine",
  );
  const before = inspect_runtime(root, run, host_environment);
  need(
    before.container.State?.Running === true,
    "Production container is not running; recover it through the installed launcher",
  );
  const running = mesh_runtime_policy(before.container),
    file = path.join(root, ".env");
  const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const plan = mesh_production_repair(source, running);
  const prior = await probe(server, plan.origin);
  const owner = verify_mesh_owner(prior, hosts[url.hostname]);
  same_process(
    await probe_inside(root, run, host_environment, before.container),
    owner,
  );
  const env = {
    ...host_environment,
    ...plan.updates,
    FRACTO_UI_ORIGIN: plan.origin,
  };
  const report = {
    server,
    server_id: owner.id,
    level: hosts[url.hostname],
    container: before.container.Name,
    worker_origin: plan.origin,
    running: public_policy(running),
    declared: public_policy(
      Object.fromEntries(
        Object.entries(parseEnv(source.replace(/^\uFEFF/, ""))).filter(
          ([key]) => fields.includes(key),
        ),
      ),
    ),
    host_overrides: public_policy(
      Object.fromEntries(
        Object.keys(plan.updates)
          .filter((key) => Object.hasOwn(host_environment, key))
          .map((key) => [key, host_environment[key]]),
      ),
    ),
    desired: plan.updates,
  };
  log(JSON.stringify(report, null, 2));
  if (!apply) return report;
  const configuration = JSON.parse(
    checked(
      run,
      root,
      ["compose", "-f", "compose.yaml", "config", "--format", "json"],
      env,
    ),
  );
  const image = configuration.services?.fracto?.image;
  need(image, "Production image reference is missing");
  const candidate = checked(
    run,
    root,
    ["image", "inspect", "--format", "{{.Id}}", image],
    env,
  );
  need(
    candidate === before.container.Image,
    "The image tag differs from the running image; finish the installed upgrade before repairing settings",
  );
  if (source !== plan.text) {
    if (fs.existsSync(file)) {
      const backup = file + ".mesh-production-backup-" + randomUUID();
      fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(backup, 0o600);
    }
    const temp = file + ".mesh-production-" + randomUUID();
    fs.writeFileSync(temp, plan.text, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, file);
  }
  const scoped = (command, args, options) =>
    run(command, args, { ...options, env });
  if (
    Object.entries(plan.updates).some(([key, value]) => running[key] !== value)
  ) {
    log(
      "Recreating the registered application with the existing image and explicit mesh policy.",
    );
    if (preflight) await preflight({ root, mode: "prod", run: scoped });
    else host_task(run, root, "cold_boot_preflight.js", ["prod"], env);
    if (restart) await restart({ managed: before.managed, root, run: scoped });
    else if (before.managed)
      host_task(run, root, "managed_production.js", ["upgrade"], env);
    else
      checked(
        scoped,
        root,
        [
          "compose",
          "-f",
          "compose.yaml",
          "up",
          "-d",
          "--no-build",
          "--no-deps",
          "--force-recreate",
          "fracto",
        ],
        env,
      );
  }
  const current = inspect_runtime(root, run, env),
    actual = mesh_runtime_policy(current.container);
  need(
    current.container.Image === before.container.Image &&
      Object.entries(plan.updates).every(
        ([key, value]) => actual[key] === value,
      ),
    "Running container did not load the requested policy",
  );
  const deadline = now() + 240000;
  let problem;
  while (now() < deadline) {
    try {
      const snapshot = await probe(server, plan.origin);
      const public_owner = verify_mesh_owner(snapshot, report.level, owner);
      same_process(
        await probe_inside(root, scoped, env, current.container),
        public_owner,
      );
      need(
        snapshot.production.enabled &&
          snapshot.production.allowed &&
          !snapshot.production.assignment_pending &&
          JSON.stringify(snapshot.production.assigned_levels) ===
            JSON.stringify([report.level]),
        "Container policy is correct but the public endpoint is not ready or routes to a different process",
      );
      const result = {
        ...report,
        running: public_policy(actual),
        verified: true,
        production_enabled: true,
        worker_allowed: true,
        ready: snapshot.production.ready,
      };
      log(JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      problem = error.message;
    }
    await sleep(3000);
  }
  throw Error("Repair did not pass public verification: " + problem);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (
    ![2, 3].includes(args.length) ||
    args[0] !== "--server" ||
    (args.length === 3 && args[2] !== "--apply")
  ) {
    console.error(
      "Usage: node scripts/repair_mesh_production.js --server http://10.0.0.98:3000 [--apply]",
    );
    process.exitCode = 2;
  } else
    try {
      await repair_mesh_host({
        server: args[1],
        apply: args.includes("--apply"),
      });
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
}
