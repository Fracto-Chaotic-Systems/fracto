import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import express from "express";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";
import {
  begin_activity,
  trace_activity,
  set_telemetry_runtime,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import {
  validate_event,
  service_ids,
  uuid,
} from "@fracto/sdk/utils/TelemetryContract.js";
import { create_telemetry_fetch } from "@fracto/sdk/utils/TelemetryFetch.js";
import { DatabaseSync } from "node:sqlite";
const directory = path.resolve("logs/telemetry/tests", uuid());
const env = {
  FRACTO_TELEMETRY_ENABLED: "true",
  FRACTO_TELEMETRY_RECORDING: "durable",
  FRACTO_TELEMETRY_DEPLOYMENT_ID: "test-local",
  FRACTO_TELEMETRY_TOKEN: "a".repeat(64),
  FRACTO_TELEMETRY_CONTEXT_TOKEN: "c".repeat(64),
  FRACTO_TELEMETRY_DIRECTORY: directory,
};
async function listen(app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}
async function close(server) {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
function captured() {
  const events = [];
  const runtime = {
    enabled: true,
    errors: new WeakMap(),
    open() {},
    finish() {},
    emit(event) {
      events.push(event);
    },
  };
  set_telemetry_runtime(runtime);
  return events;
}

test("trace detail reads use one snapshot and never mark partially retained rows complete", async () => {
  const traceId = "a".repeat(32),
    calls = [];
  const collector = create_telemetry_collector({
    observing: () => true,
    authorize: async () => true,
    disk: {
      async call(operation) {
        calls.push(operation);
        assert.equal(operation, "trace_details");
        return {
          page: {
            events: [{ id: uuid(), traceId, timestamp: 1234 }],
            next: null,
            tombstone: "capacity_evicted",
          },
          state: {
            spans: [
              {
                span: "b".repeat(16),
                parent: null,
                root: 1,
                ended: 1,
                first: 1,
                last: 2,
                n: 2,
              },
            ],
            links: [],
            missingReceivers: [],
            gap: 0,
            interrupted: 0,
            errorCount: 1,
          },
        };
      },
      async close() {},
    },
  });
  const app = express();
  app.use(collector.router);
  const server = await listen(app);
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/telemetry/v1/traces/${traceId}`,
    );
    assert.equal(response.status, 200);
    const detail = await response.json();
    assert.equal(detail.status, "incomplete");
    assert.equal(detail.errorCount, 1);
    assert.equal(detail.events[0].timestamp, 1234);
    assert.deepEqual(calls, ["trace_details"]);
  } finally {
    await close(server);
    await collector.close();
  }
});

test("stream iteration preserves native chunks, demand, locks and resumable byte totals", async () => {
  const events = captured(),
    chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])];
  let pulls = 0;
  const native = new Response(
    new ReadableStream(
      {
        pull(c) {
          pulls++;
          if (chunks.length) c.enqueue(chunks.shift());
          else c.close();
        },
      },
      { highWaterMark: 0 },
    ),
  );
  try {
    const response = await create_telemetry_fetch(async () => native)(
      "http://transport.test/payload",
    );
    assert.equal(pulls, 0);
    assert.equal(response.bodyUsed, false);
    const iterator = response.body.values({ preventCancel: true });
    assert.equal(response.body.locked, true);
    assert.throws(() => response.body.getReader(), TypeError);
    const first = chunks[0];
    assert.equal((await iterator.next()).value, first);
    assert.equal(pulls, 1);
    assert.equal(response.bodyUsed, true);
    await iterator.return();
    assert.equal(response.body.locked, false);
    assert.equal(events.filter((e) => e.terminal).length, 0);
    const before = Date.now();
    let bytes = first.byteLength;
    for await (const chunk of response.body) bytes += chunk.byteLength;
    const completed = events.filter((e) => e.phase === "response_completed");
    assert.equal(bytes, 5);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].responseBytes, 5);
    assert.equal(completed[0].byteMeasurement, "observed");
    assert.ok(
      completed[0].timestamp >= before && completed[0].timestamp <= Date.now(),
    );
  } finally {
    set_telemetry_runtime(null);
  }
});

test("stream iterator cancellation and source failure retain correlated terminal context", async () => {
  for (const failing of [false, true]) {
    const events = captured(),
      failure = Object.assign(Error("private"), { code: "ECONNRESET" });
    let pulls = 0,
      canceled = false;
    const native = new Response(
      new ReadableStream(
        {
          pull(c) {
            if (pulls++ === 0) c.enqueue(new Uint8Array([1, 2, 3]));
            else c.error(failure);
          },
          cancel() {
            canceled = true;
          },
        },
        { highWaterMark: 0 },
      ),
    );
    try {
      const response = await create_telemetry_fetch(async () => native)(
        "http://transport.test/payload",
      );
      const consume = async () => {
        for await (const chunk of response.body) {
          assert.equal(chunk.byteLength, 3);
          if (!failing) break;
        }
      };
      if (failing)
        await assert.rejects(consume(), (error) => error === failure);
      else await consume();
      const terminal = events.filter((e) => e.terminal);
      assert.equal(terminal.length, 1);
      assert.equal(terminal[0].phase, failing ? "failed" : "canceled");
      assert.equal(terminal[0].responseBytes, 3);
      assert.equal(canceled, !failing);
      const issued = events.find((e) => e.phase === "request_issued");
      assert.equal(terminal[0].traceId, issued.traceId);
      assert.equal(terminal[0].spanId, issued.spanId);
      if (failing)
        assert.ok(
          events.some((e) => e.type === "error" && e.code === "ECONNRESET"),
        );
    } finally {
      set_telemetry_runtime(null);
    }
  }
});
test("async context isolates parallel roots and preserves nested failure causes", async () => {
  const events = captured();
  try {
    await Promise.all(
      [1, 2].map((i) =>
        trace_activity("origin", async () => {
          await new Promise((r) => setTimeout(r, i));
          await assert.rejects(
            trace_activity("tile.source", async () => {
              throw Object.assign(Error("private token"), { code: "ENOENT" });
            }),
          );
        }),
      ),
    );
    const roots = events.filter(
      (e) => e.stageId === "origin" && e.phase === "started",
    );
    assert.equal(new Set(roots.map((e) => e.traceId)).size, 2);
    for (const root of roots) {
      const child = events.find(
        (e) =>
          e.traceId === root.traceId &&
          e.stageId === "tile.source" &&
          e.phase === "started",
      );
      assert.equal(child.parentSpanId, root.spanId);
      assert.equal(child.actionId, root.actionId);
    }
    assert.equal(events.filter((e) => e.type === "error").length, 2);
    assert.ok(!JSON.stringify(events).includes("private token"));
  } finally {
    set_telemetry_runtime(null);
  }
});
test("native streamed fetch emits headers before completion and preserves bytes", async () => {
  const events = captured();
  const server = await listen(
    express().get("/", (_req, res) => {
      res.write("first");
      setTimeout(() => res.end("second"), 40);
    }),
  );
  try {
    const fetch = create_telemetry_fetch(globalThis.fetch);
    const response = await fetch(`http://127.0.0.1:${server.address().port}`);
    assert.ok(events.some((e) => e.phase === "response_headers_received"));
    assert.ok(!events.some((e) => e.terminal));
    assert.equal(await response.text(), "firstsecond");
    assert.equal(events.filter((e) => e.terminal).length, 1);
  } finally {
    await close(server);
    set_telemetry_runtime(null);
  }
});
test(
  "durable collector validates credentials, reconstructs all seven services, and survives restart",
  { timeout: 120000 },
  async () => {
    await fs.mkdir(directory, { recursive: true });
    let collector = create_telemetry_collector({
      observing: () => true,
      env,
      authorize: async (req) => req.headers["x-test-reader"] === "yes",
    });
    const app = express();
    app.use((req, res, next) => collector.router(req, res, next));
    const server = await listen(app),
      base = `http://127.0.0.1:${server.address().port}`;
    const children = [];
    try {
      for (const serviceId of service_ids) {
        const token = uuid().replaceAll("-", "").repeat(2);
        collector.register(serviceId, token);
        const child = fork(
          new URL(
            import.meta.resolve("@fracto/sdk/testing/TelemetryFixture.js"),
          ),
          [],
          {
            env: {
              ...process.env,
              ...env,
              FRACTO_TELEMETRY_SERVICE_ID: serviceId,
              FRACTO_TELEMETRY_TOKEN: token,
              FRACTO_TELEMETRY_COLLECTOR_URL: base,
            },
            stdio: ["ignore", "pipe", "pipe", "ipc"],
          },
        );
        children.push(child);
        let output = "";
        const port = await new Promise((resolve, reject) => {
          const timer = setTimeout(
            () => reject(Error("fixture_start_timeout")),
            10000,
          );
          child.stdout.on("data", (value) => {
            output += value;
            const match = output.match(/\{"port":(\d+)\}/);
            if (match) {
              clearTimeout(timer);
              resolve(Number(match[1]));
            }
          });
          child.once("exit", (code) => {
            clearTimeout(timer);
            reject(Error(`fixture_exit_${code}`));
          });
        });
        child.fixturePort = port;
        const response = await fetch(
          `http://127.0.0.1:${port}/work?fail=1&delay=30`,
        );
        assert.equal(response.status, 500);
        const { traceId } = await response.json();
        child.send("flush");
        const [diagnostics] = await once(child, "message");
        const query = `${base}/api/telemetry/v1/traces/${traceId}`;
        assert.equal((await fetch(query)).status, 403);
        const trace = await (
          await fetch(query, { headers: { "x-test-reader": "yes" } })
        ).json();
        assert.ok(
          trace.events.some((e) => e.nodeId === `test-local/${serviceId}`),
          JSON.stringify({
            serviceId,
            diagnostics,
            snapshot: collector.snapshot().counters,
          }),
        );
        for (const phase of [
          "request_received",
          "processing_started",
          "processing_completed",
          "response_started",
          "response_completed",
        ])
          assert.ok(
            trace.events.some((e) => e.phase === phase),
            `${serviceId}:${phase}`,
          );
        assert.ok(
          trace.events.some(
            (e) => e.type === "error" && e.stageId === "tile.source",
          ),
        );
        assert.ok(!JSON.stringify(trace).includes("secret payload"));
        child.traceId = traceId;
      }
      assert.equal(
        (
          await fetch(`${base}/internal/telemetry/v1/batches`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          })
        ).status,
        403,
      );
      const correlated = await (
        await fetch(
          `http://127.0.0.1:${children[0].fixturePort}/call?port=${children[1].fixturePort}`,
        )
      ).json();
      assert.equal(correlated.traceId, correlated.nestedTraceId);
      for (const child of children.slice(0, 2)) {
        child.send("flush");
        await once(child, "message");
      }
      const joined = await (
        await fetch(`${base}/api/telemetry/v1/traces/${correlated.traceId}`, {
          headers: { "x-test-reader": "yes" },
        })
      ).json();
      assert.ok(
        joined.events.some(
          (e) =>
            e.nodeId.endsWith("/fracto-root") && e.phase === "request_issued",
        ),
      );
      assert.ok(
        joined.events.some(
          (e) =>
            e.nodeId.endsWith("/fracto-data-server") &&
            e.phase === "request_received",
        ),
      );
      assert.equal(joined.status, "complete");
      const orphanTrace = "e".repeat(32),
        orphanInstance = uuid(),
        orphanAction = uuid();
      const orphanEvents = ["1".repeat(16), "2".repeat(16)].flatMap(
        (spanId, i) =>
          ["started", "completed"].map((phase, j) => ({
            schemaVersion: 1,
            id: uuid(),
            nodeId: "test-local/fracto-root",
            instanceId: orphanInstance,
            sequence: 1 + i * 2 + j,
            timestamp: Date.now(),
            type: "activity",
            traceId: orphanTrace,
            actionId: orphanAction,
            spanId,
            parentSpanId: i ? "3".repeat(16) : null,
            spanSequence: j + 1,
            elapsedMs: j,
            root: i === 0,
            phase,
            terminal: j === 1,
          })),
      );
      await collector.disk.call("ingest", {
        batch: { schemaVersion: 1, batchId: uuid(), events: orphanEvents },
      });
      const incomplete = await (
        await fetch(`${base}/api/telemetry/v1/traces/${orphanTrace}`, {
          headers: { "x-test-reader": "yes" },
        })
      ).json();
      assert.equal(incomplete.status, "incomplete");
      assert.equal(incomplete.missingParents.length, 1);
      const firstTrace = children[0].traceId;
      await collector.close();
      collector = create_telemetry_collector({
        observing: () => true,
        env,
        authorize: async () => true,
      });
      const recovered = await (
        await fetch(`${base}/api/telemetry/v1/traces/${firstTrace}`)
      ).json();
      assert.ok(recovered.events.some((e) => e.code === "ENOENT"));
      assert.equal(recovered.status, "complete");
    } finally {
      for (const child of children) {
        if (child.connected) child.send("close");
      }
      await Promise.all(
        children.map((child) =>
          child.exitCode !== null ? Promise.resolve() : once(child, "exit"),
        ),
      );
      await close(server);
      await collector.close();
    }
  },
);
test("spool retains an outage trace, replays idempotently and rejects unsafe fields", async () => {
  let available = false;
  const batches = [];
  const send = async (_url, options) => {
    if (!available) throw Error("offline");
    const group = JSON.parse(options.body);
    batches.push(...group.batches);
    return {
      ok: true,
      json: async () => ({
        batchIds: group.batches.map((batch) => batch.batchId),
        durable: true,
      }),
    };
  };
  let runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: { ...env, FRACTO_TELEMETRY_DIRECTORY: path.join(directory, "outage") },
    fetch: send,
  });
  let traceId;
  try {
    const span = begin_activity("origin");
    traceId = span.context.traceId;
    span.run(() => trace_activity("tile.cache", () => 1));
    span.end();
    await runtime.flush();
    assert.ok((await runtime.disk.call("stats")).batches > 0);
  } finally {
    await runtime.close();
  }
  available = true;
  runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: { ...env, FRACTO_TELEMETRY_DIRECTORY: path.join(directory, "outage") },
    fetch: send,
  });
  try {
    for (let i = 0; i < 5; i++) await runtime.flush();
    assert.ok(batches.some((b) => b.events.some((e) => e.traceId === traceId)));
    const event = batches.flatMap((b) => b.events).find((e) => e.traceId);
    validate_event(event, event.nodeId);
    assert.throws(() =>
      validate_event({ ...event, token: "private" }, event.nodeId),
    );
  } finally {
    await runtime.close();
  }
  const disk = new TelemetryDisk({
    filename: path.join(directory, "dedup.sqlite"),
    collector: true,
  });
  try {
    const batch = batches.find((b) => b.events.some((e) => e.traceId));
    assert.equal((await disk.call("ingest", { batch })).duplicate, false);
    assert.equal((await disk.call("ingest", { batch })).duplicate, true);
    assert.equal((await disk.call("stats")).events, batch.events.length);
  } finally {
    await disk.close();
  }
});
test("burst groups preserve capture timestamps and complete spans across lost acknowledgments", async () => {
  const groupEnv = {
    ...env,
    FRACTO_TELEMETRY_DIRECTORY: path.join(directory, "burst-groups"),
  };
  const collector = create_telemetry_collector({
    observing: () => true,
    env: groupEnv,
  });
  collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
  const app = express();
  app.use(collector.router);
  const server = await listen(app);
  const expected = [];
  let loseAck = true,
    requests = 0,
    maxBatches = 0;
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: {
      ...groupEnv,
      FRACTO_TELEMETRY_COLLECTOR_URL: `http://127.0.0.1:${server.address().port}`,
    },
    fetch: async (url, options) => {
      requests++;
      maxBatches = Math.max(
        maxBatches,
        JSON.parse(options.body).batches.length,
      );
      const response = await fetch(url, options);
      if (loseAck && response.ok) {
        loseAck = false;
        await response.text();
        throw Error("lost ack");
      }
      return response;
    },
  });
  const factory = runtime.activity_emitter.bind(runtime);
  runtime.activity_emitter = (context, fields) => {
    const emit = factory(context, fields);
    return (phase, extra, type, spanSequence, elapsedMs) => {
      const before = Date.now();
      emit(phase, extra, type, spanSequence, elapsedMs);
      expected.push({
        spanId: context.spanId,
        spanSequence,
        before,
        after: Date.now(),
      });
    };
  };
  try {
    const origin = begin_activity("origin");
    origin.run(() => {
      for (let i = 0; i < 220; i++) {
        const child = begin_activity("tile.disk");
        if (i === 17)
          child.error(Object.assign(Error("excluded"), { code: "ENOENT" }));
        child.end(i === 17 ? "failed" : "completed");
      }
    });
    origin.end();
    const captureEnded = Date.now();
    await new Promise((r) => setTimeout(r, 80));
    await runtime.flush();
    await new Promise((r) => setTimeout(r, 350));
    // The collector can have every event while the sender still has to
    // replay the lost acknowledgement and reclaim the durable spool.
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      await runtime.flush();
      if (
        collector.snapshot().counters.accepted === expected.length &&
        !(await runtime.disk.call("pending"))
      )
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const recovered = await collector.disk.call("trace", {
      traceId: origin.context.traceId,
      limit: 1000,
    });
    assert.equal(recovered.events.length, expected.length);
    const bySequence = new Map(
      recovered.events.map((e) => [`${e.spanId}:${e.spanSequence}`, e]),
    );
    for (const captured of expected) {
      const e = bySequence.get(`${captured.spanId}:${captured.spanSequence}`);
      assert.ok(e);
      assert.ok(
        e.timestamp >= captured.before && e.timestamp <= captured.after,
      );
      assert.ok(e.timestamp <= captureEnded);
    }
    const state = await collector.disk.call("state", {
      traceId: origin.context.traceId,
    });
    assert.equal(state.spans.length, 221);
    assert.ok(
      state.spans.every((s) => s.ended && s.n === s.last - s.first + 1),
    );
    assert.equal(state.errorCount, 1);
    assert.equal(state.gap, 0);
    assert.equal(collector.snapshot().counters.accepted, expected.length);
    assert.equal(runtime.state.droppedTotal, 0);
    assert.equal(runtime.state.storageFailures, 0);
    assert.ok(
      maxBatches >= 3,
      "a burst should share one HTTP request and collector transaction",
    );
    assert.equal(loseAck, false, "the test must actually drop a successful acknowledgement");
    assert.ok(requests < 8);
    assert.equal(await runtime.disk.call("pending"), null);
    const event = { ...recovered.events[0], id: uuid() };
    delete event.cursor;
    const invalid = await fetch(
      `http://127.0.0.1:${server.address().port}/internal/telemetry/v1/batch-groups`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-fracto-telemetry-token": env.FRACTO_TELEMETRY_TOKEN,
        },
        body: JSON.stringify({
          schemaVersion: 1,
          batches: [
            { schemaVersion: 1, batchId: uuid(), events: [event] },
            {
              schemaVersion: 1,
              batchId: uuid(),
              events: [{ ...event, id: uuid(), token: "excluded" }],
            },
          ],
        }),
      },
    );
    assert.equal(invalid.status, 400);
    assert.equal((await collector.disk.call("stats")).events, expected.length);
    const quota = new TelemetryDisk({
      filename: path.join(directory, "group-atomic.sqlite"),
      collector: true,
      maxBytes: 256 * 1024,
    });
    try {
      const first = { schemaVersion: 1, batchId: uuid(), events: [event] };
      const second = {
        schemaVersion: 1,
        batchId: uuid(),
        events: Array.from({ length: 10 }, () => ({
          ...event,
          id: uuid(),
          padding: "x".repeat(50000),
        })),
      };
      await assert.rejects(
        quota.call("ingest_many", { batches: [first, second] }),
      );
      assert.equal((await quota.call("stats")).events, 0);
      assert.equal(
        (await quota.call("ingest", { batch: first })).duplicate,
        false,
      );
    } finally {
      await quota.close();
    }
  } finally {
    await runtime.close();
    await close(server);
    await collector.close();
  }
});

