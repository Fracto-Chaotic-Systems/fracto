import { Worker } from "node:worker_threads";
/** All SQLite and fsync work belongs to the worker; bound RPC admission. */
export class TelemetryDisk {
  constructor(options) {
    this.pending = new Map();
    this.sequence = 0;
    this.closed = false;
    this.worker = new Worker(
      new URL("./TelemetryDiskWorker.js", import.meta.url),
      { workerData: options, execArgv: [] },
    );
    this.worker.on("message", ({ id, result, error }) => {
      const item = this.pending.get(id);
      if (!item) return;
      this.pending.delete(id);
      error ? item.reject(Error(error)) : item.resolve(result);
      if (!this.pending.size) this.worker.unref();
    });
    const fail = () => {
      this.closed = true;
      for (const p of this.pending.values())
        p.reject(Error("telemetry_storage_unavailable"));
      this.pending.clear();
    };
    this.worker.on("error", fail);
    this.worker.on("exit", fail);
    this.worker.unref();
  }
  call(operation, data = {}) {
    if (this.closed || this.pending.size >= 32)
      return Promise.reject(Error("telemetry_storage_overloaded"));
    const id = ++this.sequence;
    this.worker.ref();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, operation, data });
    });
  }
  async close() {
    if (!this.closed) {
      await this.call("close").catch(() => {});
      this.closed = true;
      await this.worker.terminate();
    }
  }
}
