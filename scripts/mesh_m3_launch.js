import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual as same } from "node:util";
const SERVICE_NAME_TILES = "fracto-tiles-server",
  SERVICE_NAME_ADMIN = "fracto-admin-server";

export const labs = ["10.0.0.98", "10.0.0.182"];
export const owner = labs[0];
export const web = (host) => "http://" + host + ":3000";
export const roots = Array.from({ length: 32 }, (_, n) =>
  n.toString(4).padStart(3, "0"),
);
export const ensure = (ok, reason) => {
  if (!ok) throw Error(reason);
};
export const digest = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export const read = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));

export function labPeer(host, env) {
  ensure(labs.includes(host), "Expected a lab host");
  const peer = web(labs.find((h) => h !== host));
  let entry;
  try {
    entry = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}")[peer];
  } catch {
    throw Error("Malformed lab peer configuration");
  }
  ensure(
    entry?.endpoint === peer + "/api/admin" &&
      typeof entry.token === "string" &&
      entry.token.length >= 32,
    "Missing trusted lab peer " + peer,
  );
  ensure(
    [env.FRACTO_UI_ORIGIN, env.FRACTO_LAB_SYNC_ORIGIN].some(
      (x) => x && new URL(x).origin === web(host),
    ),
    "Local lab UI origin mismatch",
  );
  return peer;
}

export function verifyRoster(roster, release) {
  ensure(
    digest(release) && Array.isArray(roster) && roster.length === 2,
    "Expected two M3 receipts",
  );
  const [{ server: a, ...left }, { server: b, ...right }] = roster;
  ensure(
    [a, b].every(
      (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id),
    ) &&
      a !== b &&
      same(left, right),
    "Duplicate identity or mismatched M3 receipts",
  );
  ensure(
    left.release === release &&
      left.paused === true &&
      left.first === 3 &&
      left.last === 3 &&
      left.layout === "shortcode" &&
      left.source === "remote-default" &&
      digest(left.coverage) &&
      /^[a-f0-9]{32}$/.test(left.namespace) &&
      same(Object.keys(left.counts), ["3"]) &&
      !left.extensions &&
      left.counts[3] > 0 &&
      Array.isArray(left.missing_roots) &&
      same(
        roots.filter((c) => left.missing_roots.includes(c)),
        left.missing_roots,
      ) &&
      left.counts[3] === 32 - left.missing_roots.length,
    "Unexpected M3 scope or root coverage",
  );
  const { paused, ...stamp } = left;
  return stamp;
}

// This explicit operator configuration is outside both inventory trees.
// Never select a profile based on the existence of a store.
export function configure_mesh_launch(
  service,
  env,
  args,
  dir = path.resolve(import.meta.dirname, "../config/mesh-m3"),
) {
  if (![SERVICE_NAME_TILES, SERVICE_NAME_ADMIN].includes(service)) return;
  let stat;
  try {
    stat = fs.lstatSync(dir);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  ensure(stat.isDirectory(), "Invalid M3 configuration directory");
  const launch = read(path.join(dir, "launch.json"));
  const { host, release, mode, replicaMaxLevel = 3 } = launch;
  const v3 = mode === "fresh-v3";
  ensure(
    (mode === "fresh-level-3" || v3) && env.FRACTO_MESH_PRODUCTION === "true",
    "Invalid M3 launch mode",
  );
  const config = v3 ? path.join(dir, "v3") : dir;
  if (v3)
    ensure(fs.lstatSync(config).isDirectory(), "Invalid v3 configuration");
  const file = path.join(config, "roster.json");
  if (v3) ensure(fs.lstatSync(file).isFile(), "Invalid v3 roster");
  const roster = read(file);
  const stamp = verifyRoster(roster, release);
  let flag = "--mesh-v2=" + release + ":3:3";
  if (v3) {
    const { run, binding, proof } = stamp;
    ensure(
      stamp.schema === 3 &&
        stamp.profile?.version === 3 &&
        stamp.ceiling === 5 &&
        replicaMaxLevel === 3 &&
        /^[a-f0-9-]{36}$/.test(run) &&
        digest(binding) &&
        digest(proof) &&
        same(launch, {
          mode,
          host,
          release,
          run,
          binding,
          proof,
          replicaMaxLevel: 3,
        }),
      "Unbound v3 launch",
    );
    flag = "--mesh-v3=" + [release, run, binding, proof, 3, 5].join(":");
  } else ensure(!stamp.schema && !stamp.profile, "Expected v2 roster");

  ensure(
    Number.isInteger(replicaMaxLevel) &&
      replicaMaxLevel >= 3 &&
      replicaMaxLevel <= 34,
    "Invalid replica level limit",
  );
  env.FRACTO_MESH_LEVEL_PEERS = JSON.stringify([labPeer(host, env)]);
  env.FRACTO_MESH_GROUP_ID = "flight-" + release;
  env.FRACTO_MESH_REPLICATION_PEERS = env.FRACTO_MESH_LEVEL_PEERS;
  env.FRACTO_MESH_FLIGHT_MEMBER = roster[labs.indexOf(host)].server;
  env.FRACTO_MESH_REPLICA_MAX_LEVEL = String(replicaMaxLevel);
  if (service === SERVICE_NAME_TILES) args.push(flag, "--mesh-roster=" + file);
}
