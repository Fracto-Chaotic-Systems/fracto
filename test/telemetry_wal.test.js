import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { gzipSync } from "node:zlib";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";
import { validate_event } from "@fracto/sdk/utils/TelemetryContract.js";

const directory = path.resolve("logs/telemetry/wal-tests", randomUUID());
await fs.mkdir(directory, { recursive: true });
const maxBytes = 32 * 1024 ** 2;
function batch() {
  const traceId = randomUUID().replaceAll("-", ""),
    actionId = randomUUID(),
    instanceId = randomUUID(),
    spanId = traceId.slice(0, 16),
    timestamp = Date.now();
  return {
    schemaVersion: 1,
    batchId: randomUUID(),
    events: Array.from({ length: 55 }, (_, i) => ({
      schemaVersion: 1,
      id: randomUUID(),
      nodeId: "wal-local/fracto-tiles-server",
      instanceId,
      sequence: i + 1,
      timestamp,
      traceId,
      actionId,
      spanId,
      parentSpanId: null,
      spanSequence: i + 1,
      type: i === 20 ? "error" : "activity",
      code: i === 20 ? "ENOENT" : "observed",
      ...(i === 20 ? { errorId: randomUUID() } : {}),
      stageId: "tile.disk",
      phase: i === 54 ? "completed" : "processing",
      root: true,
      terminal: i === 54,
      operation: "a".repeat(96),
      resourceType: "b".repeat(96),
      reason: "c".repeat(96),
    })),
  };
}
async function eligible(t, filename) {
  const disk = new TelemetryDisk({
    filename,
    maxBytes,
    journalMode: "WAL",
  });
  const stats = await disk.call("stats");
  if (!stats.walEligible) {
    assert.equal(stats.journalMode, "delete");
    assert.equal(stats.synchronous, 2);
    await disk.close();
    t.skip(
      "WAL requires a patched SQLite engine and supported local filesystem",
    );
    return null;
  }
  assert.equal(stats.journalMode, "wal");
  assert.equal(stats.synchronous, 2);
  assert.equal(stats.walReserve, 8 * 1024 ** 2);
  return disk;
}

test("acknowledgement exclusion is read-only, bounded and safely replayable after reopen", async () => {
  const filename = path.join(directory, "ack-exclusion.sqlite");
  let disk = new TelemetryDisk({ filename, maxBytes });
  const batches = Array.from({ length: 4 }, () => batch());
  try {
    await disk.call("append_many", { batches });
    const acknowledged = batches.slice(0, 2).map((b) => b.batchId);
    const stats = await disk.call("stats");
    const pending = await disk.call("pending_many", { acknowledged });
    assert.deepEqual(JSON.parse(pending.batchesJson), batches.slice(2));
    assert.equal((await disk.call("stats")).transactions, stats.transactions);
    await assert.rejects(
      disk.call("pending_many", {
        acknowledged: Array(33).fill(batches[0].batchId),
      }),
    );
    await disk.close();
    disk = new TelemetryDisk({ filename, maxBytes });
    // Nothing was deleted or re-timestamped; collector deduplication owns replay.
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      batches,
    );
    const next = batch();
    await disk.call("append_many", { batches: [next], acknowledged });
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      [...batches.slice(2), next],
    );
    assert.equal((await disk.call("stats")).synchronous, 2);
  } finally {
    await disk.close();
  }
});

test("experimental compressed spool rows remain exactly replayable with the plain writer", async () => {
  const filename = path.join(directory, "experimental-read.sqlite"),
    first = batch(),
    second = batch();
  let disk = new TelemetryDisk({ filename, maxBytes });
  await disk.call("append_many", { batches: [first] });
  await disk.close();
  const raw = new DatabaseSync(filename);
  try {
    raw
      .prepare("UPDATE batches SET body=? WHERE id=?")
      .run(gzipSync(JSON.stringify(first)), first.batchId);
  } finally {
    raw.close();
  }
  disk = new TelemetryDisk({ filename, maxBytes });
  try {
    assert.equal(await disk.call("pending"), JSON.stringify(first));
    await disk.call("append_many", { batches: [second] });
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      [first, second],
    );
    assert.equal((await disk.call("stats")).synchronous, 2);
  } finally {
    await disk.close();
  }
});

