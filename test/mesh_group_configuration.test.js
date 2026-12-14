import test from "node:test";
import assert from "node:assert/strict";
import { parseEnv } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mesh_level_peers } from "@fracto/sdk/utils/SyncPeers.js";
import { mesh_group_settings } from "../scripts/configure_mesh_group.js";

const main = "http://10.0.0.194:3101",
  a = "http://10.0.0.98:3000",
  b = "http://10.0.0.182:3000";
const secret = "active-shared-lab-secret-".repeat(2);
const connection = (endpoint, token = secret) => ({ endpoint, token });

test("configuration command works on deployment hosts without npm dependencies", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-mesh-config-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-mesh-config-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, "scripts"));
  const script = path.join(root, "scripts", "configure_mesh_group.mjs");
  fs.copyFileSync(
    new URL("../scripts/configure_mesh_group.js", import.meta.url),
    script,
  );
  fs.writeFileSync(
    path.join(root, ".env"),
    "FRACTO_DATABASE_SYNC_PEERS='" +
      JSON.stringify({ [main]: connection("http://10.0.0.194:3105") }) +
      "'\n",
  );
  const result = spawnSync(
    process.execPath,
    [
      script,
      "--local",
      a,
      "--members",
      [main, a, b].join(","),
      "--credential-peer",
      main,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout + result.stderr).includes(secret), false);
  assert.equal(
    fs
      .readdirSync(root)
      .some((name) => name.startsWith(".env.mesh-group-backup-")),
    true,
  );
  assert.deepEqual(
    JSON.parse(
      parseEnv(fs.readFileSync(path.join(root, ".env"), "utf8"))
        .FRACTO_MESH_LEVEL_PEERS,
    ),
    [b, main].sort(),
  );
});

test("explicit mesh membership selects canonical peers without changing the general address book", () => {
  const peers = {
    [main]: connection("http://10.0.0.194:3105"),
    [a]: connection(a + "/api/admin"),
    [b]: connection(b + "/api/admin"),
    "https://other.example": connection("https://other.example/api/admin"),
  };
  const env = {
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify(peers),
    FRACTO_MESH_LEVEL_PEERS: JSON.stringify([a, b]),
  };
  assert.deepEqual([...mesh_level_peers(env).keys()], [a, b]);
  assert.equal(
    JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS)["https://other.example"].token,
    secret,
  );
  assert.equal(
    mesh_level_peers({
      FRACTO_DATABASE_SYNC_PEERS: env.FRACTO_DATABASE_SYNC_PEERS,
    }).size,
    4,
  );
});

test("invalid or unknown selections fail closed instead of reducing membership", () => {
  const env = {
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify({
      [a]: connection(a + "/api/admin"),
    }),
  };
  for (const raw of [
    "true",
    "{}",
    "not-json",
    JSON.stringify([b]),
    JSON.stringify([a, a]),
    JSON.stringify([a, a + "/"]),
  ])
    assert.throws(
      () => mesh_level_peers({ ...env, FRACTO_MESH_LEVEL_PEERS: raw }),
      { code: "invalid_mesh_peer_configuration" },
    );
});

test("group helper preserves existing secrets and unrelated settings, adds only explicit lab connections", () => {
  const peers = {
    [main]: connection("http://10.0.0.194:3105"),
    "https://other.example": connection(
      "https://other.example/api/admin",
      "other-secret-".repeat(4),
    ),
  };
  const source =
    "KEEP_ME=unchanged\nFRACTO_DATABASE_SYNC_PEERS='" +
    JSON.stringify(peers) +
    "'\n";
  const options = { local: a, members: [main, a, b], credential_peer: main };
  const { text } = mesh_group_settings(source, options),
    env = parseEnv(text);
  assert.equal(env.KEEP_ME, "unchanged");
  assert.deepEqual(JSON.parse(env.FRACTO_MESH_LEVEL_PEERS), [b, main].sort());
  const result = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS);
  assert.deepEqual(result[main], peers[main]);
  assert.deepEqual(
    result["https://other.example"],
    peers["https://other.example"],
  );
  assert.deepEqual(result[b], connection(b + "/api/admin"));
  assert.equal(mesh_group_settings(text, options).text, text);
});

test("group helper does not invent credentials, omit self or accept duplicate identities", () => {
  const source = "FRACTO_DATABASE_SYNC_PEERS='{}'\n";
  assert.throws(
    () => mesh_group_settings(source, { local: a, members: [a, b] }),
    /Missing trusted connection/,
  );
  assert.throws(
    () => mesh_group_settings(source, { local: a, members: [b] }),
    /including this server/,
  );
  assert.throws(
    () => mesh_group_settings(source, { local: a, members: [a, a] }),
    /distinct mesh members/,
  );
});
