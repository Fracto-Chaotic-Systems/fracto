import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { TelemetryDisk } from "./TelemetryDisk.js";
import { uuid, safe_fields, service_ids, label } from "./TelemetryContract.js";
import {
  set_telemetry_runtime,
  telemetry_runtime,
} from "./TelemetryContext.js";
const nativeFetch = globalThis.fetch;
export function start_service_telemetry(serviceId, options = {}) {
  if (telemetry_runtime()) return telemetry_runtime();
  const env = options.env || process.env;
  const now = options.now || Date.now;
  const disabled = {
    enabled: false,
    emit() {},
    async flush() {},
    async close() {},
  };
  if (env.FRACTO_TELEMETRY_ENABLED !== "true") return disabled;
  const deployment = env.FRACTO_TELEMETRY_DEPLOYMENT_ID;
  const token = env.FRACTO_TELEMETRY_TOKEN;
  let collector;
  try {
    collector = new URL(
      env.FRACTO_TELEMETRY_COLLECTOR_URL ||
        `http://127.0.0.1:${env.FRACTO_SERVER_PORT || 3001}`,
    );
    if (
      !service_ids.includes(serviceId) ||
      !deployment ||
      label(deployment) !== deployment ||
      !token ||
      token.length < 32 ||
      !["127.0.0.1", "localhost", "[::1]"].includes(collector.hostname) ||
      collector.protocol !== "http:" ||
      collector.username ||
      collector.password
    )
      throw Error();
  } catch {
    console.error("Telemetry disabled: invalid private runtime configuration");
    return disabled;
  }
  const nodeId = `${deployment}/${serviceId}`;
  const disk =
    options.disk ||
    new TelemetryDisk({
      filename: path.join(
        env.FRACTO_TELEMETRY_DIRECTORY ||
          path.join(process.cwd(), "logs", "telemetry"),
        `${serviceId}-spool.sqlite`,
      ),
    });
  const state = {
    dropped: 0,
    droppedTotal: 0,
    storageFailures: 0,
    sendFailures: 0,
  };
  let sequence = 0,
    queue = [],
    queueBytes = 0,
    busy = false,
    closed = false,
    backoff = 250,
    retryAt = 0,
    statsAt = 0,
    expired = 0;
  const instanceId = uuid(),
    summaries = new Map(),
    gauges = new Map(),
    volatile = new Map();
  let volatileBytes = 0;
  const sizes = new WeakMap();
  const serializedEvents = new WeakMap();
  const eventJson = (event) => {
    let value = serializedEvents.get(event);
    if (value === undefined) {
      value = JSON.stringify(event);
      serializedEvents.set(event, value);
    }
    return value;
  };
  const batchJson = (batch) =>
    "{" +
    '"schemaVersion":1,"batchId":"' +
    batch.batchId +
    '","events":[' +
    batch.events.map(eventJson).join(",") +
    "]}";
  const eventSize = (event) => {
    let bytes = sizes.get(event);
    if (bytes === undefined) {
      bytes = Buffer.byteLength(eventJson(event));
      sizes.set(event, bytes);
    }
    return bytes;
  };
  let storageRetryAt = 0,
    storageBackoff = 250,
    hasPending = true,
    pendingAt = 0;
  let flushWaiters = [];
  let persisting = null;
  const acknowledged = new Set();
  let burstFlush;
  function persistQueue() {
    if (persisting) return persisting;
    if (now() < storageRetryAt) return Promise.resolve();
    if (!queue.length && !state.dropped && !acknowledged.size)
      return Promise.resolve();
    const ackIds = [...acknowledged].slice(0, 4);
    for (const id of ackIds) acknowledged.delete(id);
    const batches = [];
    for (let i = 0; i < 4 && (queue.length || state.dropped); i++) {
      const events = [];
      let bytes = 0;
      let count = 0;
      while (count < queue.length && events.length < 99) {
        const n = eventSize(queue[count]);
        if (bytes + n > 60000) break;
        events.push(queue[count++]);
        bytes += n;
      }
      queue.splice(0, count);
      queueBytes -= bytes;
      if (state.dropped) {
        events.push({
          schemaVersion: 1,
          id: uuid(),
          nodeId,
          instanceId,
          sequence: ++sequence,
          timestamp: Date.now(),
          type: "gap",
          dropped: state.dropped,
          reason: "capture_overflow",
        });
        state.dropped = 0;
      }
      batches.push({ schemaVersion: 1, batchId: uuid(), events });
    }
    persisting = disk
      .call("append_many", {
        batches: batches.map((batch) => ({
          batchId: batch.batchId,
          body: batchJson(batch),
        })),
        acknowledged: ackIds,
      })
      .then(() => {
        storageRetryAt = 0;
        storageBackoff = 250;
        hasPending = true;
      })
      .catch(() => {
        for (const id of ackIds) acknowledged.add(id);
        state.storageFailures++;
        storageRetryAt = now() + storageBackoff;
        storageBackoff = Math.min(10000, storageBackoff * 2);
        const events = batches.flatMap((b) => b.events),
          retained = [];
        let availableBytes = 1024 ** 2 - queueBytes;
        for (const event of events) {
          const n = eventSize(event);
          if (retained.length + queue.length >= 1000 || n > availableBytes)
            break;
          retained.push(event);
          availableBytes -= n;
        }
        state.dropped += events.length - retained.length;
        state.droppedTotal += events.length - retained.length;
        queue.unshift(...retained);
        queueBytes = queue.reduce((n, event) => n + eventSize(event), 0);
      })
      .finally(() => {
        persisting = null;
      });
    return persisting;
  }
  const summaryKey = (stage, fields) =>
    `${label(stage)}:${fields?.target || "local"}`;
  function capture(fields, filtered, timestamp) {
    if (closed) return;
    const { type, traceId, spanId, parentSpanId, spanSequence, elapsedMs } =
      fields;
    const event = {
      schemaVersion: 1,
      id: uuid(),
      nodeId,
      instanceId,
      sequence: ++sequence,
      timestamp,
      type,
      ...filtered,
    };
    if (traceId)
      Object.assign(event, {
        traceId,
        spanId,
        parentSpanId,
        spanSequence,
        elapsedMs,
      });
    const bytes = eventSize(event);
    if (bytes > 4096) {
      state.dropped++;
      state.droppedTotal++;
      return;
    }
    if (["health", "activity_summary"].includes(type)) {
      const key = `${type}:${event.stageId || ""}:${event.target || "local"}`,
        previous = volatile.get(key),
        before = previous ? eventSize(previous) : 0;
      if (
        (volatile.has(key) || volatile.size < 256) &&
        volatileBytes - before + bytes <= 256 * 1024
      ) {
        volatile.set(key, event);
        volatileBytes += bytes - before;
      }
      return;
    }
    if (
      queue.length >= 1000 ||
      queueBytes + bytes > 1024 ** 2 ||
      bytes > 4096
    ) {
      state.dropped++;
      state.droppedTotal++;
      return;
    }
    queue.push(event);
    queueBytes += bytes;
    if (queue.length >= 384 && !burstFlush)
      burstFlush = setImmediate(() => {
        burstFlush = null;
        void runtime.flush();
      });
  }
  const runtime = {
    enabled: true,
    nodeId,
    instanceId,
    errors: new WeakMap(),
    state,
    disk,
    emit(fields) {
      const timestamp = Date.now();
      capture(fields, safe_fields(fields), timestamp);
    },
    relay(fields) {
      const timestamp =
        Number.isSafeInteger(fields.timestamp) && fields.timestamp >= 0
          ? fields.timestamp
          : Date.now();
      capture(fields, safe_fields(fields), timestamp);
    },
    activity_emitter(context, fields) {
      const base = safe_fields(fields);
      const identity = {
        traceId: context.traceId,
        spanId: context.spanId,
        parentSpanId: context.parentSpanId,
        actionId: context.actionId,
      };
      return (phase, extra, type, spanSequence, elapsedMs) => {
        const timestamp = Date.now();
        capture(
          { ...identity, type, spanSequence, elapsedMs },
          {
            actionId: identity.actionId,
            ...base,
            ...safe_fields(extra),
            phase: label(phase),
            root: !identity.parentSpanId,
          },
          timestamp,
        );
      };
    },
    register_gauge(stage, read) {
      if (gauges.size < 256) gauges.set(label(stage), read);
      return () => gauges.delete(label(stage));
    },
    open(stage, fields, spanId) {
      const key = summaryKey(stage, fields);
      if (!summaries.has(key) && summaries.size < 256)
        summaries.set(key, {
          stageId: label(stage),
          target: fields?.target,
          inFlight: 0,
          active: new Map(),
          count: 0,
          failed: 0,
          completed: 0,
          itemCount: 0,
          bytes: 0,
          unknownBytes: 0,
          durationSumMs: 0,
          durationMaxMs: 0,
        });
      const m = summaries.get(key);
      if (m) {
        m.inFlight++;
        if (m.active.size < 1000) m.active.set(spanId, Date.now());
      }
    },
    finish(stage, phase, duration, fields, spanId) {
      const m = summaries.get(summaryKey(stage, fields));
      if (!m) return;
      m.active.delete(spanId);
      m.inFlight = Math.max(0, m.inFlight - 1);
      m.count++;
      m.itemCount += fields?.itemCount ?? 1;
      const bytes = fields?.bytes ?? fields?.responseBytes;
      if (Number.isFinite(bytes)) m.bytes += bytes;
      else m.unknownBytes++;
      m[phase === "failed" || fields?.status >= 400 ? "failed" : "completed"]++;
      m.durationSumMs += duration;
      m.durationMaxMs = Math.max(m.durationMaxMs, duration);
      m.lastProgressAt = Date.now();
    },
    async flush() {
      if (closed) return;
      await persistQueue();
      if (busy) {
        if (flushWaiters.length >= 32) return;
        await new Promise((resolve) => flushWaiters.push(resolve));
        if (queue.length) await runtime.flush();
        return;
      }
      busy = true;
      try {
        if (Date.now() - statsAt > 2000) {
          statsAt = Date.now();
          const stats = await disk.call("stats");
          if (stats.expiredBatches > expired) {
            runtime.emit({
              type: "gap",
              reason: "spool_expired",
              dropped: stats.expiredBatches - expired,
            });
            expired = stats.expiredBatches;
          }
        }
        if (Date.now() < retryAt) return;
        let pending = null;
        if (hasPending || now() - pendingAt >= 2000) {
          pendingAt = now();
          pending = await disk.call("pending_many");
          hasPending = !!pending;
        }
        const events = [];
        let summaryBytes = 0;
        for (const event of volatile.values()) {
          const size = eventSize(event);
          if (events.length === 50 || summaryBytes + size > 60000) break;
          events.push(event);
          summaryBytes += size;
        }
        const summaryId = events.length ? uuid() : null;
        if (!pending && !summaryId) return;
        let batchesJson = pending?.batchesJson || "[]";
        if (summaryId)
          batchesJson =
            batchesJson.slice(0, -1) +
            (pending ? "," : "") +
            batchJson({ batchId: summaryId, events }) +
            "]";
        const batchIds = [
          ...(pending?.batchIds || []),
          ...(summaryId ? [summaryId] : []),
        ];
        const response = await (options.fetch || nativeFetch)(
          new URL("/internal/telemetry/v1/batch-groups", collector),
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-fracto-telemetry-token": token,
            },
            body: '{"schemaVersion":1,"batches":' + batchesJson + "}",
            signal: AbortSignal.timeout(2000),
          },
        );
        const ack = response.ok ? await response.json() : null;
        if (
          !response.ok ||
          !Array.isArray(ack?.batchIds) ||
          ack.batchIds.length !== batchIds.length ||
          ack.batchIds.some((id, i) => id !== batchIds[i]) ||
          ack?.durable !== true
        )
          throw Error("unacknowledged");
        // Reclaim acknowledged rows in the next append transaction, allowing
        // retries after a crash and avoiding a separate fsync for every batch.
        for (const id of pending?.batchIds || []) acknowledged.add(id);
        for (const event of events) {
          const key = `${event.type}:${event.stageId || ""}:${event.target || "local"}`;
          if (volatile.get(key)?.id === event.id) {
            volatile.delete(key);
            volatileBytes -= eventSize(event);
          }
        }
        backoff = 250;
        retryAt = 0;
      } catch {
        state.sendFailures++;
        retryAt = Date.now() + backoff * (0.8 + Math.random() * 0.4);
        backoff = Math.min(10000, backoff * 2);
      } finally {
        busy = false;
        const waiters = flushWaiters;
        flushWaiters = [];
        for (const resolve of waiters) resolve();
      }
    },
    async close() {
      if (telemetry_runtime() === runtime) set_telemetry_runtime(null);
      clearInterval(flushTimer);
      clearInterval(persistTimer);
      clearImmediate(burstFlush);
      clearInterval(healthTimer);
      process.off("beforeExit", beforeExit);
      loop.disable();
      await runtime.flush();
      for (let i = 0; queue.length && i < 12; i++) await runtime.flush();
      await persistQueue();
      closed = true;
      await disk.close();
      if (telemetry_runtime() === runtime) set_telemetry_runtime(null);
    },
  };
  set_telemetry_runtime(runtime);
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  let previousCpu = process.cpuUsage(),
    previousTime = performance.now();
  const flushTimer = setInterval(() => void runtime.flush(), 250);
  flushTimer.unref();
  // Preserve the existing capture-to-spool crash window independently of the
  // longer transport batching interval. Request paths never await either.
  const persistTimer = setInterval(() => void persistQueue(), 100);
  persistTimer.unref();
  const healthTimer = setInterval(() => {
    const now = performance.now(),
      cpu = process.cpuUsage(),
      memory = process.memoryUsage();
    runtime.emit({
      type: "health",
      cpuPercent:
        (cpu.user - previousCpu.user + (cpu.system - previousCpu.system)) /
        ((now - previousTime) * 10),
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      loopDelayP95Ms: loop.percentile(95) / 1e6,
      loopDelayMaxMs: loop.max / 1e6,
      uptimeSeconds: process.uptime(),
      readiness: "unknown",
      ...state,
    });
    previousCpu = cpu;
    previousTime = now;
    loop.reset();
    for (const metric of summaries.values()) {
      runtime.emit({
        type: "activity_summary",
        ...metric,
        oldestAgeMs: metric.active.size
          ? Date.now() - Math.min(...metric.active.values())
          : 0,
      });
      metric.count =
        metric.failed =
        metric.completed =
        metric.itemCount =
        metric.bytes =
        metric.unknownBytes =
        metric.durationSumMs =
        metric.durationMaxMs =
          0;
    }
    for (const [stageId, read] of gauges) {
      try {
        runtime.emit({ type: "activity_summary", stageId, ...read() });
      } catch {
        runtime.emit({
          type: "activity_summary",
          stageId,
          reason: "gauge_unavailable",
          queued: null,
          inFlight: null,
        });
      }
    }
  }, 2000);
  healthTimer.unref();
  const beforeExit = () => {
    void runtime.close();
  };
  process.once("beforeExit", beforeExit);
  return runtime;
}