test("concurrent producer retries share a commit without losing the first accepted events", async () => {
  const collector = create_telemetry_collector({
    observing: () => true,
    env: {
      ...env,
      FRACTO_TELEMETRY_DIRECTORY: path.join(directory, "coalesced"),
    },
  });
  collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
  const app = express();
  app.use(collector.router);
  const server = await listen(app);
  try {
    const make = () => ({
      schemaVersion: 1,
      batchId: uuid(),
      events: [
        {
          schemaVersion: 1,
          id: uuid(),
          nodeId: "test-local/fracto-root",
          instanceId: uuid(),
          sequence: 1,
          timestamp: Date.now(),
          type: "activity",
          traceId: "6".repeat(32),
          spanId: "5".repeat(16),
          parentSpanId: null,
          spanSequence: 1,
          actionId: uuid(),
          stageId: "tile.disk",
          phase: "completed",
          terminal: true,
          root: true,
        },
      ],
    });
    const originals = Array.from({ length: 5 }, make),
      batches = [...originals, ...Array(3).fill(originals[0])];
    const responses = await Promise.all(
      batches.map(async (batch) => {
        const response = await fetch(
          `http://127.0.0.1:${server.address().port}/internal/telemetry/v1/batch-groups`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-fracto-telemetry-token": env.FRACTO_TELEMETRY_TOKEN,
            },
            body: JSON.stringify({ schemaVersion: 1, batches: [batch] }),
          },
        );
        assert.equal(response.status, 202);
        const ack = await response.json();
        assert.equal(ack.durable, true);
        assert.deepEqual(ack.batchIds, [batch.batchId]);
        return ack;
      }),
    );
    assert.equal(responses.length, 8);
    const counters = collector.snapshot().counters;
    assert.equal(counters.accepted, 5);
    assert.ok(counters.commits < counters.requests);
    assert.equal((await collector.disk.call("stats")).events, 5);
    const stored = (
      await collector.disk.call("trace", { traceId: "6".repeat(32) })
    ).events;
    assert.deepEqual(
      new Set(stored.map((e) => e.id)),
      new Set(originals.map((b) => b.events[0].id)),
    );
  } finally {
    await close(server);
    await collector.close();
  }
});

