import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { telemetry_middleware } from "@fracto/sdk/utils/TelemetryHttp.js";
import { trace_activity } from "@fracto/sdk/utils/TelemetryContext.js";
import { uuid } from "@fracto/sdk/utils/TelemetryContract.js";
import { create_window_reader_v3 } from "@fracto/sdk/terrain/Window.js";
import { build_terrain_geometry_v3 } from "@fracto/sdk/terrain/GeometryV3.js";
const workload = process.argv[3] || "light";
if (!["light", "mesh"].includes(workload))
  throw Error("Workload must be light or mesh");
const tile =
  workload === "mesh"
    ? Array.from({ length: 256 }, (_, x) =>
        Array.from({ length: 256 }, (_, y) =>
          (x + y) % 17 ? [x - y, 1 + x * y] : null,
        ),
      )
    : null;
const window = tile && await create_window_reader_v3({
  source_generation: "benchmark", has: code => code === "010", read_tile: () => tile,
})("010");
const directory = path.resolve("logs/telemetry/benchmark", uuid());
await fs.mkdir(directory, { recursive: true });
const env = {
  FRACTO_TELEMETRY_ENABLED: "true",
  FRACTO_TELEMETRY_DEPLOYMENT_ID: "benchmark-local",
  FRACTO_TELEMETRY_TOKEN: "d".repeat(64),
  FRACTO_TELEMETRY_DIRECTORY: directory,
};
const collector = create_telemetry_collector({
  env,
  authorize: async () => false,
});
collector.register("fracto-root", env.FRACTO_TELEMETRY_TOKEN);
const collectorApp = express();
collectorApp.use(collector.router);
const collectorServer = collectorApp.listen(0, "127.0.0.1");
await once(collectorServer, "listening");
const results = [];
const rounds = Number(process.argv[2] || 3);
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 10)
  throw Error("Benchmark rounds must be 1..10");
const modes = ["disabled", "enabled", "collector_down"];
for (let round = 0; round < rounds; round++) {
  for (const mode of [
    ...modes.slice(round % 3),
    ...modes.slice(0, round % 3),
  ]) {
    const runtime = start_service_telemetry("fracto-root", {
      env: {
        ...env,
        FRACTO_TELEMETRY_DIRECTORY: path.join(directory, `${round}-${mode}`),
        FRACTO_TELEMETRY_ENABLED: mode === "disabled" ? "false" : "true",
        FRACTO_TELEMETRY_COLLECTOR_URL:
          mode === "collector_down"
            ? "http://127.0.0.1:1"
            : `http://127.0.0.1:${collectorServer.address().port}`,
      },
    });
    const app = express();
    app.use(telemetry_middleware);
    app.get("/work", async (_req, res) => {
      await trace_activity("tile.lookup", async () => {
        await trace_activity(
          "tile.disk",
          () => new Promise((r) => setTimeout(r, 5)),
        );
        trace_activity("mesh.build", () => {
          if (tile) return build_terrain_geometry_v3(window);
          const end = performance.now() + 5;
          while (performance.now() < end) {
            Math.sqrt(12345);
          }
        });
        await trace_activity(
          "mesh.commit",
          () => new Promise((r) => setTimeout(r, 5)),
        );
      });
      res.json({ ok: true });
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = `http://127.0.0.1:${server.address().port}/work`;
    for (let i = 0; i < 10; i++) await (await fetch(url)).arrayBuffer();
    const samples = [],
      started = performance.now();
    const cpuStarted = process.cpuUsage(),
      memoryStarted = process.memoryUsage.rss();
    for (let i = 0; i < 80; i++) {
      const t = performance.now();
      await (await fetch(url)).arrayBuffer();
      samples.push(performance.now() - t);
      await new Promise((r) => setTimeout(r, 10));
    }
    const elapsed = performance.now() - started;
    const cpu = process.cpuUsage(cpuStarted);
    samples.sort((a, b) => a - b);
    results.push({
      mode,
      round: round + 1,
      requests: 80,
      elapsedMs: elapsed,
      requestsPerSecond: 80000 / elapsed,
      p50Ms: samples[40],
      p95Ms: samples[76],
      cpuMsPerRequest: (cpu.user + cpu.system) / 1000 / 80,
      rssDeltaBytes: process.memoryUsage.rss() - memoryStarted,
      emitter: runtime.state || null,
    });
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await runtime.close();
  }
}
await collector.close();
collectorServer.closeAllConnections();
await new Promise((r) => collectorServer.close(r));
const report = {
  node: process.version,
  platform: process.platform,
  workload: `synthetic 5ms read + ${workload === "mesh" ? "SDK 256x256 terrain build" : "5ms CPU"} + 5ms commit; serial paced requests; rotated case order; exploratory, not production acceptance`,
  results,
};
await fs.writeFile(
  path.join(directory, "results.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
