import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const hosts = ["10.0.0.98", "10.0.0.182"];
const old = "http://10.0.0.194:3101";
const web = (ip) => "http://" + ip + ":3000";
const root = path.resolve(import.meta.dirname, "..");
function check(condition, message) {
  if (!condition) throw Error(message);
}

function validate_origin(origin) {
  check(
    typeof origin === "string" &&
      origin.startsWith("https://") &&
      new URL(origin).origin === origin &&
      !["3006", "3106"].includes(new URL(origin).port),
    "Supply the trusted HTTPS proxy origin without a trailing slash",
  );
}
export function settings(source, peer, origin, token) {
  const env = parseEnv(source);
  check(hosts.map(web).includes(peer), "Unexpected lab peer");
  validate_origin(origin);
  check(
    /^[a-fA-F0-9]{64}$/.test(token),
    "Expected a pair-specific 64-character hexadecimal secret",
  );
  check(
    !env.FRACTO_AUTH_MODE || env.FRACTO_AUTH_MODE === "none",
    "Refusing to replace authenticated service settings",
  );
  check(
    env.FRACTO_AUTH_REQUIRED !== "true",
    "Refusing to disable required authentication",
  );
  let peers;
  try {
    peers = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}");
  } catch {
    throw Error("Invalid peer configuration");
  }
  check(
    peers && typeof peers === "object" && !Array.isArray(peers),
    "Invalid peer configuration",
  );
  const endpoint = peer + "/api/admin";
  for (const [url, entry] of Object.entries(peers)) {
    check(
      url !== peer || (entry.endpoint === endpoint && entry.token === token),
      "Existing peer differs. Resolve explicitly before continuing",
    );
    check(
      url === peer ||
        (url.replace(/\/+$/, "") !== peer && entry.token !== token),
      "Duplicate address or reused pair credential",
    );
  }
  peers[peer] = { endpoint, token };
  const map = JSON.stringify(peers);
  check(
    !map.includes("'") && !map.includes("\\"),
    "Edit complex quoted peer maps manually",
  );
  const updates = {
    FRACTO_UI_ORIGIN: origin,
    FRACTO_LAB_SYNC_ORIGIN: hosts.map(web).find((url) => url !== peer),
    FRACTO_AUTH_MODE: "none",
    FRACTO_AUTH_REQUIRED: "false",
    FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
    FRACTO_MESH_LAB_BYPASS: "true",
    FRACTO_MESH_PRODUCTION: "true",
    FRACTO_MESH_BROWSER_LIMIT: "4",
    FRACTO_MESH_LAB_PEER: peer,
    FRACTO_DATABASE_SYNC_PEERS: map,
  };
  check(
    !env.FRACTO_MESH_BROWSER_PREFIX,
    "A browser prefix restriction is already configured",
  );
  return update_env(source, updates);
}

export function lab_origin(source, ip, https) {
  if (https !== undefined) validate_origin(https);
  check(hosts.includes(ip), "Unexpected lab host");
  return update_env(source, {
    FRACTO_LAB_SYNC_ORIGIN: web(ip),
    ...(https && { FRACTO_UI_ORIGIN: https }),
  });
}

function update_env(source, updates) {
  const env = parseEnv(source);
  let text = source;
  for (const [name, value] of Object.entries(updates)) {
    const pattern = new RegExp(
      "^[ \\t]*(?:export[ \\t]+)?" + name + "[ \\t]*=.*$",
      "gm",
    );
    const matches = text.match(pattern) || [];
    check(
      matches.length === (Object.hasOwn(env, name) ? 1 : 0),
      "Duplicate or unsupported setting " + name,
    );
    const line = name + "='" + value + "'";
    if (matches.length) {
      check(
        parseEnv(matches[0])[name] === env[name],
        "Unsupported multiline setting " + name,
      );
      text = text.replace(pattern, () => line);
    } else text += (text.endsWith("\n") ? "" : "\n") + line + "\n";
  }
  const result = parseEnv(text);
  for (const [name, value] of Object.entries({ ...env, ...updates }))
    check(result[name] === value, "Unexpected setting change " + name);
  return text;
}

async function secret() {
  check(process.stdin.isTTY, "Run setup from an interactive terminal");
  const input = createInterface({
    input: process.stdin,
    output: new Writable({
      write(chunk, encoding, done) {
        done();
      },
    }),
    terminal: true,
    historySize: 0,
  });
  console.log(
    "Enter the same new 64-hex-character pair secret on both machines (hidden).",
  );
  try {
    return (await input.question("")).trim();
  } finally {
    input.close();
  }
}

