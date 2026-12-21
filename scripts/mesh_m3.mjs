// M3 operator tool, run at the root of an updated lab checkout.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";

import {
  installation,
  offline,
  live,
  loadSurvey,
  hashFile,
  qualified,
  budget,
  survey,
} from "./prepare_mesh.mjs";
import { checked_ref } from "./push_check.js";
import { verify_main, compare_hosts } from "./production_release.js";
import {
  labs,
  owner,
  web,
  labPeer,
  ensure,
  read,
  digest,
  roots,
  verifyRoster,
} from "./mesh_m3_launch.js";
const root = path.resolve(import.meta.dirname, "..");
const config = path.join(root, "config", "mesh-m3");
const save = (file, data) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 4 * 1024 ** 2,
  }).trim();
const api = async (url, origin, body) => {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: origin,
      "X-Fracto-Mesh-Client": randomUUID(),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(
      body && /mesh-work\/(probe|audit|verify-windows)$/.test(url)
        ? 86400000
        : 120000,
    ),
  });
  ensure(response.ok, new URL(url).pathname + " HTTP " + response.status);
  return response.json();
};
const local = (host, route, body) =>
  api("http://127.0.0.1:" + route, web(host), body);
const status = (host) => local(host, "3004/mesh-production");
const inventory = (host) => local(host, "3004/mesh_inventory");
const targets = (host, p, action) =>
  local(host, "3004/mesh-work/targets", { revision: p.queue.revision, action });

export function checkInstall(info, c) {
  ensure(
    labs.includes(info.host) && c.Id === info.id && c.Image === info.image,
    "Unexpected installed lab container",
  );
  const env = Object.fromEntries(
    c.Config.Env.map((v) => [v.split("=")[0], v.slice(v.indexOf("=") + 1)]),
  );
  labPeer(info.host, env);
  ensure(
    env.FRACTO_MESH_PRODUCTION === "true" &&
      env.FRACTO_MESH_LAB_BYPASS === "true" &&
      env.FRACTO_ADMIN_SYNC_LAB_BYPASS === "true" &&
      env.FRACTO_AUTH_MODE === "none" &&
      env.FRACTO_AUTH_REQUIRED === "false",
    "Requires the existing isolated lab operator mode. No settings changed.",
  );
  ensure(
    c.Mounts.some(
      (m) =>
        m.Type === "bind" && m.Destination === "/app/config" && m.RW === false,
    ) && !c.Mounts.some((m) => m.Destination.startsWith("/app/config/")),
    "Expected read-only /app/config bind",
  );
}

function sources(info, warm = false) {
  return JSON.parse(
    docker(
      "exec",
      info.id,
      "node",
      "/app/scripts/mesh_m3_sources.mjs",
      warm ? "warm" : "index",
    ),
  );
}
export function frozenEvidence(set, info, commits) {
  const { report: r, issues } = set;
  ensure(
    same(r.info, info) &&
      issues.every((issue) => issue === "unsettled outbox") &&
      !r.state.outbox.some((row) => row.leases) &&
      qualified(r.qualification, info),
    "Need a stable frozen v1 survey without active leases and matching qualification. " +
      issues.join(", "),
  );
  for (const [name, revision] of Object.entries(commits)) {
    const b = r.before.revisions[name];
    ensure(
      b?.revision === revision && b.branch === "main" && !b.dirty,
      "Unverified build: " + name,
    );
  }
  const count = r.state.indexed[3];
  ensure(
    count &&
      count === r.state.roots.length &&
      budget(r, count, 0).migrationFits,
    "Insufficient capacity or missing roots",
  );
}

