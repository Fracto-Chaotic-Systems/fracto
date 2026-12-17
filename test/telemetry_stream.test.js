import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import express from "express";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import {
  begin_activity,
  trace_activity,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { uuid } from "@fracto/sdk/utils/TelemetryContract.js";
test(
  "authorized read-only WS delivers intermediate stages; denied writes and malformed context remain isolated",
  { timeout: 30000 },
  async () => {
    const directory = path.resolve("logs/telemetry/tests", uuid());
    await fs.mkdir(directory, { recursive: true });
    const env = {
      FRACTO_TELEMETRY_ENABLED: "true",
      FRACTO_TELEMETRY_DEPLOYMENT_ID: "stream-test",
      FRACTO_TELEMETRY_DIRECTORY: directory,
      FRACTO_TELEMETRY_TOKEN: "b".repeat(64),
    };
    let allowed = false;
    const collector = create_telemetry_collector({
      env,
      authorize: async () => allowed,
    });
    collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
    const app = express();
    app.use(collector.router);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    collector.attach(server);
    const base = `http://127.0.0.1:${server.address().port}`;
    const runtime = start_service_telemetry("fracto-root", {
      env: { ...env, FRACTO_TELEMETRY_COLLECTOR_URL: base },
    });
    let socket;
    try {
      const denied = new WebSocket(
        base.replace("http:", "ws:") + "/ws/telemetry",
      );
      await new Promise((resolve) =>
        denied.addEventListener("error", resolve, { once: true }),
      );
      allowed = true;
      const viewerId = uuid();
      socket = new WebSocket(
        base.replace("http:", "ws:") + `/ws/telemetry?viewerId=${viewerId}`,
      );
      const frames = [];
      socket.addEventListener("message", (event) =>
        frames.push(JSON.parse(event.data)),
      );
      await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
      const readyAt = Date.now() + 5000;
      while (!runtime.enabled && Date.now() < readyAt)
        await new Promise((r) => setTimeout(r, 10));
      assert.ok(runtime.enabled);
      const span = begin_activity("origin");
      socket = new WebSocket(
        base.replace("http:", "ws:") +
          `/ws/telemetry?viewerId=${viewerId}&traceId=${span.context.traceId}`,
      );
      socket.addEventListener("message", (event) =>
        frames.push(JSON.parse(event.data)),
      );
      await once(socket, "open");
      span.run(() => {
        const child = begin_activity("tile.fetch");
        child.event("request_issued");
        child.end();
      });
      await runtime.flush();
      const deadline = Date.now() + 5000;
      while (
        Date.now() < deadline &&
        !frames.some(
          (f) =>
            f.type === "events" &&
            f.events.some((e) => e.phase === "request_issued"),
        )
      ) {
        await runtime.flush();
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(
        frames.some(
          (f) =>
            f.type === "events" &&
            f.events.some((e) => e.phase === "request_issued"),
        ),
      );
      assert.ok(
        !frames.some(
          (f) =>
            f.type === "events" &&
            f.events.some(
              (e) => e.spanId === span.context.spanId && e.terminal,
            ),
        ),
      );
      span.end();
      await runtime.flush();
      const malformed = await fetch(`${base}/internal/telemetry/v1/batches`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-fracto-telemetry-token": env.FRACTO_TELEMETRY_TOKEN,
        },
        body: JSON.stringify({
          schemaVersion: 1,
          batchId: uuid(),
          events: [{ token: "must-not-persist" }],
        }),
      });
      assert.equal(malformed.status, 400);
      socket.send(JSON.stringify({ type: "forged_event" }));
      await new Promise((resolve) =>
        socket.addEventListener("close", resolve, { once: true }),
      );
    } finally {
      socket?.close();
      await runtime.close();
      await collector.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  },
);
