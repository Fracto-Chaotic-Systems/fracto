// Node-only telemetry contract. Never serialize request objects or error messages.
import { randomBytes, randomUUID } from "node:crypto";
export const service_ids = [
  "fracto-root",
  "fracto-data-server",
  "fracto-asset-server",
  "fracto-tiles-server",
  "fracto-admin-server",
  "fracto-ui",
  "fracto-ai-server",
];
// Amortize OS entropy acquisition across IDs; retain cryptographically random
// bytes and a fixed 4 KiB bound, independent of activity/payload size.
let entropy = Buffer.alloc(0),
  entropyOffset = 0;
function random_hex(bytes) {
  if (entropyOffset + bytes > entropy.length) {
    entropy = randomBytes(4096);
    entropyOffset = 0;
  }
  const value = entropy.toString("hex", entropyOffset, entropyOffset + bytes);
  entropyOffset += bytes;
  return value;
}
export const trace_id = () => random_hex(16);
export const span_id = () => random_hex(8);
export const uuid = randomUUID;
export const valid_trace = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{32}$/.test(value) &&
  !/^0+$/.test(value);
export const valid_span = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{16}$/.test(value) &&
  !/^0+$/.test(value);
export const valid_uuid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const label = (value) =>
  typeof value === "string" && /^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$/.test(value)
    ? value
    : "unknown";
export const excluded = (url) =>
  /^\/(?:internal\/telemetry|api\/telemetry|ws\/telemetry|auth\/session)(?:[/?]|$)/.test(
    url || "",
  );
export function parse_parent(value) {
  const match = /^00-([a-f0-9]{32})-([a-f0-9]{16})-0[01]$/.exec(value || "");
  return match && valid_trace(match[1]) && valid_span(match[2])
    ? { traceId: match[1], spanId: match[2] }
    : null;
}
const strings = new Set([
  "stageId",
  "operation",
  "resourceType",
  "phase",
  "reason",
  "code",
  "category",
  "action",
  "method",
  "outcome",
  "target",
  "source",
  "direction",
  "byteMeasurement",
  "readiness",
  "evidence",
  "kind",
  "module",
  "symbol",
]);
const numbers = new Set([
  "status",
  "attempt",
  "itemCount",
  "bytes",
  "requestBytes",
  "responseBytes",
  "durationMs",
  "cpuPercent",
  "rssBytes",
  "heapUsedBytes",
  "heapTotalBytes",
  "loopDelayP95Ms",
  "loopDelayMaxMs",
  "uptimeSeconds",
  "queued",
  "inFlight",
  "oldestAgeMs",
  "dropped",
  "droppedTotal",
  "storageFailures",
  "sendFailures",
  "count",
  "failed",
  "completed",
  "skipped",
  "durationSumMs",
  "durationMaxMs",
  "unknownBytes",
  "lastProgressAt",
]);
const ids = new Set([
  "observationId",
  "operationId",
  "errorId",
  "causeErrorId",
  "actionId",
]);
const modules = new Set([
  "FractoTileCache.js",
  "FractoTileSource.js",
  "Compute.js",
  "Production.js",
  "Receive.js",
  "LegacyRecovery.js",
  "Publication.js",
  "Cache.js",
  "TelemetryFetch.js",
  "mesh_sync_transport.js",
  "TelemetryFixture.js",
]);
function safe_frames(frames) {
  return Array.isArray(frames)
    ? frames
        .slice(0, 8)
        .filter(
          (frame) =>
            modules.has(frame?.module) &&
            Number.isSafeInteger(frame.line) &&
            frame.line > 0,
        )
        .map((frame) => ({ module: frame.module, line: frame.line }))
    : [];
}
export function safe_fields(fields = {}) {
  const result = {};
  for (const key of Object.keys(fields)) {
    const value = fields[key];
    if (value === undefined) continue;
    if (key === "route") {
      if (
        typeof value === "string" &&
        value.length <= 160 &&
        /^\/[a-zA-Z0-9_/:.*{}-]*$/.test(value)
      )
        result.route = value;
      continue;
    }
    if (value === undefined) continue;
    if (["source", "target"].includes(key))
      result[key] =
        typeof value === "string" &&
        /^(?:[a-zA-Z][a-zA-Z0-9_.:-]{0,95}\/fracto-(?:root|data-server|asset-server|tiles-server|admin-server|ui|ai-server)|external\/(?:unknown|ec2-tile-source|mesh-peer-[A-Za-z0-9_-]{1,64}))$/.test(
          value,
        )
          ? value
          : "external/unknown";
    else if (strings.has(key)) result[key] = label(value);
    else if (
      numbers.has(key) &&
      (value === null ||
        (Number.isFinite(value) &&
          value >= 0 &&
          value <= Number.MAX_SAFE_INTEGER))
    )
      result[key] = value;
    else if (ids.has(key) && valid_uuid(value)) result[key] = value;
    else if (
      (key === "linkedSpanId" || key === "parentSpanId") &&
      valid_span(value)
    )
      result[key] = value;
    else if (key === "linkedTraceId" && valid_trace(value)) result[key] = value;
    else if (
      [
        "terminal",
        "root",
        "retryable",
        "diagnosticsOmitted",
        "contextDiscontinuity",
      ].includes(key) &&
      typeof value === "boolean"
    )
      result[key] = value;
    else if (key === "frames") result.frames = safe_frames(value);
  }
  return result;
}
export function safe_error(error) {
  // Only known operational codes may leave the process; never trust arbitrary .code.
  const known = new Set([
    "ENOENT",
    "EACCES",
    "ENOSPC",
    "ECONNRESET",
    "ECONNREFUSED",
    "ETIMEDOUT",
    "ABORT_ERR",
    "MESH_CAPACITY",
    "MESH_STALE",
    "TILE_SOURCE_MISSING",
    "TILE_SOURCE_INVALID_GZIP",
    "TILE_SOURCE_INVALID_JSON",
  ]);
  const code = known.has(error?.code)
    ? error.code
    : error?.name === "AbortError"
      ? "ABORT_ERR"
      : "operation_failed";
  const frames = [];
  for (const line of String(error?.stack || "")
    .split("\n")
    .slice(1, 20)) {
    const match = /[\\/]([A-Za-z_]+\.js):(\d+):\d+\)?$/.exec(line);
    if (match && modules.has(match[1]))
      frames.push({ module: match[1], line: Number(match[2]) });
  }
  return {
    code,
    frames: safe_frames(frames),
    category: "operational",
    diagnosticsOmitted: true,
    retryable: ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT"].includes(code),
  };
}
const eventTypes = new Set([
  "request_lifecycle",
  "activity",
  "error",
  "span_link",
  "health",
  "activity_summary",
  "gap",
]);
const envelopeFields = new Set([
  "schemaVersion",
  "type",
  "id",
  "nodeId",
  "instanceId",
  "sequence",
  "timestamp",
  "traceId",
  "spanId",
  "parentSpanId",
  "spanSequence",
  "elapsedMs",
]);
const booleanFields = new Set([
  "terminal",
  "root",
  "retryable",
  "diagnosticsOmitted",
  "contextDiscontinuity",
]);
const endpointPattern =
  /^(?:[a-zA-Z][a-zA-Z0-9_.:-]{0,95}\/fracto-(?:root|data-server|asset-server|tiles-server|admin-server|ui|ai-server)|external\/(?:unknown|ec2-tile-source|mesh-peer-[A-Za-z0-9_-]{1,64}))$/;
