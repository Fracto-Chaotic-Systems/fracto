import { timingSafeEqual, createHmac } from "node:crypto";
import { begin_activity, telemetry_runtime } from "./TelemetryContext.js";
import { parse_parent, uuid, excluded } from "./TelemetryContract.js";
import { telemetry_endpoints } from "./TelemetryEndpoints.js";
export function same_secret(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length >= 32 &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
const proof = (target, parent, action, method, time, observation) =>
  createHmac("sha256", process.env.FRACTO_TELEMETRY_CONTEXT_TOKEN || "")
    .update(
      [
        target,
        parent,
        action,
        method,
        time,
        ...(observation ? [observation] : []),
      ].join("|"),
    )
    .digest("hex");
export function local_target(input, env = process.env) {
  try {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      const names = ["SERVER", "DATA", "ASSET", "TILES", "ADMIN", "UI", "AI"];
      const ids = [
        "fracto-root",
        "fracto-data-server",
        "fracto-asset-server",
        "fracto-tiles-server",
        "fracto-admin-server",
        "fracto-ui",
        "fracto-ai-server",
      ];
      const i = names.findIndex(
        (name, i) =>
          String(env[`FRACTO_${name}_PORT`] || 3001 + i) === url.port,
      );
      if (i >= 0) return `${env.FRACTO_TELEMETRY_DEPLOYMENT_ID}/${ids[i]}`;
    }
    if (
      env.FRACTO_TILE_REMOTE_BASE_URL &&
      url.origin === new URL(env.FRACTO_TILE_REMOTE_BASE_URL).origin
    )
      return "external/ec2-tile-source";
    const alias = telemetry_endpoints(env).find(
      (endpoint) => endpoint.origin === url.origin,
    );
    if (alias) return alias.id;
    const peers = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}");
    const index = Object.keys(peers)
      .sort()
      .findIndex((peer) =>
        [new URL(peer).origin, new URL(peers[peer].endpoint).origin].includes(
          url.origin,
        ),
      );
    return index < 0 ? "external/unknown" : `external/mesh-peer-${index + 1}`;
  } catch {
    return "external/unknown";
  }
}
export function outbound_span(input, method = "GET") {
  const runtime = telemetry_runtime();
  if (!runtime?.enabled) return null;
  try {
    if (
      excluded(
        new URL(
          typeof input === "object" && !(input instanceof URL)
            ? input.url
            : input,
        ).pathname,
      )
    )
      return null;
  } catch {
    return null;
  }
  const target = local_target(input);
  const span = begin_activity("http.client", {
    type: "request_lifecycle",
    phase: "request_issued",
    method,
    source: runtime.nodeId,
    target,
    operationId: uuid(),
    attempt: 1,
  });
  span.telemetryTarget = target;
  span.method = method.toUpperCase();
  return span;
}
export function context_headers(span, input) {
  if (!span?.context) return {};
  const target = span.telemetryTarget || local_target(input);
  if (target.startsWith("external/")) return {};
  if (!process.env.FRACTO_TELEMETRY_CONTEXT_TOKEN) return {};
  const parent = `00-${span.context.traceId}-${span.context.spanId}-01`,
    time = String(Date.now());
  return {
    traceparent: parent,
    "x-fracto-action-id": span.context.actionId,
    "x-fracto-trace-time": time,
    ...(span.context.observationId
      ? { "x-fracto-observation-id": span.context.observationId }
      : {}),
    "x-fracto-trace-proof": proof(
      target,
      parent,
      span.context.actionId,
      span.method,
      time,
      span.context.observationId,
    ),
  };
}
export function telemetry_middleware(req, res, next) {
  if (!telemetry_runtime()?.enabled || excluded(req.url)) return next();
  const time = req.headers["x-fracto-trace-time"];
  const trusted =
    !!process.env.FRACTO_TELEMETRY_CONTEXT_TOKEN &&
    /^\d{13}$/.test(time || "") &&
    Math.abs(Date.now() - Number(time)) < 300000 &&
    same_secret(
      req.headers["x-fracto-trace-proof"],
      proof(
        telemetry_runtime().nodeId,
        req.headers.traceparent,
        req.headers["x-fracto-action-id"],
        req.method,
        time,
        req.headers["x-fracto-observation-id"],
      ),
    );
  const incoming = trusted && parse_parent(req.headers.traceparent);
  const parent = incoming
    ? {
        ...incoming,
        actionId: /^[a-f0-9-]{36}$/.test(
          req.headers["x-fracto-action-id"] || "",
        )
          ? req.headers["x-fracto-action-id"]
          : uuid(),
        action: "http.request",
        observationId: req.headers["x-fracto-observation-id"],
      }
    : null;
  const span = begin_activity(
    "http.server",
    {
      type: "request_lifecycle",
      phase: "request_received",
      method: req.method,
      action: "http.request",
      contextDiscontinuity: !!req.headers.traceparent && !incoming,
    },
    parent,
  );
  req.telemetrySpan = span;
  const writeHead = res.writeHead;
  const end = res.end;
  let processed = false;
  res.end = function (...args) {
    if (!processed) {
      processed = true;
      span.event("processing_completed", { route: req.route?.path });
    }
    return end.apply(this, args);
  };
  let headers = false;
  res.writeHead = function (...args) {
    if (!headers) {
      headers = true;
      span.event("response_started", {
        status: args[0] || res.statusCode,
        route: req.route?.path,
      });
    }
    return writeHead.apply(this, args);
  };
  req.once("end", () => span.event("request_body_completed"));
  res.once("finish", () => {
    if (res.statusCode >= 400)
      span.error(Object.assign(Error(), { code: "http_error" }), {
        status: res.statusCode,
        route: req.route?.path,
      });
    span.end("response_completed", {
      status: res.statusCode,
      route: req.route?.path,
      outcome: res.statusCode >= 400 ? "http_error" : "success",
    });
  });
  res.once("close", () => {
    if (!res.writableFinished) {
      span.error(Object.assign(Error(), { code: "ECONNRESET" }));
      span.end("canceled");
    }
  });
  span.run(() => {
    span.event("processing_started");
    next();
  });
}
export function telemetry_error_handler(error, req, res, next) {
  req.telemetrySpan?.error(error);
  next(error);
}
