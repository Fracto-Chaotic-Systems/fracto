import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import express from "express";
import { LevelPolicy } from "../servers/fracto-tiles-server/terrain/LevelPolicy.js";
import { create_terrain_cache_handlers } from "../servers/fracto-tiles-server/terrain/Jobs.js";
import {
  create_mesh_levels_router,
  create_mesh_peer_router,
} from "../servers/fracto-admin-server/handlers/mesh_sync.js";

function policy(t, epoch) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE inventory_values(collection TEXT,key TEXT,value TEXT,PRIMARY KEY(collection,key))",
  );
  return new LevelPolicy({
    inventory: { epoch },
    journal: { db, pending: new Map() },
  });
}
async function pair(t) {
  const a = policy(t, "A"),
    b = policy(t, "B"),
    server_url = "https://lab-b";
  const app = express(),
    peers = () => new Map([[server_url, { token: "x".repeat(32) }]]);
  const control = { busy: false, fail: null };
  app.use(express.json());
  app.use(
    "/peer",
    create_mesh_peer_router({ peers, local: async () => assert.fail() }),
  );
  app.use(
    create_mesh_levels_router({
      peers,
      local: async (_, body) => a.apply(body, () => false),
      remote: async (_, path, body) => {
        assert.equal(path, "/levels");
        if (body.action === control.fail) throw Error("offline");
        return b.apply(body, () => control.busy);
      },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const post = async (path, body = {}) =>
    fetch("http://127.0.0.1:" + server.address().port + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ server_url, ...body }),
    });
  const save = (local, remote, extra) =>
    post("/save", {
      local,
      remote,
      local_revision: a.state.revision,
      remote_revision: b.state.revision,
      ...extra,
    });
  return { a, b, post, save, control };
}
test("trusted pair assigns independent levels, persists and rejects stale or unsafe edits", async (t) => {
  const { a, b, post, save, control } = await pair(t);
  assert.equal(a.levels, null);
  assert.equal((await post("/peer/levels")).status, 403);
  assert.equal(
    (await post("/status", { server_url: "https://untrusted" })).status,
    400,
  );
  for (const bad of [[13], [12, 12], [1], [35], [12.5], ["12"]])
    assert.equal((await save(bad, [13])).status, 400);
  control.busy = true;
  assert.equal((await save([12], [13])).status, 409);
  control.busy = false;
  assert.equal(a.levels, null);
  assert.equal((await save([12], [13])).status, 200);
  assert.deepEqual(new LevelPolicy(a.store).levels, [12]);
  assert.deepEqual(b.levels, [13]);
  assert.equal((await save([13], [12], { local_revision: "A" })).status, 409);
  const handlers = create_terrain_cache_handlers({
    inventory_store: { levelPolicy: a },
  });
  const res = {
    status(n) {
      assert.equal(n, 409);
      return this;
    },
    json(value) {
      return value.error;
    },
  };
  assert.equal(
    handlers.start_region({ body: { level: 13 } }, res),
    "mesh_level_not_assigned",
  );
  assert.equal((await save([14, 12], [])).status, 200);
  assert.deepEqual(a.levels, [12, 14]);
  assert.deepEqual(b.levels, []);
});
test("interrupted handoff keeps old and new ownership disjoint until retry", async (t) => {
  const { a, b, save, control } = await pair(t);
  await save([12], [13]);
  control.fail = "prepare";
  assert.equal((await save([13], [12])).status, 503);
  assert.deepEqual(new LevelPolicy(a.store).levels, []);
  assert.deepEqual(b.levels, [13]);
  control.fail = "commit";
  assert.equal((await save([13], [12])).status, 503);
  assert.deepEqual(a.levels, [13]);
  assert.deepEqual(b.levels, []);
  control.fail = null;
  assert.equal((await save([13], [12])).status, 200);
  assert.deepEqual(b.levels, [12]);
  assert.equal(a.permits(12), false);
});
