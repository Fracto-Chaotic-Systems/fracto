// Explicit benchmark instrumentation. Never called by normal service startup.
import { Session } from "node:inspector";
import fs from "node:fs/promises";
import path from "node:path";
export function telemetry_load_profile(directory, disk) {
  let session;
  let cpu;
  let allocations = false;
  const post = (method) =>
    new Promise((resolve, reject) =>
      session.post(method, (error, result) =>
        error ? reject(error) : resolve(result),
      ),
    );
  return {
    async start() {
      if (process.env.FRACTO_TELEMETRY_LOAD_PROFILE !== "true") return;
      session = new Session();
      session.connect();
      await post("Profiler.enable");
      await post("Profiler.start");
      allocations = process.env.FRACTO_TELEMETRY_LOAD_ALLOCATIONS === "true";
      if (allocations) {
        await post("HeapProfiler.enable");
        await new Promise((resolve, reject) =>
          session.post(
            "HeapProfiler.startSampling",
            {
              samplingInterval: 32768,
              includeObjectsCollectedByMajorGC: true,
              includeObjectsCollectedByMinorGC: true,
            },
            (error) => (error ? reject(error) : resolve()),
          ),
        );
      }
      await disk?.call("profile_start");
      cpu = process.threadCpuUsage?.();
    },
    async stop() {
      if (!session) return;
      const { profile } = await post("Profiler.stop");
      if (cpu) profile.threadCpuUsage = process.threadCpuUsage(cpu);
      const heap = allocations
        ? (await post("HeapProfiler.stopSampling")).profile
        : null;
      session.disconnect();
      session = null;
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(
        path.join(directory, "main.cpuprofile"),
        JSON.stringify(profile),
      );
      if (heap)
        await fs.writeFile(
          path.join(directory, "allocation.heapprofile"),
          JSON.stringify(heap),
        );
      await disk?.call("profile_stop", {
        filename: path.join(directory, "storage.cpuprofile"),
      });
    },
  };
}