export async function verify(call, peer, pair) {
  const p = await call("tiles/mesh-production");
  check(
    p.enabled &&
      p.allowed &&
      p.rollout?.browserLimit === 4 &&
      !p.rollout.browserPrefix &&
      !p.job &&
      !p.queue?.run &&
      !p.assignment_pending,
    "Expected idle production and four authorized slots",
  );
  for (const action of ["status", "peer"]) {
    const { settings, stats } = await call("admin/mesh-sharing/" + action, {
      server_url: peer,
    });
    check(
      !settings.enabled &&
        !stats.pending &&
        !stats.active &&
        !stats.retrying &&
        !stats.conflicts,
      "Expected disabled, idle sharing",
    );
  }
  const levels = (url, action = "status", data = {}) =>
    call("admin/mesh-levels/" + action, { server_url: url, ...data });
  const revisions = (s) => ({
    local_revision: s.local.revision,
    remote_revision: s.remote.revision,
  });
  const idle = (s) => [s.local, s.remote].every((x) => !x.busy && !x.pending);
  const exact = (value, n) =>
    Array.isArray(value) && value.length === 1 && value[0] === n;
  if (!pair) return;
  check(peer === web(hosts[1]), "Run pair on .98 only");
  let next;
  try {
    next = await levels(peer);
  } catch (e) {
    if (e.message !== "mesh_partner_mismatch") throw e;
    const prior = await levels(old);
    for (const action of ["status", "peer"]) {
      const s = await call("admin/mesh-sharing/" + action, { server_url: old });
      check(
        !s.settings.enabled &&
          !s.stats.active &&
          !s.stats.pending &&
          !s.stats.retrying,
        "Old sharing must be disabled and drained",
      );
    }
    check(
      idle(prior) &&
        exact(prior.remote.levels, 11) &&
        (exact(prior.local.levels, 12) || prior.local.levels?.length === 0) &&
        prior.local.partner === prior.remote.id &&
        prior.remote.partner === prior.local.id,
      "Unexpected previous assignment",
    );
    const paused = await levels(old, "save", {
      ...revisions(prior),
      local: [],
      remote: [11],
    });
    await levels(old, "release", revisions(paused));
    next = await levels(peer);
  }
  check(idle(next), "The new pair is busy");
  if (exact(next.local.levels, 12) && exact(next.remote.levels, 13)) return;
  check(
    next.local.levels?.length === 0 && next.remote.levels === null,
    "Unexpected levels. Review both assignments before changing them",
  );
  const result = await levels(peer, "save", {
    ...revisions(next),
    local: [12],
    remote: [13],
  });
  check(
    exact(result.local.levels, 12) &&
      exact(result.remote.levels, 13) &&
      idle(result),
    "Confirm the division in Server Awareness",
  );
}

async function main() {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .map((a) => a.address);
  const here = hosts.filter((ip) => ips.includes(ip));
  check(here.length === 1, "Run on exactly one of the intended lab hosts");
  const peer = web(hosts.find((ip) => ip !== here[0]));
  const file = path.join(root, ".env");
  const source = fs.readFileSync(file, "utf8");
  const command = process.argv[2];
  if (command === "configure" || command === "origin") {
    check(
      command === "origin" || process.argv[3]?.startsWith("https://"),
      "Provide the trusted HTTPS UI origin",
    );
    const text =
      command === "origin"
        ? lab_origin(source, here[0], process.argv[3])
        : settings(source, peer, process.argv[3], await secret());
    if (text === source) return console.log("Already configured");
    const backup = file + ".mesh-backup-" + Date.now();
    fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
    const temp = file + ".mesh-" + randomUUID();
    fs.writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, file);
    return console.log(
      "Lab configuration saved. Backup",
      path.basename(backup),
      "Restart through the installed lab launcher.",
    );
  }
  check(
    ["verify", "pair"].includes(command),
    "Expected configure, origin, verify or pair",
  );
  const origin = parseEnv(source).FRACTO_UI_ORIGIN;
  check(
    new URL(origin).protocol === "https:" && new URL(origin).origin === origin,
    "Expected a secure browser origin",
  );
  const call = async (route, body) => {
    const res = await fetch(origin + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "X-Fracto-Mesh-Client": randomUUID(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(35000),
      redirect: "error",
    });
    const data = await res.json();
    check(res.ok, data.error || "Check lab HTTP status " + res.status);
    return data;
  };
  await verify(call, peer, command === "pair");
  console.log(
    "Verified",
    here[0],
    "four slots and idle reciprocal sharing with",
    peer,
  );
  if (command === "pair")
    console.log(
      "Level 12 on .98 and level 13 on .182. Sharing remains disabled.",
    );
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
