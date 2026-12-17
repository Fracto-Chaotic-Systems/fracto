import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes } from "node:crypto";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";

const maxBytes = 512 * 1024 ** 2;
const directory = path.resolve("logs/telemetry/tests", randomUUID());
await fs.mkdir(directory, { recursive: true });
function batch({
  timestamp = Date.now(),
  count = 100,
  error = true,
  traceId = randomBytes(16).toString("hex"),
} = {}) {
  const instanceId = randomUUID(),
    actionId = randomUUID(),
    spanId = randomBytes(8).toString("hex");
  return {
    schemaVersion: 1,
    batchId: randomUUID(),
    events: Array.from({ length: count }, (_, i) => ({
      schemaVersion: 1,
      id: randomUUID(),
      nodeId: "collector-wal/fracto-tiles-server",
      instanceId,
      traceId,
      actionId,
      spanId,
      parentSpanId: null,
      spanSequence: i + 1,
      sequence: i + 1,
      timestamp,
      type: error && i === 20 ? "error" : "activity",
      ...(error && i === 20 ? { errorId: randomUUID(), code: "ENOENT" } : {}),
      stageId: "mesh.store",
      phase: i === count - 1 ? "completed" : "processing",
      root: true,
      terminal: i === count - 1,
      operation: "a".repeat(96),
      resourceType: "b".repeat(96),
      reason: "c".repeat(96),
    })),
  };
}
async function eligible(t, filename) {
  const disk = new TelemetryDisk({ filename, collector: true, maxBytes });
  const stats = await disk.call("stats");
  if (!stats.walEligible) {
    assert.equal(stats.journalMode, "delete");
    await disk.close();
    t.skip("Requires patched SQLite and a supported local Linux filesystem");
    return null;
  }
  assert.equal(stats.journalMode, "wal");
  assert.equal(stats.synchronous, 2);
  assert.equal(stats.walReserve, 256 * 1024 ** 2);
  return disk;
}

test("collector FULL WAL survives process kill with exact records, lookup indexes and durable dedup", async (t) => {
  const filename = path.join(directory, "crash.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const saved = batch();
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
        FRACTO_TEST_FIXTURE_OPTIONS: JSON.stringify({
          filename,
          collector: true,
          maxBytes,
        }),
      },
    },
  );
  try {
    const reply = once(child, "message", {
      signal: AbortSignal.timeout(15000),
    });
    child.send({ operation: "commit", batches: [saved] });
    const [result] = await reply;
    assert.equal(result.committed, true);
    assert.equal(result.stats.journalMode, "wal");
    assert.ok(result.stats.walBytes > 0);
    const stopped = once(child, "exit");
    child.kill("SIGKILL");
    await stopped;
    disk = new TelemetryDisk({ filename, collector: true, maxBytes });
    const first = saved.events[0],
      failure = saved.events[20];
    const trace = await disk.call("trace", {
      traceId: first.traceId,
      limit: 1000,
    });
    assert.deepEqual(
      trace.events.map(({ cursor, ...event }) => event),
      saved.events,
    );
    assert.deepEqual(
      JSON.parse(await disk.call("lookup", { errorId: failure.errorId })),
      failure,
    );
    assert.deepEqual(await disk.call("lookup", { actionId: first.actionId }), [
      first.traceId,
    ]);
    const state = await disk.call("state", { traceId: first.traceId });
    assert.equal(state.errorCount, 1);
    assert.equal(state.spans[0].ended, 1);
    assert.equal(state.gap, 0);
    const detail = await disk.call("trace_details", {
      traceId: first.traceId,
      limit: 1000,
    });
    assert.deepEqual(detail.page, trace);
    assert.deepEqual(detail.state, state);
    assert.equal(
      (await disk.call("ingest_many", { batches: [saved] }))[0].duplicate,
      true,
    );
    assert.equal((await disk.call("stats")).events, saved.events.length);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
    await disk.close();
  }
});

test("collector retention reclaims large traces in bounded transactions and tombstones partial history", async (t) => {
  const filename = path.join(directory, "retention.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const saved = batch({
    timestamp: Date.now() - 2 * 86400000,
    count: 2000,
    error: false,
  });
  const raw = new DatabaseSync(filename);
  try {
    raw.exec("BEGIN IMMEDIATE");
    const insert = raw.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)");
    for (const e of saved.events)
      insert.run(
        e.id,
        e.traceId,
        e.spanId,
        e.instanceId,
        e.sequence,
        e.timestamp,
        e.type,
        JSON.stringify(e),
      );
    raw
      .prepare("INSERT INTO traces VALUES(?,?,0)")
      .run(saved.events[0].traceId, saved.events[0].timestamp);
    raw.exec("COMMIT");
  } finally {
    raw.close();
  }
  disk = new TelemetryDisk({ filename, collector: true, maxBytes });
  try {
    const stats = await disk.call("stats");
    assert.equal(stats.events, 1488);
    assert.equal(stats.retentionRowsDeleted, 512);
    const trace = await disk.call("trace", {
      traceId: saved.events[0].traceId,
    });
    assert.equal(trace.tombstone, "expired");
    assert.ok(trace.events.length);
    let previous = stats.retentionRowsDeleted;
    for (let i = 0; i < 4; i++) {
      const next = await disk.call("stats");
      assert.ok(next.retentionRowsDeleted - previous <= 512);
      previous = next.retentionRowsDeleted;
      assert.ok(next.bytes + next.walBytes + next.shmBytes <= maxBytes);
    }
    assert.equal((await disk.call("stats")).events, 0);
  } finally {
    await disk.close();
  }
});