test("startup reclaims only empty acknowledged freelists and keeps pending records intact", async () => {
  for (const keepPending of [false, true]) {
    const filename = path.join(directory, `reclaim-${keepPending}.sqlite`),
      kept = batch();
    const seed = new DatabaseSync(filename);
    seed.exec(
      "PRAGMA auto_vacuum=INCREMENTAL; PRAGMA synchronous=FULL; CREATE TABLE batches(id TEXT PRIMARY KEY,created INTEGER,body TEXT); CREATE INDEX pending_batches ON batches(created);CREATE TABLE metadata(key TEXT PRIMARY KEY,value INTEGER);INSERT INTO metadata VALUES('marker',17);BEGIN IMMEDIATE",
    );
    const insert = seed.prepare(
      "INSERT INTO batches VALUES(?,?,zeroblob(60000))",
    );
    for (let i = 0; i < 850; i++) insert.run(randomUUID(), Date.now());
    seed.exec("COMMIT; DELETE FROM batches");
    if (keepPending)
      seed
        .prepare("INSERT INTO batches VALUES(?,?,?)")
        .run(kept.batchId, Date.now(), JSON.stringify(kept));
    seed.close();
    const disk = new TelemetryDisk({ filename, maxBytes: 64 * 1024 ** 2 });
    try {
      const stats = await disk.call("stats");
      assert.equal(stats.synchronous, 2);
      if (keepPending) {
        assert.equal(stats.compactedBytes, 0);
        assert.deepEqual(
          JSON.parse((await disk.call("pending_many")).batchesJson),
          [kept],
        );
      } else {
        assert.ok(stats.compactedBytes > 40 * 1024 ** 2);
        assert.ok(stats.bytes < 1024 ** 2);
        assert.equal(await disk.call("pending"), null);
      }
    } finally {
      await disk.close();
    }
    const check = new DatabaseSync(filename);
    try {
      assert.equal(
        check.prepare("SELECT value FROM metadata WHERE key='marker'").get()
          .value,
        17,
      );
    } finally {
      check.close();
    }
  }
});

test("small stores keep FULL rollback journals without consuming WAL reserve", async () => {
  const disk = new TelemetryDisk({
    filename: path.join(directory, "small.sqlite"),
    maxBytes: 256 * 1024,
    journalMode: "WAL",
  });
  try {
    const stats = await disk.call("stats");
    assert.equal(stats.journalMode, "delete");
    assert.equal(stats.walReserve, 0);
    assert.equal(stats.synchronous, 2);
  } finally {
    await disk.close();
  }
});

