import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import express from "express";
import { once } from "node:events";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import {
  begin_activity,
  trace_activity,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { TelemetryMemoryQueue } from "@fracto/sdk/utils/TelemetryMemoryQueue.js";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";
import { telemetry_recording } from "@fracto/sdk/utils/TelemetryRecording.js";
import {
  uuid,
  trace_id,
  span_id,
} from "@fracto/sdk/utils/TelemetryContract.js";

test("durable producers never discard batches on a memory-only acknowledgement", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fracto-ack-mode-"));
  const env = {
    FRACTO_TELEMETRY_ENABLED: "true",
    FRACTO_TELEMETRY_RECORDING: "durable",
    FRACTO_TELEMETRY_DEPLOYMENT_ID: "ack-test",
    FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
    FRACTO_TELEMETRY_DIRECTORY: dir,
  };
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    fetch: async (_url, options) => ({
      ok: true,
      json: async () => ({
        durable: false,
        batchIds: JSON.parse(options.body).batches.map((b) => b.batchId),
      }),
    }),
  });
  let disk;
  try {
    const span = begin_activity("tile.source");
    span.end();
    await runtime.flush();
    assert.equal(runtime.state.sendFailures, 1);
    assert.ok(await runtime.disk.call("pending"));
    await runtime.close();
    disk = new TelemetryDisk({
      filename: path.join(dir, "fracto-root-spool.sqlite"),
    });
    assert.ok(await disk.call("pending"));
  } finally {
    if (disk) await disk.close();
    else await runtime.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("memory queue eviction is reported immediately without waiting for health polling", async () => {
  const disk = new TelemetryMemoryQueue({ maxBatches: 1 });
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    disk,
    env: {
      FRACTO_TELEMETRY_ENABLED: "true",
      FRACTO_TELEMETRY_DEPLOYMENT_ID: "overflow-test",
      FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
    },
    fetch: async () => {
      throw Error("offline");
    },
  });
  try {
    for (let i = 0; i < 120; i++)
      runtime.emit({ type: "gap", reason: "test_capture", dropped: 0 });
    await runtime.flush();
    assert.equal(runtime.state.droppedTotal, 99);
    assert.equal((await disk.call("stats")).expiredEvents, 99);
    assert.equal(runtime.state.storageFailures, 0);
  } finally {
    await runtime.close();
  }
});

test("memory is default; durable recording is explicit and configuration is bounded", () => {
  assert.equal(telemetry_recording({}).mode, "memory");
  assert.equal(
    telemetry_recording({ FRACTO_TELEMETRY_RECORDING: "durable" }).durable,
    true,
  );
  assert.throws(() =>
    telemetry_recording({ FRACTO_TELEMETRY_RECORDING: "typo" }),
  );
  assert.throws(() =>
    telemetry_recording({ FRACTO_TELEMETRY_MEMORY_RETENTION_SECONDS: "3601" }),
  );
});

test("memory retry batches preserve exact bodies, bound bytes/count and account for eviction", async () => {
  const queue = new TelemetryMemoryQueue({ maxBytes: 200, maxBatches: 2 });
  const batch = (body) => ({ batchId: uuid(), body, eventCount: 3 });
  const a = batch("a".repeat(80)),
    b = batch("b".repeat(80)),
    c = batch("c".repeat(80));
  await queue.call("append_many", { batches: [a, b] });
  await queue.call("append_many", { batches: [c] });
  const stats = await queue.call("stats");
  assert.equal(stats.expiredBatches, 1);
  assert.equal(stats.expiredEvents, 3);
  assert.equal(stats.bytes, 160);
  assert.deepEqual((await queue.call("pending_many")).batchIds, [
    b.batchId,
    c.batchId,
  ]);
  await queue.call("append_many", { batches: [], acknowledged: [b.batchId] });
  assert.equal(
    (await queue.call("pending_many")).batchesJson,
    "[" + c.body + "]",
  );
  await queue.close();
  assert.equal((await new TelemetryMemoryQueue().call("stats")).batches, 0);
});

