import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { uuid } from "@fracto/sdk/utils/TelemetryContract.js";

test(
  "viewer reads share serialized results and admit at most two uncached scans",
  { timeout: 10000 },
  async () => {
    const calls = [];
    let notify;
    const disk = {
      call(operation) {
        assert.equal(operation, "activities");
        return new Promise((resolve) => {
          calls.push(resolve);
          notify?.();
        });
      },
      async close() {},
    };
    const collector = create_telemetry_collector({
      observing: () => true,
      disk,
      env: { FRACTO_TELEMETRY_DEPLOYMENT_ID: "read-test" },
      authorize: async () => true,
    });
    const app = express();
    app.use(collector.router);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}/api/telemetry/v1/activities`;
    const result = { events: [], scanned: 0, next: null };
    const waitForCalls = async (n) => {
      while (calls.length < n)
        await new Promise((resolve) => {
          notify = resolve;
        });
    };
    try {
      const identical = Array.from({ length: 8 }, () => fetch(base));
      await waitForCalls(1);
      calls[0](result);
      for (const response of await Promise.all(identical))
        assert.deepEqual(await response.json(), result);
      assert.equal(calls.length, 1);
      const distinct = [101, 102].map((cursor) =>
        fetch(base + `?cursor=${cursor}`),
      );
      await waitForCalls(3);
      assert.equal((await fetch(base + "?cursor=103")).status, 429);
      calls[1](result);
      calls[2](result);
      await Promise.all(distinct);
    } finally {
      calls.forEach((resolve) => resolve(result));
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await collector.close();
    }
  },
);

test("authorized bounded journal pages preserve filtered events and exact causal records without capture indexes", async () => {
  const dir = path.resolve("logs/telemetry/tests", uuid());
  let allowed = false;
  const collector = create_telemetry_collector({
    observing: () => true,
    env: {
      FRACTO_TELEMETRY_DEPLOYMENT_ID: "ui-test",
      FRACTO_TELEMETRY_DIRECTORY: dir,
      FRACTO_UI_ORIGIN: "http://localhost:3106",
    },
    authorize: async () => allowed,
  });
  const app = express();
  app.use(collector.router);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/telemetry/v1/activities`;
  try {
    const traceId = "a".repeat(32),
      actionId = uuid(),
      instanceId = uuid();
    const events = Array.from({ length: 600 }, (_, i) => ({
      schemaVersion: 1,
      id: uuid(),
      traceId,
      actionId,
      instanceId,
      nodeId: "ui-test/fracto-tiles-server",
      stageId: i < 4 ? "tile.fetch" : "mesh.build",
      timestamp: Date.now() - 5000 + i,
      type: i === 1 ? "error" : "request_lifecycle",
      spanId: "b".repeat(16),
      spanSequence: i + 1,
      sequence: i + 1,
      phase: i === 1 ? "failed" : "started",
      target: "external/ec2-tile-source",
    }));
    await collector.disk.call("ingest_many", {
      batches: Array.from({ length: 6 }, (_, i) => ({
        batchId: uuid(),
        events: events.slice(i * 100, (i + 1) * 100),
      })),
    });
    assert.equal((await fetch(base)).status, 403);
    allowed = true;
    const first = await fetch(base + "?stages=tile.fetch", {
      headers: { Origin: "http://localhost:3106" },
    });
    assert.equal(
      first.headers.get("access-control-allow-origin"),
      "http://localhost:3106",
    );
    const empty = await first.json();
    assert.equal(empty.events.length, 0);
    assert.equal(empty.scanned, 512);
    assert.ok(empty.next);
    const last = await (
      await fetch(base + `?stages=tile.fetch&cursor=${empty.next}`)
    ).json();
    assert.equal(last.events.length, 4);
    assert.equal(last.next, null);
    assert.equal(last.events.at(-1).timestamp, events[0].timestamp);
    assert.equal(last.events[0].actionId, actionId);
    const errors = await (
      await fetch(base + `?cursor=${empty.next}&errorsOnly=true`)
    ).json();
    assert.equal(errors.events.length, 1);
    assert.equal(errors.events[0].id, events[1].id);
    const recent = await (await fetch(base)).json();
    assert.equal(recent.events.length, 50);
    assert.ok(recent.next);
    const next = await (await fetch(base + `?cursor=${recent.next}`)).json();
    assert.equal(
      new Set([...recent.events, ...next.events].map((e) => e.id)).size,
      100,
    );
    for (const query of [
      "cursor=-1",
      "stages=bad%20stage",
      "nodeId=other/server",
      "errorsOnly=no",
      "stages[]=tile.fetch",
    ]) {
      assert.equal((await fetch(base + "?" + query)).status, 400);
    }
    // Read-only lookup creates no new maintained index or mutates retained rows.
    assert.equal((await collector.disk.call("stats")).events, events.length);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await collector.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
