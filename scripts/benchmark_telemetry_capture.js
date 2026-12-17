// Isolated CPU diagnostic; not the representative acceptance workload.
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { begin_activity } from "@fracto/sdk/utils/TelemetryContext.js";
const result = [];
for (let round = 0; round < 5; round++)
  for (const mode of round % 2
    ? ["prepared", "generic"]
    : ["generic", "prepared"]) {
    const runtime = start_service_telemetry("fracto-root", {
      observation: { active: true },
      env: {
        FRACTO_TELEMETRY_ENABLED: "true",
        FRACTO_TELEMETRY_DEPLOYMENT_ID: "capture-test",
        FRACTO_TELEMETRY_TOKEN: "a".repeat(64),
      },
      disk: {
        async call(op) {
          if (op === "stats") return { expiredBatches: 0 };
          if (op === "pending_many") return null;
        },
        async close() {},
      },
    });
    if (mode === "generic") runtime.activity_emitter = undefined;
    try {
      const cpu = process.cpuUsage(),
        start = performance.now();
      for (let chunk = 0; chunk < 40; chunk++) {
        for (let i = 0; i < 50; i++) {
          const span = begin_activity("http.server", {
            method: "POST",
            type: "request_lifecycle",
          });
          span.event("request_body_completed");
          span.event("processing_started");
          span.event("processing_completed");
          span.event("response_started", { status: 200 });
          span.end("response_completed", { status: 200 });
        }
        await runtime.flush();
      }
      const usage = process.cpuUsage(cpu);
      if (runtime.state.droppedTotal) throw Error("Diagnostic overflow");
      result.push({
        round,
        mode,
        events: 12000,
        elapsedMs: performance.now() - start,
        cpuMs: (usage.user + usage.system) / 1000,
      });
    } finally {
      await runtime.close();
    }
  }
console.log(JSON.stringify(result));
