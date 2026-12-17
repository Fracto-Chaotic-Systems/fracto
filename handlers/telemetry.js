import express from "express";
import { telemetry_observation } from "./telemetry_observation.js";
import { telemetry_recording } from "@fracto/sdk/utils/TelemetryRecording.js";
import path from "node:path";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";
import {
  validate_event,
  valid_uuid,
  valid_trace,
  uuid,
  service_ids,
} from "@fracto/sdk/utils/TelemetryContract.js";
import { same_secret } from "@fracto/sdk/utils/TelemetryHttp.js";
import { telemetry_topology } from "../utils/telemetry_topology.js";
import { attach_telemetry_stream } from "./telemetry_stream.js";
import { create_service_cors } from "@fracto/sdk/utils/Cors.js";
export function create_telemetry_collector({
  env = process.env,
  authorize = async () => false,
  availability = () => ({}),
  disk: suppliedDisk,
  observing,
} = {}) {
  const observation = telemetry_observation();
  const isObserving = () =>
    observing ? observing() : observation.state().active;
  const recording = telemetry_recording(env);
  const recordingInfo = {
    mode: recording.mode,
    durable: recording.durable,
    ...(recording.durable
      ? { successfulRetentionSeconds: 86400, failedRetentionSeconds: 604800 }
      : { retentionSeconds: recording.retentionSeconds }),
    maxBytes: recording.durable ? 2 * 1024 ** 3 : 64 * 1024 ** 2,
  };
  let storage;
  const disk = suppliedDisk || {
    call(...args) {
      return (storage ??= new TelemetryDisk({
        filename: path.join(
          env.FRACTO_TELEMETRY_DIRECTORY ||
            path.join(process.cwd(), "logs", "telemetry"),
          "collector.sqlite",
        ),
        collector: true,
        maxBytes: recordingInfo.maxBytes,
        memory: !recording.durable,
        retentionSeconds: recording.retentionSeconds,
      })).call(...args);
    },
    async close() {
      await storage?.close();
    },
  };
  const credentials = new Map(),
    latest = new Map(),
    listeners = new Set(),
    epoch = uuid();
  let cursor = 0,
    globalRate = { time: Date.now(), n: 0 },
    stopStream;
  const counters = {
    accepted: 0,
    rejected: 0,
    storageFailures: 0,
    requests: 0,
    batches: 0,
    commits: 0,
  };
  // Producers already hold durable spools. A short bounded commit window can
  // therefore combine independent producers without acknowledging early.
  const pendingWrites = [];
  let writeTimer,
    writing = null,
    writingCount = 0,
    ingestClosed = false;
  function flushWrites() {
    if (writing) return writing;
    clearTimeout(writeTimer);
    writeTimer = null;
    if (!pendingWrites.length) return Promise.resolve();
    const jobs = pendingWrites.splice(0, 8);
    writingCount = jobs.length;
    writing = disk
      .call("ingest_many", { batches: jobs.flatMap((job) => job.batches) })
      .then((results) => {
        counters.commits++;
        let offset = 0;
        for (const job of jobs) {
          job.resolve(results.slice(offset, offset + job.batches.length));
          offset += job.batches.length;
        }
      })
      .catch((error) => {
        for (const job of jobs) job.reject(error);
      })
      .finally(() => {
        writing = null;
        writingCount = 0;
        if (pendingWrites.length) {
          writeTimer = setTimeout(() => void flushWrites(), 0);
          writeTimer.unref();
        }
      });
    return writing;
  }
  function storeBatches(batches) {
    if (ingestClosed || pendingWrites.length + writingCount >= 32)
      return Promise.reject(Error("telemetry_storage_busy"));
    return new Promise((resolve, reject) => {
      pendingWrites.push({ batches, resolve, reject });
      if (pendingWrites.length >= 8 && !writing) void flushWrites();
      else if (!writeTimer && !writing) {
        writeTimer = setTimeout(
          () => void flushWrites(),
          recording.durable ? 100 : 0,
        );
        writeTimer.unref();
      }
    });
  }
  const register = (serviceId, token) => {
    if (!service_ids.includes(serviceId)) throw Error("unknown_service");
    credentials.set(serviceId, { token, time: Date.now(), n: 0 });
  };
  const snapshot = () => {
    if (!recording.durable) {
      const cutoff = Date.now() - recording.retentionSeconds * 1000;
      for (const [key, value] of latest)
        if (value.timestamp < cutoff) latest.delete(key);
    }
    return {
      epoch,
      recording: recordingInfo,
      observation: {
        ...observation.state(),
        producers: [...credentials.keys()],
      },
      cursor,
      counters: { ...counters },
      availability: availability(),
      latest: [...latest.values()].map((event) => ({
        ...event,
        freshness:
          Math.max(
            Date.now() - event.receivedAt,
            Date.now() - event.timestamp,
          ) < 6000
            ? "fresh"
            : Math.max(
                  Date.now() - event.receivedAt,
                  Date.now() - event.timestamp,
                ) < 15000
              ? "stale"
              : "unavailable",
      })),
    };
  };
  const topology = () => telemetry_topology(env);
  const publish = (event) => {
    const value = { ...event, receivedAt: Date.now(), epoch, cursor: ++cursor };
    if (["health", "activity_summary"].includes(event.type)) {
      const key = `${event.nodeId}:${event.type}:${event.stageId || ""}:${event.target || "local"}`;
      if (
        (!latest.has(key) || event.timestamp >= latest.get(key).timestamp) &&
        (latest.size < 1800 || latest.has(key))
      )
        latest.set(key, value);
    }
    for (const listener of listeners) listener(value);
  };
  const router = express.Router();
  router.use(
    "/api/telemetry",
    create_service_cors({
      env,
      allow_headers: [
        "Content-Type",
        "X-Requested-With",
        "X-Fracto-Service-Token",
        "X-Fracto-Telemetry-Viewer",
      ],
    }),
  );
  const wrap = (fn) => (req, res, next) =>
    Promise.resolve(fn(req, res)).catch(() => {
      counters.storageFailures++;
      if (!res.headersSent)
        res.status(503).json({ error: "telemetry_unavailable" });
    });
  router.post("/internal/telemetry/v1/demand-ready", (req, res) => {
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      )
    )
      return res.sendStatus(403);
    const entry = [...credentials].find(([, value]) =>
      same_secret(req.get("x-fracto-telemetry-token"), value.token),
    );
    if (!entry) return res.sendStatus(403);
    res.sendStatus(observation.acknowledge(entry[0], req.query.id) ? 204 : 409);
  });
  router.get("/internal/telemetry/v1/demand", (req, res) => {
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      )
    )
      return res.sendStatus(403);
    const entry = [...credentials].find(([, value]) =>
      same_secret(req.get("x-fracto-telemetry-token"), value.token),
    );
    if (!entry) return res.sendStatus(403);
    res.set("Cache-Control", "no-store");
    observation.control(entry[0], req, res);
  });
  router.post(
    ["/internal/telemetry/v1/batches", "/internal/telemetry/v1/batch-groups"],
    (req, res, next) => {
      if (
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.socket.remoteAddress,
        )
      )
        return res.sendStatus(403);
      const entry = [...credentials].find(([, value]) =>
        same_secret(req.get("x-fracto-telemetry-token"), value.token),
      );
      if (!entry) return res.sendStatus(403);
      const now = Date.now(),
        record = entry[1];
      if (now - globalRate.time >= 1000) globalRate = { time: now, n: 0 };
      if (now - record.time >= 1000) {
        record.time = now;
        record.n = 0;
      }
      if (++globalRate.n > 200 || ++record.n > 40) {
        counters.rejected++;
        return res.status(429).set("Retry-After", "1").end();
      }
      if (!isObserving())
        return res.status(409).json({ error: "telemetry_not_observed" });
      req.telemetryProducer = entry[0];
      next();
    },
    express.json({
      limit: "320kb",
      strict: true,
      verify(req, _res, buffer) {
        req.telemetryBodyBytes = buffer.length;
      },
    }),
    wrap(async (req, res) => {
      const grouped = req.path.endsWith("/batch-groups");
      const batches = grouped ? req.body?.batches : [req.body];
      const serialized = new WeakMap();
      if (!grouped && req.telemetryBodyBytes > 65536) {
        counters.rejected++;
        return res.sendStatus(413);
      }
      try {
        if (
          grouped &&
          (req.body?.schemaVersion !== 1 ||
            !Array.isArray(batches) ||
            !batches.length ||
            batches.length > 5 ||
            Object.keys(req.body).some(
              (k) => !["schemaVersion", "batches"].includes(k),
            ))
        )
          throw Error();
        const ids = new Set();
        for (const batch of batches) {
          if (
            batch?.schemaVersion !== 1 ||
            !valid_uuid(batch.batchId) ||
            !Array.isArray(batch.events) ||
            !batch.events.length ||
            batch.events.length > 100 ||
            Object.keys(batch).some(
              (k) => !["schemaVersion", "batchId", "events"].includes(k),
            )
          )
            throw Error();
          if (ids.has(batch.batchId)) throw Error();
          ids.add(batch.batchId);
          batch.events.forEach((event) =>
            serialized.set(
              event,
              validate_event(
                event,
                `${env.FRACTO_TELEMETRY_DEPLOYMENT_ID}/${req.telemetryProducer}`,
                { serialize: true },
              ),
            ),
          );
        }
      } catch {
        counters.rejected++;
        return res.status(400).json({ error: "invalid_telemetry_batch" });
      }
      const durable = batches
        .map((batch) => ({
          ...batch,
          events: batch.events.filter(
            (e) => !["health", "activity_summary"].includes(e.type),
          ),
        }))
        .filter((batch) => batch.events.length);
      // One FULL transaction acknowledges the whole group. Volatile-only
      // summaries never require journal writes or durable dedup receipts.
      counters.requests++;
      counters.batches += batches.length;
      const results = durable.length
        ? await storeBatches(
            durable.map((batch) => ({
              batchId: batch.batchId,
              records: batch.events.map((event) => ({
                id: event.id,
                traceId: event.traceId,
                spanId: event.spanId,
                instanceId: event.instanceId,
                sequence: event.sequence,
                timestamp: event.timestamp,
                type: event.type,
                body: serialized.get(event),
              })),
            })),
          )
        : [];
      const byId = new Map(results.map((result) => [result.batchId, result]));
      for (const batch of batches) {
        const result = byId.get(batch.batchId) || {
          duplicate: false,
          events: [],
        };
        if (!result.duplicate) {
          const accepted = new Set(result.events.map((e) => e.id));
          for (const event of batch.events)
            if (
              ["health", "activity_summary"].includes(event.type) ||
              accepted.has(event.id)
            )
              publish(event);
          counters.accepted += result.events.length;
        }
      }
      res.status(202).json(
        grouped
          ? {
              batchIds: batches.map((b) => b.batchId),
              durable: recording.durable,
            }
          : {
              batchId: batches[0].batchId,
              durable: recording.durable,
              duplicate: byId.get(batches[0].batchId)?.duplicate || false,
            },
      );
    }),
  );
  const reader = wrap(async (req, res) => {
    if (!(await authorize(req))) return res.sendStatus(403);
    if (
      !observing &&
      !observation.canRead(req.get("x-fracto-telemetry-viewer"))
    )
      return res
        .status(429)
        .json({ error: "telemetry_viewer_required", limit: 3 });
    res.set("Cache-Control", "no-store");
    return true;
  });
  const activityReads = new Map();
  let activeReads = 0;
  const read = (fn) =>
    wrap(async (req, res) => {
      if (!(await authorize(req))) return res.sendStatus(403);
      if (
        !observing &&
        !observation.canRead(req.get("x-fracto-telemetry-viewer"))
      )
        return res
          .status(429)
          .json({ error: "telemetry_viewer_required", limit: 3 });
      res.set("Cache-Control", "no-store");
      await fn(req, res);
    });
  router.get(
    "/api/telemetry/v1/topology",
    read((_req, res) => res.json(topology())),
  );
  router.get(
    "/api/telemetry/v1/snapshot",
    read((_req, res) => res.json(snapshot())),
  );
  router.get(
    "/api/telemetry/v1/activities",
    read(async (req, res) => {
      const cursor = Number(req.query.cursor || Number.MAX_SAFE_INTEGER);
      const nodeId = req.query.nodeId,
        target = req.query.target;
      const stages =
        typeof req.query.stages === "string" ? req.query.stages.split(",") : [];
      if (
        Object.keys(req.query).some(
          (k) =>
            !["cursor", "nodeId", "stages", "target", "errorsOnly"].includes(k),
        ) ||
        !Number.isSafeInteger(cursor) ||
        cursor < 1 ||
        (nodeId !== undefined &&
          (typeof nodeId !== "string" ||
            !topology().nodes.some((n) => n.id === nodeId))) ||
        (target !== undefined &&
          (typeof target !== "string" || target.length > 200)) ||
        stages.length > 12 ||
        stages.some((s) => !/^[a-z][a-z0-9_.-]{0,95}$/.test(s)) ||
        (req.query.stages !== undefined &&
          typeof req.query.stages !== "string") ||
        (req.query.errorsOnly !== undefined && req.query.errorsOnly !== "true")
      )
        return res.sendStatus(400);
      const args = {
        cursor,
        nodeId,
        stages,
        target,
        errorsOnly: req.query.errorsOnly === "true",
      };
      const key = JSON.stringify(args),
        cached = activityReads.get(key);
      if (cached && cached.expires > Date.now())
        return res.type("json").send(await cached.promise);
      if (activeReads >= 2)
        return res.status(429).json({ error: "telemetry_read_busy" });
      if (activityReads.size >= 32)
        activityReads.delete(activityReads.keys().next().value);
      activeReads++;
      const promise = disk
        .call("activities", args)
        .then(JSON.stringify)
        .finally(() => {
          activeReads--;
        });
      activityReads.set(key, { expires: Date.now() + 2000, promise });
      try {
        res.type("json").send(await promise);
      } catch (error) {
        activityReads.delete(key);
        throw error;
      }
    }),
  );
  router.get(
    "/api/telemetry/v1/errors",
    read(async (req, res) => {
      const cursor = Number(req.query.cursor || Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(cursor) || cursor < 1)
        return res.sendStatus(400);
      const events = await disk.call("errors", {
        before: Number(req.query.before) || Date.now() + 1,
        cursor,
        limit: 50,
      });
      res.json({
        events,
        next: events.length === 50 ? events.at(-1).cursor : null,
      });
    }),
  );
  router.get(
    "/api/telemetry/v1/errors/:errorId",
    read(async (req, res) => {
      if (!valid_uuid(req.params.errorId)) return res.sendStatus(400);
      const value = await disk.call("lookup", { errorId: req.params.errorId });
      if (!value) return res.sendStatus(404);
      res.json(JSON.parse(value));
    }),
  );
  router.get(
    "/api/telemetry/v1/actions/:actionId",
    read(async (req, res) => {
      if (!valid_uuid(req.params.actionId)) return res.sendStatus(400);
      res.json({
        actionId: req.params.actionId,
        traceIds: await disk.call("lookup", { actionId: req.params.actionId }),
      });
    }),
  );
  router.get(
    "/api/telemetry/v1/traces/:traceId",
    read(async (req, res) => {
      if (!valid_trace(req.params.traceId)) return res.sendStatus(400);
      const after = Number(req.query.after || 0);
      if (!Number.isSafeInteger(after) || after < 0) return res.sendStatus(400);
      const { page, state } = await disk.call("trace_details", {
        traceId: req.params.traceId,
        after,
        limit: 50,
      });
      const missing = state.spans.filter((s) => s.first !== 1 || s.n < s.last);
      const present = new Set(state.spans.map((s) => s.span));
      const missingParents = state.spans
        .filter((span) => span.parent && !present.has(span.parent))
        .map((span) => ({ spanId: span.span, parentSpanId: span.parent }));
      const dangling = state.links.filter(
        (link) =>
          link.linkedTraceId === req.params.traceId &&
          !present.has(link.linkedSpanId),
      );
      // Producer death or an uncommitted tail cannot be proved absent from HTTP alone.
      const status =
        page.tombstone && !page.events.length
          ? "expired"
          : !state.spans.length
            ? "unknown"
            : page.tombstone ||
                missing.length ||
                dangling.length ||
                missingParents.length ||
                state.missingReceivers.length ||
                state.gap ||
                state.interrupted ||
                state.spans.length >= 10000 ||
                state.links.length >= 10000 ||
                !state.spans.some((s) => s.root)
              ? "incomplete"
              : state.spans.some((s) => s.boundary)
                ? "incomplete"
                : state.spans.some((s) => !s.ended)
                  ? "active"
                  : "complete";
      res.json({
        traceId: req.params.traceId,
        recording: recordingInfo,
        epoch,
        ...page,
        status:
          status === "active" &&
          page.events.some(
            (e) =>
              e.observationId &&
              (!observation.state().active ||
                e.observationId !== observation.state().id),
          )
            ? "incomplete"
            : status,
        observation: observation.state(),
        errorCount: state.errorCount,
        missingSpans: missing,
        missingParents,
        missingReceivers: state.missingReceivers,
        danglingLinks: dangling,
        linkedTraceIds: [
          ...new Set(
            state.links
              .map((link) => link.linkedTraceId)
              .filter((id) => id !== req.params.traceId),
          ),
        ],
        interrupted: !!state.interrupted,
        completenessBasis: "captured_local_boundaries",
        captureLimit: recording.durable
          ? "uncommitted_process_tail_may_be_unknown"
          : "memory_history_lost_on_restart_or_eviction",
        diagnosticsRedacted: true,
      });
    }),
  );
  router.use((error, _req, res, next) => {
    if (!res.headersSent)
      res
        .status(error.status === 413 ? 413 : 400)
        .json({ error: "invalid_telemetry_body" });
    else next(error);
  });
  return {
    router,
    register,
    disk,
    snapshot,
    observation,
    topology,
    stop_stream() {
      stopStream?.();
    },
    interrupt(serviceId) {
      if (!isObserving()) return Promise.resolve();
      return disk
        .call("interrupt", {
          nodeId: `${env.FRACTO_TELEMETRY_DEPLOYMENT_ID}/${serviceId}`,
        })
        .catch(() => {
          counters.storageFailures++;
        });
    },
    attach(server) {
      stopStream = attach_telemetry_stream(server, {
        authorize,
        snapshot,
        topology,
        subscribe: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        observation,
        origins: [env.FRACTO_UI_ORIGIN, env.FRACTO_LAB_SYNC_ORIGIN].filter(
          Boolean,
        ),
      });
    },
    async close() {
      stopStream?.();
      observation.close();
      ingestClosed = true;
      while (pendingWrites.length || writing) await flushWrites();
      clearTimeout(writeTimer);
      await disk.close();
    },
  };
}
