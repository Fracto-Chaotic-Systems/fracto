import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { trace_activity } from "@fracto/sdk/utils/TelemetryContext.js";
// Never use a live service credential: run a dedicated collector fixture/namespace.
const target = process.argv[2];
const count = Number(process.argv[3] || 10);
const env = process.env;
if (
  !target ||
  !env.FRACTO_TELEMETRY_DEPLOYMENT_ID?.startsWith("simulation-") ||
  !Number.isSafeInteger(count) ||
  count < 1 ||
  count > 1000
)
  throw Error(
    "Usage: simulation deployment + private token, simulate-telemetry.js <explicit-loopback-collector> [1..1000]",
  );
const runtime = start_service_telemetry("fracto-tiles-server", {
  env: {
    ...env,
    FRACTO_TELEMETRY_ENABLED: "true",
    FRACTO_TELEMETRY_COLLECTOR_URL: target,
  },
});
if (!runtime.enabled)
  throw Error("Simulator requires isolated scoped credentials");
try {
  for (let i = 0; i < count; i++) {
    await trace_activity("simulation.action", async () => {
      try {
        await trace_activity("tile.lookup", async () => {
          await trace_activity(
            i % 3 ? "tile.memory" : "tile.fetch",
            () => new Promise((resolve) => setTimeout(resolve, 20)),
          );
          await trace_activity("mesh.build", async () => {
            if (i % 7 === 6)
              throw Object.assign(Error(), { code: "MESH_CAPACITY" });
          });
          await trace_activity("mesh.commit", async () => {});
          await trace_activity("mesh.share", async () => {}, {
            target: "external/mesh-peer-1",
            direction: "outbound",
          });
        });
      } catch {
        /* Failed child trace is retained; next finite action continues. */
      }
    });
    await runtime.flush();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
} finally {
  await runtime.close();
}