function valid_field(key, value) {
  if (value === undefined) return false;
  if (key === "route")
    return (
      typeof value === "string" &&
      value.length <= 160 &&
      /^\/[a-zA-Z0-9_/:.*{}-]*$/.test(value)
    );
  if (key === "source" || key === "target")
    return typeof value === "string" && endpointPattern.test(value);
  if (strings.has(key)) return label(value) === value;
  if (numbers.has(key))
    return (
      value === null ||
      (Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER)
    );
  if (ids.has(key)) return valid_uuid(value);
  if (key === "linkedSpanId") return valid_span(value);
  if (key === "linkedTraceId") return valid_trace(value);
  if (booleanFields.has(key)) return typeof value === "boolean";
  if (key === "frames")
    return (
      Array.isArray(value) &&
      typeof value.toJSON !== "function" &&
      value.length <= 8 &&
      Object.keys(value).length === value.length &&
      value.every(
        (frame) =>
          frame &&
          typeof frame === "object" &&
          !Array.isArray(frame) &&
          typeof frame.toJSON !== "function" &&
          Object.keys(frame).length === 2 &&
          Object.hasOwn(frame, "module") &&
          Object.hasOwn(frame, "line") &&
          modules.has(frame.module) &&
          Number.isSafeInteger(frame.line) &&
          frame.line > 0,
      )
    );
  return false;
}
/** Strict single-pass validation. serialize reuses this size-checked body in storage. */
export function validate_event(event, nodeId, { serialize = false } = {}) {
  if (
    !event ||
    typeof event !== "object" ||
    Array.isArray(event) ||
    typeof event.toJSON === "function" ||
    event.schemaVersion !== 1 ||
    event.nodeId !== nodeId ||
    !valid_uuid(event.id) ||
    !valid_uuid(event.instanceId) ||
    !Number.isSafeInteger(event.sequence) ||
    event.sequence < 1 ||
    !Number.isSafeInteger(event.timestamp) ||
    event.timestamp < 0
  )
    throw Error("invalid_event");
  if (!eventTypes.has(event.type)) throw Error("invalid_type");
  if (
    !["health", "activity_summary", "gap"].includes(event.type) &&
    (!valid_trace(event.traceId) ||
      !valid_span(event.spanId) ||
      !valid_uuid(event.actionId) ||
      (event.parentSpanId !== null && !valid_span(event.parentSpanId)) ||
      !Number.isSafeInteger(event.spanSequence) ||
      event.spanSequence < 1)
  )
    throw Error("invalid_context");
  if (
    (event.traceId !== undefined && !valid_trace(event.traceId)) ||
    (event.spanId !== undefined && !valid_span(event.spanId)) ||
    (event.parentSpanId !== undefined &&
      event.parentSpanId !== null &&
      !valid_span(event.parentSpanId)) ||
    (event.spanSequence !== undefined &&
      (!Number.isSafeInteger(event.spanSequence) || event.spanSequence < 1))
  )
    throw Error("invalid_context");
  if (
    event.elapsedMs !== undefined &&
    (!Number.isFinite(event.elapsedMs) || event.elapsedMs < 0)
  )
    throw Error("invalid_time");
  for (const key of Object.keys(event))
    if (
      event[key] === undefined ||
      (!envelopeFields.has(key) && !valid_field(key, event[key]))
    )
      throw Error("unsafe_field");
  const body = JSON.stringify(event);
  if (Buffer.byteLength(body) > 4096) throw Error("event_too_large");
  if (serialize) return body;
  const copy = { ...event };
  if (event.frames) copy.frames = event.frames.map((frame) => ({ ...frame }));
  return copy;
}