export function backupEvidence(r, b, rehearsal) {
  const s = rehearsal.restored;
  ensure(
    same(b.info, r.info) &&
      b.survey === r.audit_sha256 &&
      digest(b.sha256) &&
      rehearsal.sha256 === b.sha256 &&
      rehearsal.mode === b.mode &&
      ["metadata", "full"].includes(b.mode) &&
      same(s.integrity, ["ok"]) &&
      s.server === r.state.server &&
      s.index_sha256 === r.state.index_sha256 &&
      s.epoch === r.state.epoch &&
      s.revision === r.state.revision &&
      s.generation === r.state.generation &&
      same(s.targets, r.state.targets) &&
      /^fracto-mesh-rehearsal-[a-f0-9-]{36}$/.test(rehearsal.volume),
    "Backup or restore evidence differs from frozen survey",
  );
}

export function pair(evidence, release) {
  ensure(
    evidence.length === 2 &&
      labs.every((h) => evidence.some((e) => e.host === h)),
    "Need receipts from .98 and .182",
  );
  const sorted = labs.map((h) => evidence.find((e) => e.host === h));
  const roster = sorted.map((e) => e.receipt);
  const stamp = verifyRoster(roster, release);
  ensure(
    sorted.every(
      (e) =>
        digest(e.windows) &&
        e.windows === sorted[0].windows &&
        e.host !== undefined &&
        digest(e.audit) &&
        same(
          e.roots,
          roots.filter((c) => !stamp.missing_roots.includes(c)),
        ),
    ),
    "Level-3 source or coverage mismatch",
  );
  return roster;
}

export function initArgs(info, release, generation) {
  ensure(
    digest(release) && /^[a-zA-Z0-9_-][\w.-]*$/.test(generation),
    "Invalid initialization inputs",
  );
  return [
    "run",
    "--rm",
    "--read-only",
    "--network=none",
    "--no-healthcheck",
    "--pull=never",
    "--tmpfs",
    "/tmp",
    "--mount",
    "type=volume,src=" +
      info.volumes.tiles +
      ",dst=/var/lib/fracto/tiles,volume-nocopy",
    "--mount",
    "type=volume,src=" +
      info.volumes.index +
      ",dst=/var/lib/fracto/index,readonly,volume-nocopy",
    "-e",
    "FRACTO_TILE_MIN_FREE_BYTES=" + info.minimum,
    "-e",
    "FRACTO_MESH_GROUP_ID=flight-" + release,
    "-e",
    "FRACTO_TILE_INDEX_GENERATION_DIR=/var/lib/fracto/index/generations/" +
      generation,
    "--entrypoint",
    "node",
    info.image,
    "--max-old-space-size=16384",
    "servers/fracto-tiles-server/index.js",
    "--init-mesh-v2=" + release + ":3:3",
  ];
}

function idle(p, stamp) {
  return (
    same(p.fresh, stamp) &&
    p.enabled &&
    !p.assignment_pending &&
    p.queue.paused &&
    same(p.queue.targets, [
      { id: "flight", first: stamp.last, last: stamp.last, region: null },
    ]) &&
    !p.job &&
    p.workers.active === 0 &&
    p.workers.waiting === 0 &&
    !p.queue.counting &&
    !p.queue.scanning &&
    !p.queue.run
  );
}

function levels(n) {
  return Array.from({ length: n - 2 }, (_, i) => i + 3);
}

export function extension(stamp, proof) {
  const { level, count, coverage, previous, windows, release, namespace } =
    proof;
  ensure(
    level === stamp.last + 1 &&
      level <= 34 &&
      Number.isSafeInteger(count) &&
      count > 0 &&
      previous === stamp.coverage &&
      digest(coverage) &&
      digest(windows) &&
      namespace === stamp.namespace &&
      release === stamp.release,
    "Invalid level proof",
  );
  return {
    ...stamp,
    last: level,
    coverage,
    counts: { ...stamp.counts, [level]: count },
    extensions: [...(stamp.extensions ?? []), proof],
  };
}