test("FULL reusable rollback journals retain committed errors and recover an interrupted group", async () => {
  const filename = path.join(directory, "persistent-journal.sqlite"),
    maxBytes = 8 * 1024 ** 2;
  let disk = new TelemetryDisk({
    filename,
    collector: true,
    maxBytes,
    journalMode: "PERSIST",
  });
  const traceId = "9".repeat(32),
    pendingTrace = "8".repeat(32);
  const event = {
    schemaVersion: 1,
    type: "error",
    id: uuid(),
    nodeId: "test-local/fracto-root",
    instanceId: uuid(),
    sequence: 1,
    timestamp: Date.now(),
    traceId,
    spanId: "7".repeat(16),
    parentSpanId: null,
    actionId: uuid(),
    spanSequence: 1,
    phase: "failed",
    root: true,
    terminal: true,
    code: "ENOENT",
    errorId: uuid(),
    frames: [{ module: "FractoTileCache.js", line: 42 }],
  };
  const pending = Array.from({ length: 2 }, (_, group) => ({
    schemaVersion: 1,
    batchId: uuid(),
    events: Array.from({ length: 90 }, (_, i) => ({
      ...event,
      type: "activity",
      traceId: pendingTrace,
      id: uuid(),
      sequence: group * 90 + i + 2,
      spanSequence: group * 90 + i + 1,
    })),
  }));
  try {
    await disk.call("ingest", {
      batch: { schemaVersion: 1, batchId: uuid(), events: [event] },
    });
    const stats = await disk.call("stats");
    assert.equal(stats.journalMode, "persist");
    assert.equal(stats.synchronous, 2);
    assert.equal(stats.journalReserve, 1024 ** 2);
    const inFlight = disk
      .call("ingest_many", { batches: pending })
      .catch(() => null);
    await new Promise((r) => setTimeout(r, 1));
    await disk.worker.terminate();
    await inFlight;
    disk = new TelemetryDisk({
      filename,
      collector: true,
      maxBytes,
      journalMode: "PERSIST",
    });
    const recovered = await disk.call("trace", { traceId });
    const stored = { ...recovered.events[0] };
    delete stored.cursor;
    assert.deepEqual(stored, event);
    assert.equal(
      JSON.parse(await disk.call("lookup", { errorId: event.errorId }))
        .actionId,
      event.actionId,
    );
    const interrupted = await disk.call("trace", {
      traceId: pendingTrace,
      limit: 1000,
    });
    assert.ok(
      [0, 180].includes(interrupted.events.length),
      "an interrupted group is all-or-nothing",
    );
    await disk.call("ingest_many", { batches: pending });
    assert.equal(
      (await disk.call("trace", { traceId: pendingTrace, limit: 1000 })).events
        .length,
      180,
    );
  } finally {
    await disk.close();
  }
  const main = await fs.stat(filename),
    journal = await fs.stat(filename + "-journal").catch(() => ({ size: 0 }));
  assert.ok(journal.size <= 1024 ** 2);
  assert.ok(main.size + journal.size <= maxBytes);
});

