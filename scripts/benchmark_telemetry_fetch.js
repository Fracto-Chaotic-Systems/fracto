// Isolated streaming transport diagnostic; never an acceptance substitute.
import http from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { create_telemetry_fetch } from "@fracto/sdk/utils/TelemetryFetch.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";

const bytes = 8 * 1024 ** 2,
  chunk = Buffer.alloc(64 * 1024, 120);
const server = http.createServer(async (_req, res) => {
  res.writeHead(200, { "content-length": bytes });
  for (let written = 0; written < bytes; written += chunk.length)
    if (!res.write(chunk)) await once(res, "drain");
  res.end();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/payload`;
const output = [];
try {
  for (let round = 0; round < 5; round++)
    for (const enabled of round % 2 ? [true, false] : [false, true]) {
      const saved = [];
      const runtime = start_service_telemetry("fracto-root", { observation:{active:true},
        env: {
          FRACTO_TELEMETRY_ENABLED: String(enabled),
          FRACTO_TELEMETRY_DEPLOYMENT_ID: "transport-diagnostic",
          FRACTO_TELEMETRY_TOKEN: "t".repeat(64),
        },
        disk: {
          async call(op, data) {
            if (op === "stats") return { expiredBatches: 0 };
            if (op === "pending_many") return null;
            if (op === "append_many")
              saved.push(
                ...data.batches.flatMap((b) => JSON.parse(b.body).events),
              );
          },
          async close() {},
        },
      });
      try {
        const fetcher = create_telemetry_fetch(fetch),
          samples = [];
        const cpu = process.cpuUsage(),
          started = performance.now();
        for (let i = 0; i < 8; i++) {
          const t = performance.now(),
            response = await fetcher(url);
          let received = 0;
          for await (const chunk of response.body) received += chunk.byteLength;
          assert.equal(received, bytes);
          samples.push(performance.now() - t);
        }
        const usage = process.cpuUsage(cpu),
          elapsedMs = performance.now() - started;
        await runtime.flush();
        if (enabled) {
          assert.equal(
            saved.filter((e) => e.phase === "response_completed").length,
            8,
          );
          assert.ok(
            saved
              .filter((e) => e.phase === "response_completed")
              .every(
                (e) =>
                  e.responseBytes === bytes && e.byteMeasurement === "observed",
              ),
          );
          assert.equal(runtime.state.droppedTotal, 0);
        }
        const row = {
          round,
          enabled,
          bytes: bytes * 8,
          elapsedMs,
          cpuMs: (usage.user + usage.system) / 1000,
          maxRequestMs: Math.max(...samples),
          records: saved.length,
        };
        output.push(row);
        console.log(JSON.stringify(row));
      } finally {
        await runtime.close();
      }
    }
} finally {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