// A witness may hold replicas after assignment, but never a production grant.
export function replicaInventory(p, stamp, grants, i) {
  const ready = i?.ready ?? p.ready ?? 0;
  if (ready === 0) return true;
  const settings = p.replication?.settings;
  if (
    !Number.isInteger(ready) ||
    ready < 0 ||
    settings?.enabled !== true ||
    settings.direction !== "receive" ||
    settings.revision !== "flight" ||
    !Number.isInteger(settings.maxLevel) ||
    settings.maxLevel < 3 ||
    settings.maxLevel > 34
  )
    return false;
  const allowed = grants.filter((level) => level <= settings.maxLevel);
  if (ready > allowed.reduce((sum, level) => sum + stamp.counts[level], 0))
    return false;
  return (
    !i ||
    (i.levels.every(
      (row) =>
        allowed.includes(row.level) && row.ready <= stamp.counts[row.level],
    ) &&
      i.levels.reduce((n, row) => n + row.ready, 0) === ready)
  );
}

export function launchGate(host, roster, release, { policy, p, i }, assigned) {
  const base = verifyRoster(roster, release);
  const stamp = (p.fresh?.extensions ?? []).reduce(extension, base);
  const ids = roster.map((r) => r.server).sort();
  const members = [policy.local, ...policy.members];
  const grants = levels(stamp.last - (assigned ? 0 : 1));
  ensure(
    labs.includes(host) &&
      !policy.issue &&
      policy.members.length === 1 &&
      policy.members[0].reachable &&
      policy.local.id === roster[labs.indexOf(host)].server &&
      same(members.map((m) => m.id).sort(), ids) &&
      members.every(
        (m) =>
          same(m.members, ids) &&
          m.group_id === "flight-" + release &&
          m.membership_revision &&
          m.membership_revision === policy.local.membership_revision &&
          !m.hold &&
          !m.pending &&
          !m.membership_pending &&
          !m.busy &&
          same(m.effective_levels, m.levels) &&
          same(m.levels, m.id === roster[0].server ? grants : []),
      ),
    "Wait for matching identities, membership and exclusive grants",
  );
  ensure(
    idle(p, stamp) &&
      same(p.assigned_levels, host === owner ? grants : []) &&
      i.namespace === stamp.namespace &&
      !i.invalid &&
      !i.stale &&
      i.total === i.ready &&
      (host === owner
        ? i.levels.every(
            (r) => grants.includes(r.level) && r.ready <= stamp.counts[r.level],
          ) &&
          levels(stamp.last - 1).every(
            (n) =>
              i.levels.find((r) => r.level === n)?.ready === stamp.counts[n],
          )
        : replicaInventory(p, stamp, grants, i)),
    "Expected clean, paused flight levels with all prior levels complete",
  );
  return stamp;
}

export function approval(stamp, level, localProof, remote, ids, host) {
  const next = extension(stamp, localProof);
  const advanced = host === owner;
  ensure(
    level === next.last &&
      idle(remote, advanced ? next : stamp) &&
      same(remote.assigned_levels, advanced ? [] : levels(stamp.last)) &&
      !remote.stale &&
      !remote.invalid &&
      (advanced
        ? replicaInventory(remote, stamp, levels(stamp.last))
        : remote.ready ===
          Object.values(stamp.counts).reduce((a, b) => a + b, 0)) &&
      (advanced || same(remote.flight_preview, localProof)),
    "Both probes must match. Admit on .182 before .98.",
  );
  return { members: [...ids].sort(), proof: localProof };
}

