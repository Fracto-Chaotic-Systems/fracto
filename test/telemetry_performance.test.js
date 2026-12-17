import test from "node:test";
import assert from "node:assert/strict";
import {
  trace_activity,
  bind_telemetry,
  begin_activity,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { telemetry_schedule } from "@fracto/sdk/utils/TelemetrySchedule.js";
import { TelemetryTransport } from "@fracto/sdk/utils/TelemetryTransport.js";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import {
  validate_event,
  uuid,
  trace_id,
  span_id,
  valid_trace,
  valid_span,
} from "@fracto/sdk/utils/TelemetryContract.js";

test("private batch delivery reuses one connection and preserves exact UTF-8 records", async () => {
  const bodies = [],
    sockets = new Set();
  const server = createServer(async (req, res) => {
    sockets.add(req.socket);
    assert.equal(req.url, "/internal/telemetry/v1/batch-groups");
    assert.equal(req.headers["x-fracto-telemetry-token"], "t".repeat(64));
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    assert.equal(body.length, Number(req.headers["content-length"]));
    bodies.push(body.toString("utf8"));
    res.end(JSON.stringify({ batchIds: ["original"], durable: true }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const transport = new TelemetryTransport({
    collector: `http://127.0.0.1:${server.address().port}`,
    token: "t".repeat(64),
  });
  const body = JSON.stringify({
    timestamp: 1700000000123,
    traceId: "same",
    events: ["é漢字😀"],
  });
  try {
    for (let i = 0; i < 2; i++) {
      const response = await transport.send(body);
      assert.equal(response.ok, true);
      assert.deepEqual(await response.json(), {
        batchIds: ["original"],
        durable: true,
      });
    }
    assert.deepEqual(bodies, [body, body]);
    assert.equal(sockets.size, 1);
  } finally {
    transport.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("private delivery bounds ACKs, times out, and recovers without accepting a partial ACK", async () => {
  let mode = "invalid";
  const server = createServer((req, res) => {
    req.resume();
    if (mode === "invalid") res.end("{");
    else if (mode === "large") res.end("x".repeat(8193));
    else if (mode === "partial") {
      res.writeHead(200, { "Content-Length": 100 });
      res.write("{");
      setImmediate(() => res.destroy());
    } else if (mode === "unavailable") {
      res.statusCode = 503;
      res.end();
    } else if (mode === "ok") res.end('{"batchIds":[],"durable":false}');
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const transport = new TelemetryTransport({
    collector: `http://127.0.0.1:${server.address().port}`,
    token: "t".repeat(64),
    timeout: 150,
  });
  try {
    for (mode of ["invalid", "large", "partial", "timeout"]) {
      await assert.rejects(transport.send("{}"), /telemetry_/);
      assert.equal(transport.busy, false);
    }
    mode = "unavailable";
    assert.equal((await transport.send("{}")).ok, false);
    mode = "ok";
    assert.deepEqual(await (await transport.send("{}")).json(), {
      batchIds: [],
      durable: false,
    });
    mode = "timeout";
    const pending = transport.send("{}");
    await assert.rejects(transport.send("{}"), /unavailable/);
    transport.close();
    await assert.rejects(pending, /telemetry_/);
    await assert.rejects(transport.send("{}"), /unavailable/);
  } finally {
    transport.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("pooled random identifiers remain valid and unique across entropy refills", () => {
  const traces = new Set(),
    spans = new Set();
  for (let i = 0; i < 3000; i++) {
    const trace = trace_id(),
      span = span_id();
    assert.ok(valid_trace(trace));
    assert.ok(valid_span(span));
    traces.add(trace);
    spans.add(span);
  }
  assert.equal(traces.size, 3000);
  assert.equal(spans.size, 3000);
});

const env = {
  FRACTO_TELEMETRY_ENABLED: "true",
  FRACTO_TELEMETRY_RECORDING: "durable",
  FRACTO_TELEMETRY_DEPLOYMENT_ID: "performance-test",
  FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
};
test("explicit flush delivers records persisted while an older group is in flight", async () => {
  let enter, release;
  const entered = new Promise((resolve) => {
    enter = resolve;
  });
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const delivered = [];
  const runtime = start_service_telemetry("fracto-root", {
    env: { ...env, FRACTO_TELEMETRY_RECORDING: "memory" },
    observation: { active: true },
    fetch: async (_url, { body }) => {
      const group = JSON.parse(body);
      if (!delivered.length) {
        enter();
        await blocked;
      }
      delivered.push(...group.batches);
      return {
        ok: true,
        json: async () => ({
          batchIds: group.batches.map((b) => b.batchId),
          durable: false,
        }),
      };
    },
  });
  try {
    const first = begin_activity("first");
    first.end();
    const older = runtime.flush();
    await entered;
    const second = begin_activity("second");
    second.end();
    const newer = runtime.flush();
    // Admission/persistence happens before waiting on the active transport.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await runtime.disk.call("stats")).batches, 2);
    release();
    await Promise.all([older, newer]);
    const records = delivered.flatMap((b) => b.events);
    for (const span of [first, second])
      assert.ok(
        records.some(
          (event) => event.traceId === span.context.traceId && event.terminal,
        ),
      );
    assert.equal((await runtime.disk.call("stats")).batches, 0);
  } finally {
    release();
    await runtime.close();
  }
});
test("real private delivery preserves durable retry records until a durable ACK", async () => {
  let durable = false;
  const received = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const group = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    received.push(group);
    res.end(
      JSON.stringify({
        batchIds: group.batches.map((b) => b.batchId),
        durable,
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: {
      ...env,
      FRACTO_TELEMETRY_COLLECTOR_URL: `http://127.0.0.1:${server.address().port}`,
      FRACTO_TELEMETRY_DIRECTORY: path.resolve("logs/telemetry/tests", uuid()),
    },
  });
  try {
    const span = begin_activity("origin");
    span.run(() => trace_activity("tile.cache", () => 1));
    span.end();
    await runtime.flush();
    assert.equal(runtime.state.sendFailures, 1);
    const saved = await runtime.disk.call("pending");
    assert.ok(saved);
    assert.equal((await runtime.disk.call("stats")).synchronous, 2);
    durable = true;
    await new Promise((resolve) => setTimeout(resolve, 350));
    await runtime.flush();
    assert.ok(received.length >= 2);
    const batch = received[0].batches[0];
    assert.deepEqual(
      received.at(-1).batches.find((b) => b.batchId === batch.batchId),
      batch,
    );
    assert.ok(
      batch.events.some(
        (e) => e.traceId === span.context.traceId && e.terminal,
      ),
    );
    for (const event of batch.events) validate_event(event, event.nodeId);
    // Durable ACK reclamation intentionally shares a later commit (or bounded idle cleanup).
    await new Promise((resolve) => setTimeout(resolve, 2100));
    await runtime.flush();
    assert.equal(await runtime.disk.call("pending"), null);
  } finally {
    await runtime.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
test("producer timers share deadlines without extending periods or rounding observations", () => {
  const deadlines = [];
  for (const period of [100, 250]) {
    for (const start of [1001, 1029, 1099]) {
      let clock = start,
        pending,
        calls = 0,
        cleared;
      const stop = telemetry_schedule(
        period,
        () => {
          calls++;
          assert.equal(clock, 1113);
        },
        {
          now: () => clock,
          set: (fn, delay) => {
            assert.ok(delay > 0 && delay <= period);
            pending = { fn, delay, unref() {} };
            return pending;
          },
          clear: (timer) => {
            cleared = timer;
          },
        },
      );
      deadlines.push({ period, deadline: start + pending.delay });
      clock = 1113;
      pending.fn();
      assert.equal(calls, 1);
      assert.equal(clock + pending.delay, period === 100 ? 1200 : 1250);
      const last = pending;
      stop();
      assert.equal(cleared, last);
      last.fn();
      assert.equal(calls, 1);
    }
  }
  assert.deepEqual(
    [
      ...new Set(
        deadlines.filter((d) => d.period === 100).map((d) => d.deadline),
      ),
    ],
    [1100],
  );
  assert.deepEqual(
    [
      ...new Set(
        deadlines.filter((d) => d.period === 250).map((d) => d.deadline),
      ),
    ],
    [1250],
  );
});
test("durably acknowledged rows piggyback on capture commits without duplicate transport", async () => {
  let clock = 1000;
  const rows = new Map(),
    appends = [],
    delivered = [];
  const disk = {
    async call(op, data = {}) {
      if (op === "append_many") {
        appends.push(data);
        for (const id of data.acknowledged) rows.delete(id);
        for (const b of data.batches) rows.set(b.batchId, JSON.parse(b.body));
      }
      if (op === "stats") return { expiredBatches: 0 };
      if (op === "pending_many") {
        const pending = [...rows.values()]
          .filter((b) => !data.acknowledged.includes(b.batchId))
          .slice(0, 4);
        return pending.length
          ? {
              batchIds: pending.map((b) => b.batchId),
              batchesJson: JSON.stringify(pending),
            }
          : null;
      }
    },
    async close() {},
  };
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    disk,
    now: () => clock,
    fetch: async (_url, options) => {
      const { batches } = JSON.parse(options.body);
      delivered.push(...batches.flatMap((b) => b.events));
      return {
        ok: true,
        json: async () => ({
          durable: true,
          batchIds: batches.map((b) => b.batchId),
        }),
      };
    },
  });
  try {
    const timestamp = Date.now() - 1234;
    for (let i = 0; i < 6; i++) {
      runtime.relay({
        type: "activity",
        stageId: "tile.disk",
        phase: "processing",
        timestamp,
      });
      await runtime.flush();
      await runtime.flush();
      clock += 10;
    }
    assert.equal(appends.length, 6);
    assert.ok(appends.every((a) => a.batches.length === 1));
    assert.equal(delivered.length, 6);
    assert.equal(new Set(delivered.map((e) => e.id)).size, 6);
    assert.ok(delivered.every((e) => e.timestamp === timestamp));
    // The last ACK remains on disk until bounded idle cleanup, never resending.
    assert.equal(rows.size, 1);
    clock += 2000;
    await runtime.flush();
    assert.equal(rows.size, 0);
    assert.equal(appends.at(-1).batches.length, 0);
    assert.equal(delivered.length, 6);
  } finally {
    await runtime.close();
  }
});
function fixture() {
  let clock = 1000,
    failing = false;
  const calls = [],
    saved = [];
  const disk = {
    async call(operation, data) {
      calls.push(operation);
      if (operation === "append_many") {
        if (failing) throw Error("disk_full");
        saved.push(
          ...data.batches.map((b) => (b.body ? JSON.parse(b.body) : b)),
        );
      }
      if (operation === "stats") return { expiredBatches: 0 };
      if (operation === "pending_many") return null;
    },
    async close() {},
  };
  return {
    disk,
    calls,
    saved,
    now: () => clock,
    advance: (ms) => {
      clock += ms;
    },
    fail: (value) => {
      failing = value;
    },
  };
}
test("periodic transport does not cut the capture persistence window short", async () => {
  const f = fixture(),
    runtime = start_service_telemetry("fracto-root", {
      observation: { active: true },
      env,
      disk: f.disk,
      now: f.now,
    });
  try {
    const span = begin_activity("tile.disk");
    span.end();
    await runtime.flush(false);
    assert.equal(f.saved.length, 0);
    await runtime.flush();
    assert.equal(f.saved.flatMap((b) => b.events).length, 2);
    assert.equal(runtime.state.droppedTotal, 0);
  } finally {
    await runtime.close();
  }
});

test("failed acknowledgement reclamation bounds transport without deleting pending records", async () => {
  const batches = Array.from({ length: 20 }, () => ({
    schemaVersion: 1,
    batchId: uuid(),
    events: [],
  }));
  const rows = new Map(batches.map((b) => [b.batchId, b]));
  let clock = 1000,
    failing = true,
    sent = 0;
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    now: () => clock,
    disk: {
      async call(op, data = {}) {
        if (op === "stats") return { expiredBatches: 0 };
        if (op === "pending_many") {
          assert.ok(data.acknowledged.length <= 16);
          const pending = [...rows.values()]
            .filter((b) => !data.acknowledged.includes(b.batchId))
            .slice(0, 4);
          return pending.length
            ? {
                batchIds: pending.map((b) => b.batchId),
                batchesJson: JSON.stringify(pending),
              }
            : null;
        }
        if (op === "append_many") {
          if (failing) throw Error("disk_full");
          for (const id of data.acknowledged) rows.delete(id);
        }
      },
      async close() {},
    },
    fetch: async (_url, options) => {
      const { batches } = JSON.parse(options.body);
      sent += batches.length;
      return {
        ok: true,
        json: async () => ({
          durable: true,
          batchIds: batches.map((b) => b.batchId),
        }),
      };
    },
  });
  try {
    for (let i = 0; i < 12; i++) await runtime.flush();
    assert.equal(sent, 16);
    assert.equal(rows.size, 20);
    assert.equal(runtime.state.droppedTotal, 0);
    failing = false;
    for (let i = 0; i < 8; i++) {
      clock += 2100;
      await runtime.flush();
    }
    assert.equal(sent, 20);
    assert.equal(rows.size, 0);
  } finally {
    await runtime.close();
  }
});
test("disabled activity preserves the original promise, callback and thrown error", () => {
  const value = Promise.resolve(1),
    fn = () => value;
  assert.equal(trace_activity("disabled", fn), value);
  assert.equal(bind_telemetry(fn), fn);
  const error = Error("original");
  assert.throws(
    () =>
      trace_activity("disabled", () => {
        throw error;
      }),
    (e) => e === error,
  );
});
test("failed storage backs off without retrying on every flush and recovers queued lifecycle records", async () => {
  const f = fixture();
  f.fail(true);
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    disk: f.disk,
    now: f.now,
  });
  try {
    const span = begin_activity("origin");
    span.end();
    await runtime.flush();
    for (let i = 0; i < 20; i++) await runtime.flush();
    assert.equal(f.calls.filter((c) => c === "append_many").length, 1);
    assert.equal(runtime.state.storageFailures, 1);
    f.advance(250);
    await runtime.flush();
    assert.equal(runtime.state.storageFailures, 2);
    f.fail(false);
    f.advance(500);
    await runtime.flush();
    const events = f.saved.flatMap((b) => b.events);
    assert.deepEqual(
      events.map((e) => e.phase),
      ["started", "completed"],
    );
    assert.equal(events[0].traceId, events[1].traceId);
    assert.equal(runtime.state.droppedTotal, 0);
  } finally {
    await runtime.close();
  }
});
test("an empty spool is not polled at the flush cadence", async () => {
  const f = fixture();
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    disk: f.disk,
    now: f.now,
  });
  try {
    for (let i = 0; i < 20; i++) await runtime.flush();
    assert.equal(f.calls.filter((c) => c === "pending_many").length, 1);
    f.advance(2000);
    await runtime.flush();
    assert.equal(f.calls.filter((c) => c === "pending_many").length, 2);
  } finally {
    await runtime.close();
  }
});
test("waiting for a transport acknowledgment does not delay capture persistence", async () => {
  const stored = [],
    persisted = [];
  let release, started;
  const sending = new Promise((resolve) => (started = resolve));
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env,
    disk: {
      async call(operation, data) {
        if (operation === "append_many") {
          for (const id of data.acknowledged || []) {
            const i = stored.findIndex((b) => b.batchId === id);
            if (i >= 0) stored.splice(i, 1);
          }
          const batches = data.batches.map((b) =>
            b.body ? JSON.parse(b.body) : b,
          );
          stored.push(...batches);
          persisted.push(...batches.flatMap((b) => b.events));
        }
        if (operation === "stats") return { expiredBatches: 0 };
        if (operation === "pending_many")
          return stored.length
            ? {
                batchIds: stored.map((b) => b.batchId),
                batchesJson: JSON.stringify(stored),
              }
            : null;
      },
      async close() {},
    },
    fetch: async (_url, options) => {
      const body = JSON.parse(options.body);
      started();
      await new Promise((resolve) => (release = resolve));
      return {
        ok: true,
        json: async () => ({
          durable: true,
          batchIds: body.batches.map((b) => b.batchId),
        }),
      };
    },
  });
  let flushing;
  try {
    begin_activity("origin").end();
    flushing = runtime.flush();
    await sending;
    begin_activity("tile.disk").end();
    const captured = Date.now();
    await new Promise((r) => setTimeout(r, 160));
    assert.equal(persisted.length, 4);
    assert.ok(persisted.every((e) => e.timestamp <= captured));
    assert.equal(runtime.state.droppedTotal, 0);
  } finally {
    release?.();
    await flushing;
    // Close must not be held by the test transport on a second delivery.
    runtime.emit = () => {};
    release = null;
    stored.length = 0;
    await runtime.close();
  }
});
for (const useParts of [false, true])
  test(`large summaries share bounded groups without blocking lifecycle records (${useParts ? "parts" : "legacy"})`, async () => {
    const stored = [],
      sent = [];
    let largest = 0;
    const runtime = start_service_telemetry("fracto-root", {
      observation: { active: true },
      env,
      disk: {
        async call(operation, data) {
          if (operation === "append_many") {
            for (const id of data.acknowledged || []) {
              const i = stored.findIndex((b) => b.batchId === id);
              if (i >= 0) stored.splice(i, 1);
            }
            stored.push(...data.batches);
          }
          if (operation === "stats") return { expiredBatches: 0 };
          if (operation === "pending_many") {
            const rows = stored
              .filter((b) => !data.acknowledged.includes(b.batchId))
              .slice(0, 4);
            return rows.length
              ? {
                  batchIds: rows.map((b) => b.batchId),
                  batchBodies: useParts
                    ? Object.freeze(rows.map((b) => b.body))
                    : undefined,
                  get batchesJson() {
                    if (useParts)
                      throw Error(
                        "Transport must not build the legacy group string",
                      );
                    return "[" + rows.map((b) => b.body).join(",") + "]";
                  },
                }
              : null;
          }
        },
        async close() {},
      },
      fetch: async (_url, options) => {
        const bytes = Buffer.byteLength(options.body);
        largest = Math.max(largest, bytes);
        assert.ok(bytes <= 320 * 1024);
        const group = JSON.parse(options.body);
        assert.equal(options.body, JSON.stringify(group));
        assert.ok(group.batches.length <= 5);
        for (const batch of group.batches) {
          assert.ok(batch.events.length <= 100);
          for (const event of batch.events) {
            validate_event(event, event.nodeId);
            sent.push(event);
          }
        }
        return {
          ok: true,
          json: async () => ({
            durable: true,
            batchIds: group.batches.map((b) => b.batchId),
          }),
        };
      },
    });
    const fields = Object.fromEntries(
      [
        "operation",
        "resourceType",
        "reason",
        "code",
        "category",
        "action",
        "method",
        "outcome",
        "direction",
        "byteMeasurement",
        "readiness",
        "evidence",
        "kind",
        "module",
        "symbol",
      ].map((k) => [k, "a".repeat(96)]),
    );
    try {
      for (let i = 0; i < 80; i++)
        runtime.emit({
          type: "activity_summary",
          stageId: `summary.${i}`,
          ...fields,
        });
      for (let i = 0; i < 100; i++) begin_activity("tile.disk", fields).end();
      for (let i = 0; i < 12; i++) await runtime.flush();
      assert.equal(sent.filter((e) => e.type === "activity").length, 200);
      assert.equal(
        sent.filter((e) => e.type === "activity_summary").length,
        80,
      );
      assert.equal(runtime.state.droppedTotal, 0);
      assert.equal(runtime.state.sendFailures, 0);
      assert.ok(
        largest > 240000,
        "exercise a combined group near the transport bound",
      );
    } finally {
      await runtime.close();
    }
  });
test("scalar validation stays strict without repeated JSON comparison", () => {
  const event = {
    schemaVersion: 1,
    type: "health",
    id: uuid(),
    instanceId: uuid(),
    nodeId: "performance-test/fracto-root",
    sequence: 1,
    timestamp: Date.now(),
    frames: [{ line: 42, module: "FractoTileCache.js" }],
  };
  assert.doesNotThrow(() => validate_event(event, event.nodeId));
  assert.throws(() =>
    validate_event(
      { ...event, frames: [{ ...event.frames[0], secret: "excluded" }] },
      event.nodeId,
    ),
  );
  assert.throws(() =>
    validate_event({ ...event, traceId: { secret: "excluded" } }, event.nodeId),
  );
  assert.throws(() =>
    validate_event({ ...event, userId: "excluded" }, event.nodeId),
  );
  const serialized = validate_event(event, event.nodeId, { serialize: true });
  assert.deepEqual(JSON.parse(serialized), event);
  const copy = validate_event(event, event.nodeId);
  copy.frames[0].line = 1;
  assert.equal(event.frames[0].line, 42);
  const custom = { ...event };
  Object.defineProperty(custom, "toJSON", {
    value: () => ({ secret: "excluded" }),
  });
  assert.throws(() =>
    validate_event(custom, event.nodeId, { serialize: true }),
  );
  for (const invalid of [NaN, Infinity, -1, {}, "secret"])
    assert.throws(() =>
      validate_event({ ...event, bytes: invalid }, event.nodeId),
    );
  assert.throws(() =>
    validate_event(
      { ...event, frames: Array(9).fill(event.frames[0]) },
      event.nodeId,
    ),
  );
  assert.throws(() =>
    validate_event({ ...event, frames: Array(1) }, event.nodeId, {
      serialize: true,
    }),
  );
});

test("local worker relay retains capture time while ordinary emit stamps its own observation", async () => {
  const f = fixture(),
    runtime = start_service_telemetry("fracto-root", {
      observation: { active: true },
      env,
      disk: f.disk,
      now: f.now,
    });
  try {
    const timestamp = Date.now() - 5000;
    const fields = {
      type: "activity",
      stageId: "mesh.build",
      phase: "started",
      traceId: trace_id(),
      spanId: span_id(),
      parentSpanId: null,
      actionId: uuid(),
      spanSequence: 1,
      timestamp,
    };
    runtime.relay(fields);
    const before = Date.now();
    runtime.emit({ ...fields, spanSequence: 2 });
    await runtime.flush();
    const events = f.saved.flatMap((b) => b.events);
    assert.equal(events[0].timestamp, timestamp);
    assert.ok(events[1].timestamp >= before);
    assert.equal(events[0].traceId, events[1].traceId);
    assert.equal(events[0].spanId, events[1].spanId);
    for (const event of events) validate_event(event, event.nodeId);
  } finally {
    await runtime.close();
  }
});

test("prepared span capture sanitizes private copies of base and per-stage metadata", async () => {
  const f = fixture(),
    runtime = start_service_telemetry("fracto-root", {
      observation: { active: true },
      env,
      disk: f.disk,
      now: f.now,
    });
  try {
    const context = {
      traceId: trace_id(),
      spanId: span_id(),
      parentSpanId: null,
      actionId: uuid(),
    };
    const original = context.traceId;
    const fields = {
      stageId: "tile.disk",
      code: "known",
      headers: { secret: "excluded" },
    };
    const emit = runtime.activity_emitter(context, fields);
    fields.code = "changed";
    context.traceId = "excluded";
    const before = Date.now();
    emit("started", { payload: "excluded" }, "activity", 1, 0);
    emit(
      "completed",
      {
        terminal: true,
        frames: [
          { module: "FractoTileCache.js", line: 42, secret: "excluded" },
        ],
      },
      "activity",
      2,
      1,
    );
    await runtime.flush();
    const events = f.saved.flatMap((b) => b.events);
    assert.equal(events.length, 2);
    for (const event of events) {
      validate_event(event, event.nodeId);
      assert.equal(event.traceId, original);
      assert.equal(event.code, "known");
      assert.ok(event.timestamp >= before);
      assert.equal(event.headers, undefined);
      assert.equal(event.payload, undefined);
    }
    assert.deepEqual(events[1].frames, [
      { module: "FractoTileCache.js", line: 42 },
    ]);
  } finally {
    await runtime.close();
  }
});
