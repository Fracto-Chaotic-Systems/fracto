// Isolated capture/serialization diagnostic, never a performance acceptance gate.
import assert from "node:assert/strict";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { begin_activity } from "@fracto/sdk/utils/TelemetryContext.js";
for (let round = 0; round < 7; round++) {
  let received = 0;
  const runtime = start_service_telemetry("fracto-root", {
    observation: { active: true },
    env: {
      FRACTO_TELEMETRY_ENABLED: "true",
      FRACTO_TELEMETRY_DEPLOYMENT_ID: "capture-diagnostic",
      FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
    },
    fetch: async (_url, init) => {
      const group = JSON.parse(init.body);
      received += group.batches.reduce(
        (n, b) =>
          n +
          b.events.filter(
            (e) => e.type !== "health" && e.type !== "activity_summary",
          ).length,
        0,
      );
      return {
        ok: true,
        json: async () => ({
          durable: false,
          batchIds: group.batches.map((b) => b.batchId),
        }),
      };
    },
  });
  const cpu = process.cpuUsage(),
    started = performance.now();
  try {
    for (let i = 0; i < 2000; i++) {
      const span = begin_activity("http.server", {
        type: "request_lifecycle",
        phase: "request_received",
        method: "POST",
        route: "/api/diagnostic",
        source: "capture-diagnostic/fracto-root",
        target: "external/ec2-tile-source",
      });
      span.run(() => {
        span.event("processing_started");
        const tile = begin_activity("tile.disk", { bytes: 8192 });
        tile.end();
      });
      span.end("response_completed", { status: 200, responseBytes: 8192 });
      if (i % 25 === 24) await runtime.flush();
    }
    await runtime.flush();
    const usage = process.cpuUsage(cpu);
    assert.equal(received, 10000);
    assert.equal(runtime.state.droppedTotal, 0);
    assert.equal(runtime.state.sendFailures, 0);
    console.log(
      JSON.stringify({
        round,
        events: received,
        elapsedMs: performance.now() - started,
        cpuMs: (usage.user + usage.system) / 1000,
      }),
    );
  } finally {
    await runtime.close();
  }
}