export async function submitLevel(p, count, call) {
  ensure(
    p.queue.paused &&
      Number.isInteger(count) &&
      count > 0 &&
      count <= p.fresh.counts[p.fresh.last],
    "No pending tiles for this level",
  );
  const q = await call("mesh-work/targets", {
    revision: p.queue.revision,
    action: "resume",
  });
  try {
    ensure(
      !q.paused &&
        q.revision === p.queue.revision + 1 &&
        same(q.targets, p.queue.targets),
      "Queue changed",
    );
    const { job } =
      count > 4096
        ? await call("mesh-work/flight-batch", { level: p.fresh.last })
        : await call("mesh-transforms/jobs", {
            level: p.fresh.last,
            count,
            region: { scope: 4, aspect_ratio: 1, focal_point: { x: 0, y: 0 } },
          });
    ensure(
      job.level === p.fresh.last &&
        job.total === Math.min(count, 4096) &&
        job.namespace === p.fresh.namespace,
      "Unexpected production job",
    );
    return job.id;
  } finally {
    const paused = await call("mesh-work/targets", {
      revision: q.revision,
      action: "pause",
    });
    ensure(paused.paused, "Pause discovery immediately in Mesh Transforms");
  }
}

export function inspect(info) {
  const [c] = JSON.parse(docker("container", "inspect", info.id));
  checkInstall(info, c);
  // The directive must land in this exact checkout's read-only bind.
  const source = c.Mounts.find((m) => m.Destination === "/app/config")
    .Source.replaceAll("\\", "/")
    .toLowerCase();
  const local = path.join(root, "config").replaceAll("\\", "/").toLowerCase();
  const linux = local.replace(/^([a-z]):\//, "$1/");
  ensure(
    [local, "/run/desktop/mnt/host/" + linux, "/host_mnt/" + linux].includes(
      source,
    ),
    "Wrong config bind path",
  );
}
async function verifyRouting(info, commits) {
  const inside = JSON.parse(
    docker(
      "exec",
      info.id,
      "node",
      "--input-type=module",
      "-e",
      `
    const get=async path=>(await fetch("http://127.0.0.1:"+path,{signal:AbortSignal.timeout(10000)})).json();
    const health=await get("3001/readyz"),inventory=await get("3004/mesh_inventory");
    console.log(JSON.stringify([health.startup_id,inventory.inventory_epoch]));
  `,
    ),
  );
  const health = await local(info.host, "3001/readyz");
  const inv = await inventory(info.host);
  ensure(
    inside.every(Boolean) &&
      same(inside, [health.startup_id, inv.inventory_epoch]) &&
      health.status === "ready",
    "Local API does not match the installed container",
  );
  for (const [name, revision] of Object.entries(commits)) {
    const repo = health.build_info.repositories[name];
    ensure(
      repo?.revision === revision && !repo.dirty,
      "Stale local service " + name,
    );
  }
}
const reportName = (dir, name) => path.join(dir, name + ".json");
async function initialize(dir, backup, info, commits, release) {
  const set = await loadSurvey(dir);
  frozenEvidence(set, info, commits);
  const r = set.report;
  const evidence = read(reportName(dir, "sources"));
  ensure(
    same(evidence.frozen, r.before) &&
      digest(evidence.windows) &&
      same(evidence.codes, [...r.state.roots].sort()),
    "Stale source probe",
  );
  const b = read(reportName(backup, "backup"));
  const rehearsal = read(reportName(backup, "rehearsal"));
  backupEvidence(r, b, rehearsal);
  ensure(
    (await hashFile(path.join(backup, "rollback.tar"))) === b.sha256,
    "Rollback archive changed",
  );
  docker("volume", "inspect", rehearsal.volume);
  offline(info);
  ensure(
    !fs.existsSync(reportName(dir, "receipt")) && !fs.existsSync(config),
    "Already prepared",
  );
  // A stopped installation may still have been restarted since rehearsal.
  ensure(
    !path.resolve(backup).includes(","),
    "Use a private backup path without commas",
  );
  docker(
    "run",
    "--rm",
    "--network=none",
    "--read-only",
    "--pull=never",
    "--no-healthcheck",
    "--user",
    "0:0",
    ...Object.entries(info.volumes).flatMap(([name, volume]) => [
      "--mount",
      "type=volume,src=" +
        volume +
        ",dst=/source/" +
        name +
        ",readonly,volume-nocopy",
    ]),
    "--mount",
    "type=bind,src=" + path.resolve(backup) + ",dst=/backup,readonly",
    "--entrypoint",
    "tar",
    info.image,
    "-C",
    "/source",
    "-df",
    "/backup/rollback.tar",
  );
  offline(info);
  const output = docker(...initArgs(info, release, r.state.generation));
  const receipt = JSON.parse(output.split("\n").at(-1));
  const proof = {
    host: info.host,
    image: info.image,
    audit: r.audit_sha256,
    windows: evidence.windows,
    roots: evidence.codes,
    receipt,
  };
  save(reportName(dir, "receipt"), proof);
  offline(info);
  console.log(
    "Created a separate paused store. Exchange only",
    reportName(dir, "receipt"),
  );
}

function arm(dir, peer, info, release) {
  const localProof = read(reportName(dir, "receipt"));
  const r = read(reportName(dir, "survey"));
  ensure(
    same(r.info, info) &&
      localProof.host === info.host &&
      localProof.image === info.image &&
      localProof.audit === r.audit_sha256,
    "Receipt does not match local installation",
  );
  armPair(localProof, read(peer), info, release);
  console.log(
    "M3 is armed for the next service start. Keep both hosts stopped until both are armed.",
  );
}

// Both paths validate their own evidence before publishing the same directive.
export function armPair(localProof, peer, info, release) {
  ensure(
    localProof.host === info.host && localProof.image === info.image,
    "Wrong local receipt",
  );
  const roster = pair([localProof, peer], release);
  offline(info);
  ensure(!fs.existsSync(config), "Deployment directive already present");
  const temp = config + "-" + randomUUID();
  fs.mkdirSync(temp);
  save(reportName(temp, "launch"), {
    mode: "fresh-level-3",
    host: info.host,
    release,
    windows: localProof.windows,
  });
  save(reportName(temp, "roster"), roster);
  offline(info);
  fs.renameSync(temp, config);
}

const freshState = async (host) => ({
  policy: await local(host, "3005/mesh-levels/status", {}),
  p: await status(host),
  i: await inventory(host),
});
async function operate(action, info, requested) {
  const { host } = info;
  const launch = read(reportName(config, "launch")),
    roster = read(reportName(config, "roster"));
  ensure(launch.host === host, "Unexpected deployment directive");
  const state = await freshState(host);
  const { policy, p, i } = state;
  const n = p.fresh?.last;
  ensure(
    Number.isInteger(n) && n >= 3 && n <= 34,
    "Expected the running M3 store",
  );
  const assigned = [policy.local, ...policy.members].some((m) =>
    same(m.levels, levels(n)),
  );
  const stamp = launchGate(host, roster, launch.release, state, assigned);
  const ready = i.levels.find((r) => r.level === n)?.ready ?? 0;
  const count = stamp.counts[n];
  const peer = web(labs.find((h) => h !== host));
  const remote = await api(peer + "/api/tiles/mesh-production", peer);
  const call = (route, body) => local(host, "3004/" + route, body);
  if (action === "probe" || action === "admit") {
    const level = requested;
    ensure(
      assigned && level === n + 1,
      "Assign and audit the current level before advancing one level",
    );
    ensure(host !== owner || ready === count, "Finish the current level first");
    if (action === "probe") {
      const index = await call("mesh-work/next-index");
      const ahead = host === owner && remote.fresh?.last === level;
      if (ahead) {
        const proof = remote.fresh.extensions.at(-1);
        const { windows, ...other } = proof;
        ensure(
          idle(remote, extension(stamp, proof)) && same(index, other),
          "Peer coverage differs",
        );
      } else {
        ensure(idle(remote, stamp), "Peer must be paused at the same level");
        const other = await api(peer + "/api/tiles/mesh-work/next-index", peer);
        ensure(
          same(index, other),
          "Different level " +
            level +
            " tile codes or counts. Stop before warming.",
        );
      }
      space(p, host === owner ? index.count : 0);
      const proof = await call("mesh-work/probe", { level });
      console.log({ host, proof });
      return;
    }
    ensure(p.flight_preview, "Run probe again after any restart");
    const evidence = approval(
      stamp,
      level,
      p.flight_preview,
      remote,
      roster.map((r) => r.server),
      host,
    );
    space(p, host === owner ? evidence.proof.count : 0);
    const file = reportName(config, "level-" + level);
    if (fs.existsSync(file))
      ensure(same(read(file), evidence), "Review conflicting level approval");
    else {
      const tmp = file + "." + randomUUID();
      save(tmp, evidence);
      fs.renameSync(tmp, file);
    }
    const admitted = await call("mesh-work/admit", { level });
    ensure(
      same(admitted, extension(stamp, evidence.proof)),
      "Unexpected admission",
    );
    console.log(
      "Admitted level",
      level,
      "on",
      host,
      "with discovery paused. Verify both hosts before assignment.",
    );
    return;
  }
  ensure(
    idle(remote, stamp) &&
      same(
        remote.assigned_levels,
        host === owner ? [] : levels(n - (assigned ? 0 : 1)),
      ) &&
      !remote.invalid &&
      !remote.stale &&
      (host !== owner ||
        replicaInventory(remote, stamp, levels(n - (assigned ? 0 : 1)))),
    "Wait for both hosts to agree on the paused level and grants",
  );
  if (action === "verify")
    return console.log({
      host,
      level: n,
      assigned,
      ready,
      total: count,
      gaps: stamp.missing_roots,
    });
  ensure(host === owner, "Run this action on " + owner + " only");
  ensure(requested === n, "Specify the current level with --level-" + n);
  if (action === "assign") {
    if (assigned) return console.log("Already assigned to " + host);
    const result = await local(host, "3005/mesh-levels/save", {
      levels: levels(n),
      request_id: randomUUID(),
      expected_revision: policy.local.revision,
      membership_revision: policy.local.membership_revision,
    });
    ensure(
      result.operation?.phase === "committed",
      "Assignment incomplete. Check status before retrying.",
    );
    console.log("Level", n, "assigned. Both queues remain paused.");
    return;
  }
  ensure(assigned, "Assign the current level first");
  if (action === "begin") {
    ensure(ready < count, "Level is complete. Run audit instead.");
    space(p, count - ready);
    if (n === 3) {
      const current = sources(info, true);
      ensure(
        current.windows === launch.windows &&
          same(current.missing, stamp.missing_roots),
        "Root sources changed",
      );
    } else if (!ready) await call("mesh-work/verify-windows", { level: n });
    const id = await submitLevel(p, count - ready, call);
    console.log(
      "Submitted level",
      n,
      "job",
      id,
      "and paused further discovery. Keep automation tabs closed.",
    );
    return;
  }
  ensure(ready === count, "Current level is incomplete");
  const audit = await call("mesh-work/audit", { level: n });
  const file = path.join("tmp", "m3-audit-" + n + "-" + Date.now() + ".json");
  save(file, audit);
  ensure(
    audit.passed &&
      audit.namespace === stamp.namespace &&
      audit.level === n &&
      audit.levels[0].indexed === ready,
    "Level audit failed. Inspect " + file,
  );
  console.log(
    "Indexed level",
    n,
    "passed",
    file,
    "Uncovered roots:",
    stamp.missing_roots,
  );
}
function space(p, count) {
  const disk = p.performance?.resources;
  ensure(
    disk && disk.free > disk.reserve + 2 * 1024 ** 3 + 1250000 * count,
    "Missing storage reading or inadequate headroom",
  );
}

const usage =
  "node scripts/mesh_m3.mjs check | verify | freeze NEW_DIR --pause-v1 | initialize DIR BACKUP --create-empty | arm DIR PEER_RECEIPT --next-start-v2 | assign|begin|audit|probe|admit --level-N | disarm --next-start-v1";
export function parse(args) {
  const [action, ...rest] = args;
  if (["assign", "begin", "audit", "probe", "admit"].includes(action)) {
    if (action === "audit" && rest.length === 0)
      return { action, files: [], level: 3 };
    const match = /^--level-([1-9]\d?)$/.exec(rest[0]);
    const level = Number(match?.[1]);
    ensure(
      rest.length === 1 &&
        level >= (["probe", "admit"].includes(action) ? 4 : 3) &&
        level <= 34,
      usage,
    );
    return { action, files: [], level };
  }
  const modes = {
    check: [],
    verify: [],
    freeze: [1, "--pause-v1"],
    initialize: [2, "--create-empty"],
    arm: [2, "--next-start-v2"],
    disarm: [0, "--next-start-v1"],
  };
  ensure(Object.hasOwn(modes, action), usage);
  const [n = 0, flag] = modes[action];
  ensure(
    rest.length === n + Number(!!flag) &&
      (!flag || rest[n] === flag) &&
      rest.slice(0, n).every((x) => x && !x.startsWith("-")),
    usage,
  );
  return { action, files: rest.slice(0, n) };
}

async function main() {
  const {
    action,
    level,
    files: [dir, other],
  } = parse(process.argv.slice(2));
  ensure(process.cwd() === root, "Run from the checkout root");
  const stopped = ["initialize", "arm", "disarm"].includes(action);
  const info = installation(stopped);
  const { host } = info;
  ensure(labs.includes(host), "Only .98 and .182 may participate");
  if (action === "disarm") {
    offline(info);
    ensure(read(reportName(config, "launch")).host === host, "Wrong M3 host");
    const backup = config + "-disabled-" + randomUUID();
    fs.renameSync(config, backup);
    console.log(
      "Removed the M3 launch directive for next start. Retained at",
      backup,
    );
    return;
  }
  inspect(info);
  const commits = verify_main(root),
    release = checked_ref(commits).split("/").at(-1);
  if (action === "initialize")
    return initialize(dir, other, info, commits, release);
  if (action === "arm") return arm(dir, other, info, release);
  await compare_hosts(commits, labs.map(web));
  await verifyRouting(info, commits);
  if (action !== "check" && action !== "freeze")
    return operate(action, info, level);
  ensure(!fs.existsSync(config), "M3 already armed");
  const before = await live(host);
  const p = await status(host);
  ensure(
    p.allowed && !p.rollout.browserPrefix && !before.hold,
    "Check worker access, prefix and membership",
  );
  const coverage = sources(info);
  console.log(
    JSON.stringify(
      {
        host,
        release,
        profile: 1,
        levels: before.levels,
        job: before.job,
        paused: before.paused,
        workers: before.workers,
        ...coverage,
      },
      null,
      2,
    ),
  );
  if (action === "check") return;
  ensure(
    !fs.existsSync(dir) &&
      !before.job &&
      !before.workers.active &&
      !before.workers.waiting &&
      !before.discovery,
    "Close automation, drain work, and supply a new directory",
  );
  execFileSync(process.execPath, ["scripts/qualify-mesh.mjs"], {
    stdio: "inherit",
  });
  if (!p.queue.paused)
    ensure((await targets(host, p, "pause")).paused, "Pause failed");
  const proof = sources(info, true);
  await survey(dir, { flight: true });
  const set = await loadSurvey(dir);
  frozenEvidence(set, info, commits);
  ensure(
    same(proof.codes, [...set.report.state.roots].sort()) &&
      same(proof.codes, coverage.codes),
    "Disk and API root coverage differ",
  );
  save(reportName(dir, "sources"), { ...proof, frozen: set.report.before });
  console.log(
    "Frozen v1 and verified all indexed level-3 windows",
    proof.windows,
  );
}

if (import.meta.filename === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
