/** Optional private configuration adapter, preloaded by the supervisor.
 * No public listener, persistence, service imports, or implicit live handlers.
 */
import http from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { isMainThread } from "node:worker_threads";
import { CONFIGURATION_MARKER, configuration_descriptor, redact_configuration,
  validate_configuration_value } from "./ServerConfiguration.js";

const handlers = new Map();
let inventory = () => ({});
export function register_configuration_inventory(read) { inventory = read; }
export function register_configuration_handler(name, handler) {
  if (typeof handler?.apply !== "function" || typeof handler?.read !== "function")
    throw Error("A live configuration handler must apply and read its effective value");
  handlers.set(name, handler);
}

export function start_configuration_runtime({ env = process.env, host = "127.0.0.1" } = {}) {
  const token = env.FRACTO_CONFIG_RUNTIME_TOKEN;
  if (!token) return null;
  const instance_id = randomUUID();
  const server = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const supplied = Buffer.from(req.headers["x-fracto-config-runtime"] || "");
    const expected = Buffer.from(token);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.writeHead(403).end('{"error":"forbidden"}'); return;
    }
    try {
      if (req.method !== "POST") throw Error("invalid_request");
      let size = 0, body = "";
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 131072) throw Error("request_too_large");
        body += chunk;
      }
      const input = JSON.parse(body || "{}");
      if (req.url === "/snapshot") {
        res.end(JSON.stringify({ protocol: 1, instance_id, values: { ...redact_configuration(env), ...await inventory() }, live: [...handlers.keys()] }));
        return;
      }
      if (req.url !== "/apply" || input.instance_id !== instance_id || !handlers.has(input.name)) throw Error("live_application_unavailable");
      const handler = handlers.get(input.name);
      const value = input.value;
      if (validate_configuration_value(configuration_descriptor(input.name), value)) throw Error("invalid_value");
      await handler.apply(value);
      if ((await handler.read()) !== value) throw Error("application_not_acknowledged");
      res.end(JSON.stringify({ protocol: 1, instance_id, applied: true, name: input.name }));
    } catch {
      // Never expose an exception which could contain a submitted credential.
      res.writeHead(409).end('{"error":"live_application_failed"}');
    }
  });
  server.maxRequestsPerSocket = 100;
  server.requestTimeout = 5000;
  server.listen(0, host, () => {
    process.stdout.write(CONFIGURATION_MARKER + JSON.stringify({ port: server.address().port, instance_id }) + "\n");
  });
  server.unref();
  return server;
}

// A regular SDK import (including tests/tools), or a worker inheriting Node's
// preload arguments, must not create another service adapter or announcement.
const supervised_preload = process.execArgv.some((arg, index, args) =>
  (arg === "--import" && args[index + 1] === "@fracto/sdk/utils/ConfigurationRuntime.js") ||
  arg === "--import=@fracto/sdk/utils/ConfigurationRuntime.js");
if (isMainThread && supervised_preload && process.env.FRACTO_CONFIG_SERVICE_ID &&
    process.env.FRACTO_CONFIG_RUNTIME_TOKEN) start_configuration_runtime();
