import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import {
  begin_activity,
  trace_activity,
} from "@fracto/sdk/utils/TelemetryContext.js";
import { uuid } from "@fracto/sdk/utils/TelemetryContract.js";
const until = async (fn) => {
  const end = Date.now() + 6000;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  assert.ok(fn());
};

test(
  "real viewer demand gates capture; three slots withstand concurrent admission and window changes",
  { timeout: 20000 },
  async () => {
    const env = {
      FRACTO_TELEMETRY_ENABLED: "true",
      FRACTO_TELEMETRY_DEPLOYMENT_ID: "demand-test",
      FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
    };
    const collector = create_telemetry_collector({
      env,
      authorize: async () => {
        await new Promise((r) => setTimeout(r, 5));
        return true;
      },
    });
    collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
    const app = express();
    app.use(collector.router);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    collector.attach(server);
    const base = `http://127.0.0.1:${server.address().port}`,
      sockets = [];
    const connect = async (id) => {
      const socket = new WebSocket(
        base.replace("http:", "ws:") + `/ws/telemetry?viewerId=${id}`,
      );
      sockets.push(socket);
      await once(socket, "open");
      return socket;
    };
    const runtime = start_service_telemetry("fracto-root", {
      env: { ...env, FRACTO_TELEMETRY_COLLECTOR_URL: base },
    });
    try {
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(runtime.enabled, false);
      assert.equal(begin_activity("idle").context, null);
      assert.equal(collector.snapshot().counters.accepted, 0);
      assert.equal(
        (await fetch(base + "/api/telemetry/v1/snapshot")).status,
        429,
      );
      const preflight = await fetch(base + "/api/telemetry/v1/snapshot", {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3006",
          "Access-Control-Request-Headers": "x-fracto-telemetry-viewer",
        },
      });
      assert.equal(preflight.status, 204);
      assert.match(
        preflight.headers.get("access-control-allow-headers"),
        /X-Fracto-Telemetry-Viewer/,
      );
      assert.equal(collector.snapshot().counters.accepted, 0);
      const ids = [uuid(), uuid(), uuid()];
      await Promise.all(ids.map(connect));
      await until(
        () =>
          runtime.enabled &&
          collector.snapshot().observation.ready.length === 1,
      );
      const initial = runtime.observationId;
      const fourth = new WebSocket(
        base.replace("http:", "ws:") + `/ws/telemetry?viewerId=${uuid()}`,
      );
      sockets.push(fourth);
      await new Promise((r) =>
        fourth.addEventListener("error", r, { once: true }),
      );
      assert.equal(collector.snapshot().observation.clients, 3);
      assert.equal(
        (
          await fetch(base + "/api/telemetry/v1/snapshot", {
            headers: { "x-fracto-telemetry-viewer": ids[0] },
          })
        ).status,
        200,
      );
      const parent = begin_activity("http.server", {
        phase: "request_received",
      });
      await assert.rejects(
        parent.run(() =>
          trace_activity("tile.source", async () => {
            throw Object.assign(Error("private"), { code: "ENOENT" });
          }),
        ),
      );
      parent.end("response_completed");
      await runtime.flush();
      const trace = await (
        await fetch(
          base + `/api/telemetry/v1/traces/${parent.context.traceId}`,
          { headers: { "x-fracto-telemetry-viewer": ids[0] } },
        )
      ).json();
      assert.equal(trace.status, "complete");
      assert.ok(trace.errorCount);
      assert.ok(
        trace.events.every(
          (e) =>
            e.observationId === initial && Number.isSafeInteger(e.timestamp),
        ),
      );
      await connect(ids[0]);
      assert.equal(runtime.observationId, initial);
      assert.equal(collector.snapshot().observation.clients, 3);
      const unfinished = begin_activity("long.activity");
      await runtime.flush();
      for (const socket of sockets) socket.close();
      await until(
        () =>
          !runtime.enabled && collector.snapshot().observation.clients === 0,
      );
      assert.equal(
        Atomics.load(new Int32Array(runtime.workerObservation.signal), 0),
        0,
      );
      const before = collector.snapshot().counters.accepted;
      unfinished.end();
      assert.equal(begin_activity("after_stop").context, null);
      await runtime.flush();
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(collector.snapshot().counters.accepted, before);
      const nextId = uuid();
      await connect(nextId);
      await until(() => runtime.enabled);
      assert.notEqual(runtime.observationId, initial);
      const old = await (
        await fetch(
          base + `/api/telemetry/v1/traces/${unfinished.context.traceId}`,
          { headers: { "x-fracto-telemetry-viewer": nextId } },
        )
      ).json();
      assert.equal(old.status, "incomplete");
      const child = begin_activity("continued", {}, unfinished.context);
      assert.notEqual(child.context.traceId, unfinished.context.traceId);
      child.end();
      assert.equal(collector.snapshot().recording.retentionSeconds, 60);
    } finally {
      for (const socket of sockets) socket.close();
      await runtime.close();
      await collector.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  },
);

test(
  "control stream expiry fails closed without extending buffered leases",
  { timeout: 6000 },
  async () => {
    let controller;
    const states = [];
    const { watch_telemetry_demand } =
      await import("@fracto/sdk/utils/TelemetryDemand.js");
    const id = uuid(),
      expiresAt = Date.now() + 120;
    const stop = watch_telemetry_demand({
      collector: "http://127.0.0.1:1",
      token: "t".repeat(64),
      fetcher: async (url) =>
        String(url).includes("demand-ready")
          ? new Response(null, { status: 204 })
          : new Response(
              new ReadableStream({
                start(c) {
                  controller = c;
                },
              }),
            ),
      update: (state) => states.push(state),
    });
    try {
      await until(() => controller);
      const send = () =>
        controller.enqueue(
          new TextEncoder().encode(
            JSON.stringify({ id, active: true, expiresAt }) + "\n",
          ),
        );
      send();
      await until(() => states.some((s) => s.active));
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(states.at(-1).active, false);
      send();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(states.at(-1).active, false);
      assert.ok(states.at(-1).interrupted);
    } finally {
      stop();
      controller.close();
    }
  },
);
