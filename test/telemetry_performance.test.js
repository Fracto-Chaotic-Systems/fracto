import test from "node:test";
import assert from "node:assert/strict";
import {
  trace_activity,
  bind_telemetry,
  begin_activity,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import {
  validate_event,
  uuid,
  trace_id,
  span_id,
  valid_trace,
  valid_span,
} from "@fracto/sdk/utils/TelemetryContract.js";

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
  FRACTO_TELEMETRY_DEPLOYMENT_ID: "performance-test",
  FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
};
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
test("large summaries share bounded groups without blocking durable lifecycle records", async () => {
  const stored = [],
    sent = [];
  let largest = 0;
  const runtime = start_service_telemetry("fracto-root", {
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
          const rows = stored.slice(0, 4);
          return rows.length
            ? {
                batchIds: rows.map((b) => b.batchId),
                batchesJson: "[" + rows.map((b) => b.body).join(",") + "]",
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
    assert.equal(sent.filter((e) => e.type === "activity_summary").length, 80);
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
