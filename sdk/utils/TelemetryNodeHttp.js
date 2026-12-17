import http from "node:http";
import https from "node:https";
import { outbound_span, context_headers } from "./TelemetryHttp.js";
import { telemetry_runtime } from "./TelemetryContext.js";
function wrap(module, protocol) {
  const transport = Object.create(module);
  transport.request = (...args) => {
    let url;
    try {
      const first = args[0];
      url =
        typeof first === "string" || first instanceof URL
          ? new URL(first)
          : new URL(
              `${first.protocol || protocol}//${first.hostname || first.host || "localhost"}:${first.port || (protocol === "https:" ? 443 : 80)}${first.path || "/"}`,
            );
    } catch {
      return module.request(...args);
    }
    const options =
      typeof args[0] === "object" && !(args[0] instanceof URL)
        ? args[0]
        : typeof args[1] === "object"
          ? args[1]
          : {};
    const span = outbound_span(url, options.method || "GET");
    if (!span) return module.request(...args);
    let request;
    try {
      request = span.run(() => module.request(...args));
      for (const [key, value] of Object.entries(context_headers(span, url)))
        request.setHeader(key, value);
    } catch (error) {
      span.error(error);
      span.end("failed");
      throw error;
    }
    request.once("error", (error) => {
      span.error(error);
      span.end("failed");
    });
    request.once("response", (response) => {
      const raw = response.headers["content-length"];
      const fields = {
        status: response.statusCode,
        responseBytes: /^\d+$/.test(raw || "") ? Number(raw) : null,
        byteMeasurement: raw ? "declared" : "unknown",
      };
      span.event("response_headers_received", fields);
      response.once("end", () => {
        if (response.statusCode >= 400)
          span.error(Error(), {
            code: "http_error",
            status: response.statusCode,
          });
        span.end("response_completed", fields);
      });
      response.once("error", (error) => {
        span.error(error);
        span.end("failed", fields);
      });
      response.once("close", () => {
        if (!response.complete) span.end("canceled", fields);
      });
    });
    return request;
  };
  transport.get = (...args) => {
    if (!telemetry_runtime()?.enabled) return module.get(...args);
    const req = transport.request(...args);
    req.end();
    return req;
  };
  return transport;
}
export const telemetry_http = wrap(http, "http:");
export const telemetry_https = wrap(https, "https:");