test("bounded retention fills its record budget across many short traces", async (t) => {
  const filename = path.join(directory, "short-retention.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const raw = new DatabaseSync(filename),
    old = Date.now() - 2 * 86400000;
  try {
    raw.exec("BEGIN IMMEDIATE");
    const insert = raw.prepare("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)"),
      trace = raw.prepare("INSERT INTO traces VALUES(?,?,0)");
    for (let i = 0; i < 1000; i++) {
      const e = batch({ count: 1, error: false, timestamp: old }).events[0];
      insert.run(
        e.id,
        e.traceId,
        e.spanId,
        e.instanceId,
        e.sequence,
        e.timestamp,
        e.type,
        JSON.stringify(e),
      );
      trace.run(e.traceId, e.timestamp);
    }
    raw.exec("COMMIT");
  } finally {
    raw.close();
  }
  disk = new TelemetryDisk({ filename, collector: true, maxBytes });
  try {
    assert.equal((await disk.call("stats")).events, 488);
    assert.equal((await disk.call("stats")).events, 0);
  } finally {
    await disk.close();
  }
});

test("collector WAL backpressure bounds pinned-reader growth and resumes exact ingestion", async (t) => {
  const filename = path.join(directory, "reader.sqlite"),
    disk = await eligible(t, filename);
  if (!disk) return;
  const seed = batch();
  await disk.call("ingest_many", { batches: [seed] });
  const reader = new DatabaseSync(filename);
  let blocked = false;
  try {
    reader.exec("BEGIN");
    reader.prepare("SELECT count(*) FROM events").get();
    for (let i = 0; i < 40; i++) {
      const batches = Array.from({ length: 40 }, () => batch());
      try {
        await disk.call("ingest_many", { batches });
      } catch {
        blocked = true;
        break;
      }
      const stats = await disk.call("stats");
      assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
    }
    assert.ok(
      blocked,
      "pinned WAL readers must cause bounded write backpressure",
    );
    const stats = await disk.call("stats");
    assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
    reader.exec("COMMIT");
    const next = batch();
    await disk.call("ingest_many", { batches: [next] });
    const trace = await disk.call("trace", {
      traceId: seed.events[0].traceId,
      limit: 1000,
    });
    assert.deepEqual(
      trace.events.map(({ cursor, ...e }) => e),
      seed.events,
    );
    assert.equal((await disk.call("stats")).synchronous, 2);
    await assert.rejects(
      disk.call("ingest_many", { batches: Array(41).fill(next) }),
    );
    await assert.rejects(
      disk.call("ingest_many", { batches: [batch({ count: 101 })] }),
    );
  } finally {
    reader.close();
    await disk.close();
  }
});

test("collector WAL quota failure keeps prior durable error context and stays within its reservation", async (t) => {
  const filename = path.join(directory, "quota.sqlite"),
    disk = await eligible(t, filename);
  if (!disk) return;
  const seed = batch();
  await disk.call("ingest_many", { batches: [seed] });
  let full = false;
  try {
    for (let i = 0; i < 150; i++) {
      try {
        await disk.call("ingest_many", {
          batches: Array.from({ length: 40 }, () => batch({ error: false })),
        });
      } catch {
        full = true;
        break;
      }
      const stats = await disk.call("stats");
      assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
    }
    assert.ok(full, "exercise actual collector page quota");
    const stats = await disk.call("stats");
    assert.ok(stats.bytes + stats.walBytes + stats.shmBytes <= maxBytes);
    const failure = seed.events[20];
    assert.deepEqual(
      JSON.parse(await disk.call("lookup", { errorId: failure.errorId })),
      failure,
    );
    const trace = await disk.call("trace", {
      traceId: failure.traceId,
      limit: 1000,
    });
    assert.deepEqual(
      trace.events.map(({ cursor, ...e }) => e),
      seed.events,
    );
    assert.equal(stats.synchronous, 2);
  } finally {
    await disk.close();
  }
});

test("older collector indexes migrate in rollback mode before WAL eligibility", async (t) => {
  const filename = path.join(directory, "migration.sqlite");
  let disk = await eligible(t, filename);
  if (!disk) return;
  await disk.close();
  const raw = new DatabaseSync(filename);
  raw.exec("DROP INDEX tombstone_expiry");
  raw.close();
  disk = new TelemetryDisk({ filename, collector: true, maxBytes });
  assert.equal((await disk.call("stats")).journalMode, "delete");
  await disk.close();
  disk = new TelemetryDisk({ filename, collector: true, maxBytes });
  try {
    assert.equal((await disk.call("stats")).journalMode, "wal");
  } finally {
    await disk.close();
  }
});