test("memory-only lifecycle retries keep timestamps and complete causal error history without files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fracto-memory-"));
  const unused = path.join(dir, "must-not-be-created");
  const env = {
    FRACTO_TELEMETRY_ENABLED: "true",
    FRACTO_TELEMETRY_DEPLOYMENT_ID: "memory-test",
    FRACTO_TELEMETRY_TOKEN: "m".repeat(64),
    FRACTO_TELEMETRY_DIRECTORY: unused,
  };
  let collector = create_telemetry_collector({
    observing: () => true,
    env,
    authorize: async () => true,
  });
  collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
  const app = express();
  app.use((req, res, next) => collector.router(req, res, next));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  let fail = true;
  const sent = [];
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: { ...env, FRACTO_TELEMETRY_COLLECTOR_URL: base },
    fetch: async (url, options) => {
      sent.push(JSON.parse(options.body));
      if (fail) throw Error("collector_down");
      return fetch(url, options);
    },
  });
  try {
    assert.equal(runtime.recording, "memory");
    assert.ok(runtime.disk instanceof TelemetryMemoryQueue);
    const root = begin_activity("http.server", { phase: "request_received" });
    await assert.rejects(
      root.run(() =>
        trace_activity("tile.source", async () => {
          await new Promise((r) => setTimeout(r, 15));
          throw Object.assign(Error("private error"), { code: "ENOENT" });
        }),
      ),
    );
    root.end("response_completed");
    await runtime.flush();
    const original = sent
      .flatMap((g) => g.batches.flatMap((b) => b.events))
      .filter((e) => e.traceId);
    assert.ok(original.length >= 5);
    const timestamp = Date.now() - 2000;
    runtime.relay({ type: "health", readiness: "unknown", timestamp });
    fail = false;
    await new Promise((r) => setTimeout(r, 350));
    for (let i = 0; i < 4; i++) await runtime.flush();
    const detail = await (
      await fetch(`${base}/api/telemetry/v1/traces/${root.context.traceId}`)
    ).json();
    assert.equal(detail.status, "complete");
    assert.equal(detail.recording.mode, "memory");
    assert.ok(detail.errorCount > 0);
    for (const event of original)
      assert.deepEqual(
        detail.events.find((e) => e.id === event.id)?.timestamp,
        event.timestamp,
      );
    assert.ok(detail.events.every((e) => e.actionId === root.context.actionId));
    assert.equal(
      (
        await collector.disk.call("lookup", { actionId: root.context.actionId })
      )[0],
      root.context.traceId,
    );
    const failure = detail.events.find((e) => e.errorId);
    assert.equal(
      JSON.parse(
        await collector.disk.call("lookup", { errorId: failure.errorId }),
      ).traceId,
      root.context.traceId,
    );
    assert.ok(
      sent
        .flatMap((g) => g.batches.flatMap((b) => b.events))
        .some((e) => e.timestamp === timestamp),
    );
    assert.equal((await runtime.disk.call("stats")).batches, 0);
    assert.equal((await collector.disk.call("stats")).journalMode, "memory");
    const oldEpoch = collector.snapshot().epoch;
    await collector.close();
    collector = create_telemetry_collector({
      observing: () => true,
      env,
      authorize: async () => true,
    });
    assert.notEqual(collector.snapshot().epoch, oldEpoch);
    const lost = await (
      await fetch(`${base}/api/telemetry/v1/traces/${root.context.traceId}`)
    ).json();
    assert.equal(lost.status, "unknown");
    assert.equal(
      lost.captureLimit,
      "memory_history_lost_on_restart_or_eviction",
    );
    await assert.rejects(fs.stat(unused), { code: "ENOENT" });
  } finally {
    await runtime.close();
    await collector.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("memory collector expiry tombstones partial history and old disk recordings remain untouched", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fracto-memory-expiry-"));
  const filename = path.join(dir, "collector.sqlite");
  await fs.writeFile(filename, "retained durable recording");
  const disk = new TelemetryDisk({
    filename,
    collector: true,
    memory: true,
    maxBytes: 4 * 1024 ** 2,
    retentionSeconds: 60,
  });
  const traceId = trace_id();
  try {
    await disk.call("ingest", {
      batch: {
        batchId: uuid(),
        events: [
          {
            id: uuid(),
            traceId,
            spanId: span_id(),
            instanceId: uuid(),
            sequence: 1,
            timestamp: Date.now() - 70000,
            type: "activity",
            root: true,
            spanSequence: 1,
            terminal: true,
          },
        ],
      },
    });
    // Read filtering uses original capture time even before bounded maintenance.
    assert.equal((await disk.call("trace", { traceId })).events.length, 0);
    await new Promise((r) => setTimeout(r, 10020));
    await disk.call("stats");
    const page = await disk.call("trace", { traceId });
    assert.equal(page.events.length, 0);
    assert.equal(page.tombstone, "expired");
    assert.equal(
      await fs.readFile(filename, "utf8"),
      "retained durable recording",
    );
    assert.deepEqual(await fs.readdir(dir), ["collector.sqlite"]);
  } finally {
    await disk.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("memory batch parts preserve exact UTF-8 sizing and immutable retry strings", async () => {
  const queue = new TelemetryMemoryQueue();
  const body = JSON.stringify({
      timestamp: Date.now(),
      value: "\u2603\ud83d\ude80",
    }),
    batchId = uuid();
  try {
    await queue.call("append_many", {
      batches: [{ batchId, body, eventCount: 1 }],
    });
    const pending = await queue.call("pending_many");
    assert.deepEqual(pending.batchBodies, [body]);
    assert.ok(Object.isFrozen(pending.batchBodies));
    assert.throws(() => {
      pending.batchBodies[0] = "changed";
    }, TypeError);
    assert.equal(pending.batchesJson, "[" + body + "]");
    assert.equal((await queue.call("stats")).bytes, Buffer.byteLength(body));
    assert.equal(await queue.call("pending"), body);
  } finally {
    await queue.close();
  }
});
