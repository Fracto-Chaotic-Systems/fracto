import { parentPort, workerData } from "node:worker_threads";
import {
  set_telemetry_runtime,
  trace_activity,
} from "../utils/TelemetryContext.js";
import FractoTileCache from "../FractoTileCache.js";
import { cache_terrain_plan } from "./Cache.js";

let request_id = 0;
const waiting = new Map();
parentPort.on("message", (message) => {
  const response = message.inventory_response;
  if (!response) return;
  const request = waiting.get(response.id);
  if (!request) return;
  waiting.delete(response.id);
  if (response.error)
    request.reject(
      Object.assign(new Error("Mesh inventory update failed"), {
        code: response.code,
      }),
    );
  else request.resolve(response.value);
});
const inventory_request = (action, short_code, evidence = {}) =>
  new Promise((resolve, reject) => {
    const id = ++request_id;
    waiting.set(id, { resolve, reject });
    parentPort.postMessage({
      inventory_request: { id, action, short_code, ...evidence },
    });
  });

if (workerData.telemetryContext) {
  const gate = workerData.telemetryObservation;
  const signal = gate && new Int32Array(gate.signal);
  const observing = () =>
    !gate ||
    (Atomics.load(signal, 0) === gate.generation &&
      ((Atomics.load(signal, 1) - Date.now()) | 0) > 0);
  set_telemetry_runtime({
    get enabled() {
      return observing();
    },
    observationId:
      gate?.observationId || workerData.telemetryContext.observationId,
    errors: new WeakMap(),
    open() {},
    finish() {},
    emit: (event) => {
      if (observing()) parentPort.postMessage({ telemetryEvent: event });
    },
  });
}
try {
  const result = await trace_activity(
    "mesh.worker",
    () =>
      cache_terrain_plan({
        ...workerData,
        read_tile: async (short_code) => {
          try {
            return await FractoTileCache.get_tile(short_code);
          } finally {
            if (workerData.windowed) FractoTileCache.release_tile(short_code);
          }
        },
        on_progress: (progress) => parentPort.postMessage({ progress }),
        ...(workerData.windowed
          ? {
              window_context: (code) => inventory_request("window", code),
              commit_window: (code, evidence) =>
                inventory_request("commit", code, evidence),
            }
          : workerData.maintain_inventory
            ? { before_write: (code) => inventory_request("begin", code) }
            : {}),
        after_tile: async (code, evidence) => {
          if (!workerData.windowed) FractoTileCache.release_tile(code);
          if (workerData.maintain_inventory && !workerData.windowed)
            await inventory_request("observe", code, evidence);
        },
      }),
    {},
    workerData.telemetryContext,
  );
  parentPort.postMessage({ result });
} catch (error) {
  parentPort.postMessage({ error: error.message, code: error.code });
}