test("storage exhaustion is bounded and previously committed batches remain recoverable", async () => {
  const filename = path.join(directory, "quota.sqlite");
  const disk = new TelemetryDisk({ filename, maxBytes: 256 * 1024 });
  let committed;
  try {
    let rejected = false;
    for (let i = 0; i < 20; i++) {
      const batch = {
        schemaVersion: 1,
        batchId: uuid(),
        events: [{ padding: "x".repeat(48000) }],
      };
      try {
        await disk.call("append", { batch });
        committed ||= batch.batchId;
      } catch {
        rejected = true;
        break;
      }
    }
    assert.ok(rejected);
    assert.ok((await disk.call("stats")).bytes <= 256 * 1024);
  } finally {
    await disk.close();
  }
  const recovered = new TelemetryDisk({ filename, maxBytes: 256 * 1024 });
  try {
    assert.equal(
      JSON.parse(await recovered.call("pending")).batchId,
      committed,
    );
  } finally {
    await recovered.close();
  }
});
test("older journals rebuild indexed retention metadata and preserve failed traces", async () => {
  await fs.mkdir(directory, { recursive: true });
  const filename = path.join(directory, "legacy-retention.sqlite"),
    old = Date.now() - 2 * 86400000;
  const success = "a".repeat(32),
    failed = "b".repeat(32);
  let disk = new TelemetryDisk({ filename, collector: true });
  const make = (traceId, type, time) => ({
    schemaVersion: 1,
    id: uuid(),
    instanceId: uuid(),
    nodeId: "test-local/fracto-root",
    sequence: 1,
    timestamp: time,
    traceId,
    spanId: "c".repeat(16),
    parentSpanId: null,
    actionId: uuid(),
    spanSequence: 1,
    elapsedMs: 0,
    type,
    phase: "completed",
    root: true,
    terminal: true,
  });
  try {
    await disk.call("ingest", {
      batch: {
        schemaVersion: 1,
        batchId: uuid(),
        events: [make(success, "activity", old), make(failed, "error", old)],
      },
    });
  } finally {
    await disk.close();
  }
  const legacy = new DatabaseSync(filename);
  try {
    legacy.exec(
      "DROP TABLE traces; DELETE FROM metadata WHERE key='trace_index_v1'",
    );
  } finally {
    legacy.close();
  }
  disk = new TelemetryDisk({ filename, collector: true });
  try {
    await disk.call("ingest", {
      batch: {
        schemaVersion: 1,
        batchId: uuid(),
        events: [make("d".repeat(32), "activity", Date.now())],
      },
    });
    const removed = await disk.call("trace", { traceId: success }),
      kept = await disk.call("trace", { traceId: failed });
    assert.equal(removed.events.length, 0);
    assert.equal(removed.tombstone, "expired");
    assert.equal(kept.events.length, 1);
    assert.equal(kept.tombstone, null);
  } finally {
    await disk.close();
  }
});
