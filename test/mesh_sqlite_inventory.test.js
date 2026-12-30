import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SqliteInventoryJournal } from "@fracto/sdk/terrain/SqliteInventoryJournal.js";
import { InventoryJournal } from "@fracto/sdk/terrain/InventoryJournal.js";
import { MeshInventory } from "@fracto/sdk/terrain/Inventory.js";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import { MeshInventoryStore } from "@fracto/sdk/terrain/InventoryStore.js";

const identity = { source_generation: "sqlite-test" },
  namespace = terrain_namespace(identity);
const windowFields = {neighbor_mask:0,window_sha256:"b".repeat(64)};
const entry = (short_code) => ({
  short_code,
  namespace,
  compressed_bytes: 100, ...windowFields, dependency_current:true,
  sha256: "a".repeat(64),
});

test("a grouped SQLite journal commit rolls back every event on failure", async (t) => {
  const f = await fixture(t),
    journal = new SqliteInventoryJournal(f.root, identity);
  try {
    const sequence = journal.sequence,
      revision = journal.inventory.revision;
    await assert.rejects(
      journal.append_many([
        { type: "begin", short_code: "00", ...windowFields },
        { type: "unknown", short_code: "01" },
      ]),
      /Invalid mesh inventory event/,
    );
    assert.equal(journal.sequence, sequence);
    assert.equal(journal.inventory.revision, revision);
    assert.equal(journal.pending.size, 0);
    await assert.rejects(
      journal.append({ type: "begin", short_code: "00", ...windowFields }),
      /Invalid mesh inventory event/,
    );
  } finally {
    journal.close();
  }
});

test("queued read observations and reconciles cannot slip behind a paged reservation", async (t) => {
  const f = await fixture(t),
    store = await new MeshInventoryStore({
      root: f.root,
      source_identity: identity, window_index:new Map([["00","c".repeat(64)]]),
      backend: "sqlite",
    }).initialize();
  try {
    let observations = 0;
    store.observe_file = async () => {
      observations++;
    };
    const reservation = store.enqueue(async () => {
      store.paged_sync_owner = "lease";
    });
    const read = store.observe("00"),
      reconcile = store.reconcile();
    await reservation;
    await read;
    await assert.rejects(reconcile, /Mesh sync owns/);
    assert.equal(observations, 0);
  } finally {
    await store.close();
  }
});
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mesh-sqlite-"));
  let journal;
  t.after(async () => {
    journal?.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  return {
    root,
    open: () => (journal = new SqliteInventoryJournal(root, identity)),
    close: () => {
      journal.close();
      journal = null;
    },
  };
}

test("SQLite inventory matches membership, summary, pages and spatial queries across restart", async (t) => {
  const f = await fixture(t),
    j = f.open(),
    memory = new MeshInventory(identity);
  for (let n = 0; n < 256; n++) {
    const row = entry(n.toString(4).padStart(4, "0"));
    if (n % 7 === 0) row.status = "invalid";
    if (n % 5 === 0) row.namespace = "f".repeat(32);
    memory.upsert(row);
    await j.append({
      type: "observe",
      short_code: row.short_code,
      record: row,
    });
  }
  assert.deepEqual(j.inventory.summary().levels, memory.summary().levels);
  for (const focal of [
    { x: 0, y: 0 },
    { x: -1, y: 0.5 },
    { x: -1, y: -0.5 },
  ])
    for (const mirror_y of [true, false]) {
      const options = { limit: 1000, mirror_y, include_unavailable: true };
      assert.deepEqual(
        j.inventory.tiles_in_scope(4, focal, 2, 1, options),
        memory.tiles_in_scope(4, focal, 2, 1, options),
      );
    }
  let after = "",
    count = 0;
  for (;;) {
    const page = j.inventory.page(after, 7);
    if (!page.length) break;
    assert.ok(page.every((r) => r.short_code > after));
    count += page.length;
    after = page.at(-1).short_code;
  }
  assert.equal(count, 256);
  const epoch = j.inventory.epoch;
  await j.checkpoint();
  f.close();
  const restored = f.open();
  assert.equal(await restored.load(), true);
  assert.equal(restored.inventory.epoch, epoch);
  assert.equal(restored.inventory.summary().total, 256);
});

test("SQLite migration retains v3 journal files, revisions and validation receipts, and replays the journal", async (t) => {
  const f = await fixture(t),
    old = new InventoryJournal(f.root, identity);
  await old.append({
    type: "observe",
    short_code: "00",
    record: entry("00"),
    signature: "sig",
  });
  await old.append({
    type: "validated",
    short_code: "00",
    version: 3, ...windowFields,
    namespace,
    sha256: "a".repeat(64),
  });
  await old.checkpoint();
  await old.append({ type: "observe", short_code: "01", record: entry("01") });
  const original = await fs.readFile(old.snapshot_file),
    log = await fs.readFile(old.journal_file);
  const j = f.open();
  assert.equal(await j.load(), true);
  assert.equal(j.sequence, 3);
  assert.equal(j.inventory.epoch, old.inventory.epoch);
  assert.equal(j.inventory.revision, old.inventory.revision);
  assert.equal(j.matches_validation("00", j.validations.get("00")), true);
  assert.deepEqual(await fs.readFile(old.snapshot_file), original);
  assert.deepEqual(await fs.readFile(old.journal_file), log);
  await j.append({ type: "begin", short_code: "00", ...windowFields });
  assert.equal(j.validations.has("00"), false);
  assert.equal(j.pending.has("00"), true);
});

test("failed v3 journal migration rolls back all rows and receipts", async (t) => {
  const f = await fixture(t),
    old = new InventoryJournal(f.root, identity);
  await old.append({ type: "observe", short_code: "00", record: entry("00") });
  await old.checkpoint();
  await fs.writeFile(
    old.journal_file,
    JSON.stringify({ type: "begin", short_code: "00", sequence: 99 }) + "\n",
  );
  const j = f.open();
  assert.equal(await j.load(), false);
  assert.equal(j.inventory.summary().total, 0);
  assert.match(j.migration_error, /sequence gap/);
  assert.equal(j.validations.size, 0);
});

test(
  "indexed pagination exceeds 500,000 records without materializing a catalog",
  { timeout: 120000 },
  async (t) => {
    const f = await fixture(t),
      j = f.open();
    // Actual indexed rows; no synthetic total and no mesh payloads or all-record arrays.
    j.db.exec("BEGIN IMMEDIATE");
    for (let n = 0; n < 500001; n++)
      j.inventory.upsert(entry(n.toString(4).padStart(10, "0")));
    j.db.exec("COMMIT");
    await j.checkpoint();
    assert.equal(j.inventory.summary().total, 500001);
    assert.throws(() => j.inventory.snapshot(), /pages/);
    let after = "",
      count = 0,
      pages = 0;
    for (;;) {
      const page = j.inventory.page(after, 1024);
      if (!page.length) break;
      assert.ok(page.length <= 1024);
      count += page.length;
      pages++;
      after = page.at(-1).short_code;
    }
    assert.equal(count, 500001);
    assert.equal(pages, 489);
    assert.ok(
      process.memoryUsage().heapUsed < 128 * 1024 * 1024,
      "inventory must stay bounded below 128 MiB heap",
    );
  },
);