test("uncheckpointed FULL WAL batches survive process kill with exact timestamp and error context", async (t) => {
  const filename = path.join(directory, "crash.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const batches = [batch(), batch()];
  for (const b of batches)
    for (const e of b.events) validate_event(e, e.nodeId);
  const child = fork(
    fileURLToPath(
      import.meta.resolve("@fracto/sdk/testing/TelemetryWalFixture.js"),
    ),
    ["--serve-fixture"],
    {
      windowsHide: true,
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: {
        ...process.env,
        FRACTO_TEST_FIXTURE_OPTIONS: JSON.stringify({ filename }),
      },
    },
  );
  try {
    const ready = once(child, "message", {
      signal: AbortSignal.timeout(15000),
    });
    child.send({ operation: "commit", batches });
    const [reply] = await ready;
    assert.equal(reply.committed, true);
    assert.equal(reply.stats.journalMode, "wal");
    assert.ok(reply.stats.walBytes > 0);
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
    disk = new TelemetryDisk({ filename, maxBytes });
    const pending = await disk.call("pending_many");
    assert.deepEqual(JSON.parse(pending.batchesJson), batches);
    const extra = batch();
    await disk.call("append_many", {
      batches: [extra],
      acknowledged: pending.batchIds,
    });
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      [extra],
    );
    const collector = new TelemetryDisk({
      filename: path.join(directory, "replayed.sqlite"),
      collector: true,
    });
    try {
      await collector.call("ingest_many", { batches });
      const trace = await collector.call("trace", {
        traceId: batches[0].events[0].traceId,
      });
      assert.equal(trace.events.length, 55);
      const error = trace.events.find((e) => e.type === "error");
      assert.equal(error.timestamp, batches[0].events[20].timestamp);
      assert.equal(error.actionId, batches[0].events[20].actionId);
      assert.equal(error.errorId, batches[0].events[20].errorId);
    } finally {
      await collector.close();
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
    await disk.close();
  }
});

test("blocked checkpoints back off before WAL growth consumes the storage cap and recover after the reader releases", async (t) => {
  const filename = path.join(directory, "reader.sqlite"),
    disk = await eligible(t, filename);
  if (!disk) return;
  let reader;
  try {
    let prior = [batch(), batch(), batch(), batch()];
    await disk.call("append_many", { batches: prior });
    reader = new DatabaseSync(filename);
    reader.exec("BEGIN");
    reader.prepare("SELECT count(*) FROM batches").get();
    let blocked = false;
    for (let i = 0; i < 80; i++) {
      const next = [batch(), batch(), batch(), batch()];
      try {
        await disk.call("append_many", {
          batches: next,
          acknowledged: prior.map((b) => b.batchId),
        });
        prior = next;
      } catch {
        blocked = true;
        break;
      }
      const stats = await disk.call("stats");
      assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
      assert.ok(stats.walBytes < stats.walReserve);
    }
    assert.ok(blocked, "a pinned reader must not permit unbounded WAL growth");
    const stored = JSON.parse((await disk.call("pending_many")).batchesJson);
    assert.deepEqual(stored, prior);
    reader.exec("ROLLBACK");
    reader.close();
    reader = null;
    const next = batch();
    await disk.call("append_many", {
      batches: [next],
      acknowledged: prior.map((b) => b.batchId),
    });
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      [next],
    );
    await assert.rejects(
      disk.call("append_many", { batches: Array.from({ length: 5 }, batch) }),
    );
    await assert.rejects(
      disk.call("append_many", {
        batches: [{ batchId: randomUUID(), body: "x".repeat(65537) }],
      }),
    );
  } finally {
    if (reader) {
      reader.exec("ROLLBACK");
      reader.close();
    }
    await disk.close();
  }
});

test("WAL disk exhaustion preserves committed batches and the combined storage cap", async (t) => {
  const filename = path.join(directory, "full.sqlite"),
    disk = await eligible(t, filename);
  if (!disk) return;
  let first;
  try {
    let full = false;
    for (let i = 0; i < 250; i++) {
      const group = [batch(), batch(), batch(), batch()];
      try {
        await disk.call("append_many", { batches: group });
        first ??= group;
      } catch {
        full = true;
        break;
      }
      const stats = await disk.call("stats");
      assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
    }
    assert.ok(full);
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      first,
    );
    const stats = await disk.call("stats");
    assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
  } finally {
    await disk.close();
  }
  const reopened = new TelemetryDisk({ filename, maxBytes });
  try {
    assert.deepEqual(
      JSON.parse((await reopened.call("pending_many")).batchesJson),
      first,
    );
  } finally {
    await reopened.close();
  }
});

test("expired spool rows are removed in bounded chunks and never replayed as current data", async (t) => {
  const filename = path.join(directory, "aged.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const old = new DatabaseSync(filename),
    insert = old.prepare("INSERT INTO batches VALUES(?,?,?)");
  for (let i = 0; i < 24; i++) {
    const b = batch();
    insert.run(b.batchId, Date.now() - 2 * 86400000, JSON.stringify(b));
  }
  old.close();
  disk = new TelemetryDisk({ filename, maxBytes });
  try {
    const fresh = batch();
    await disk.call("append_many", { batches: [fresh] });
    assert.deepEqual(
      JSON.parse((await disk.call("pending_many")).batchesJson),
      [fresh],
    );
    for (let i = 0; i < 4; i++) await disk.call("stats");
    const stats = await disk.call("stats");
    assert.equal(stats.expiredBatches, 24);
    assert.equal(stats.batches, 1);
    assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
  } finally {
    await disk.close();
  }
});
