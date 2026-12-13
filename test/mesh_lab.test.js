import test from "node:test";
import assert from "node:assert/strict";
import { parseEnv } from "node:util";
import { lab_origin, settings, verify } from "../scripts/mesh_lab.js";
const peer = "http://10.0.0.182:3000",
  origin = "https://a.lab.example",
  token = "a".repeat(64);
test("lab configuration is repeatable, preserves other peers, and requires HTTPS", () => {
  const src =
    "OTHER=retain\r\nFRACTO_DATABASE_SYNC_PEERS='" +
    JSON.stringify({ old: { token: "b".repeat(64) } }) +
    "'\r\n";
  const text = settings(src, peer, origin, token),
    env = parseEnv(text);
  assert.equal(env.OTHER, "retain");
  assert.equal(env.FRACTO_MESH_BROWSER_LIMIT, "4");
  assert.equal(env.FRACTO_UI_ORIGIN, origin);
  assert.equal(env.FRACTO_LAB_SYNC_ORIGIN, "http://10.0.0.98:3000");
  const fixed = lab_origin(text, "10.0.0.182");
  assert.deepEqual(parseEnv(fixed), {
    ...env,
    FRACTO_LAB_SYNC_ORIGIN: "http://10.0.0.182:3000",
  });
  assert.equal(lab_origin(fixed, "10.0.0.182"), fixed);
  assert.equal(
    parseEnv(lab_origin(fixed, "10.0.0.182", "https://new.example"))
      .FRACTO_UI_ORIGIN,
    "https://new.example",
  );
  assert.throws(() => lab_origin(fixed, "10.0.0.182", "http://new.example"));
  assert.throws(() => lab_origin(text, "10.0.0.194"));
  assert.equal(
    JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS).old.token,
    "b".repeat(64),
  );
  assert.equal(settings(text, peer, origin, token), text);
  assert.throws(() => settings(src, peer, peer, token));
  assert.throws(() => settings(text, peer, origin, "c".repeat(64)));
  assert.throws(() =>
    settings("FRACTO_AUTH_REQUIRED=true", peer, origin, token),
  );
});
test("verify never writes and pairing pauses only the migrating host before release", async () => {
  const writes = [];
  let released = false;
  const call = async (route, body) => {
    if (route === "tiles/mesh-production")
      return { enabled: true, allowed: true, rollout: { browserLimit: 4 } };
    if (route.includes("sharing"))
      return { settings: { enabled: false }, stats: {} };
    if (route.endsWith("/status") && body.server_url === peer && !released)
      throw Error("mesh_partner_mismatch");
    if (!route.endsWith("/status"))
      writes.push([route, body.local, body.remote]);
    if (route.endsWith("/release")) released = true;
    return {
      local: {
        id: "b",
        partner: "c",
        revision: "x",
        levels: body.local ?? (released ? [] : [12]),
      },
      remote: {
        id: "c",
        partner: "b",
        revision: "y",
        levels: body.remote ?? (released ? null : [11]),
      },
    };
  };
  await verify(call, peer, false);
  assert.equal(writes.length, 0);
  await verify(call, peer, true);
  assert.deepEqual(writes, [
    ["admin/mesh-levels/save", [], [11]],
    ["admin/mesh-levels/release", undefined, undefined],
    ["admin/mesh-levels/save", [12], [13]],
  ]);
});
test("an unavailable peer cannot initiate release", async () => {
  await assert.rejects(
    verify(
      async (route) => {
        if (route.includes("production"))
          return { enabled: true, allowed: true, rollout: { browserLimit: 4 } };
        if (route.includes("sharing")) throw Error("not configured");
        assert.fail();
      },
      peer,
      true,
    ),
    /not configured/,
  );
});
