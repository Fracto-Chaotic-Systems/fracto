/** Bounded serialized retry batches; no worker, filesystem, or event rewriting. */
export class TelemetryMemoryQueue {
  constructor({ maxBytes = 4 * 1024 ** 2, maxBatches = 256 } = {}) {
    this.maxBytes = maxBytes;
    this.maxBatches = maxBatches;
    this.batches = new Map();
    this.bytes = 0;
    this.expiredBatches = 0;
    this.expiredEvents = 0;
    this.closed = false;
  }
  async call(operation, data = {}) {
    if (this.closed) throw Error("telemetry_memory_closed");
    const remove = (id) => {
      const batch = this.batches.get(id);
      if (batch) {
        this.bytes -= batch.bytes;
        this.batches.delete(id);
      }
    };
    if (operation === "append_many") {
      if (data.batches.length > 4 || (data.acknowledged?.length || 0) > 4)
        throw Error("telemetry_transaction_bound");
      for (const id of data.acknowledged || []) remove(id);
      for (const batch of data.batches) {
        if (this.batches.has(batch.batchId)) continue;
        const bytes = Buffer.byteLength(batch.body);
        if (
          bytes > 65536 ||
          bytes > this.maxBytes ||
          !Number.isInteger(batch.eventCount) ||
          batch.eventCount < 1 ||
          batch.eventCount > 100
        )
          throw Error("telemetry_batch_bound");
        while (
          this.bytes + bytes > this.maxBytes ||
          this.batches.size >= this.maxBatches
        ) {
          const [id, old] = this.batches.entries().next().value;
          this.expiredBatches++;
          this.expiredEvents += old.eventCount;
          remove(id);
        }
        this.batches.set(batch.batchId, {
          body: batch.body,
          eventCount: batch.eventCount,
          bytes,
        });
        this.bytes += bytes;
      }
      return {
        expiredEvents: this.expiredEvents,
        expiredBatches: this.expiredBatches,
      };
    }
    if (operation === "pending")
      return this.batches.values().next().value?.body || null;
    if (operation === "profile_start" || operation === "profile_stop")
      return false;
    if (operation === "pending_many") {
      const excluded = new Set(data.acknowledged || []),
        selected = [];
      let bytes = 0;
      for (const [id, batch] of this.batches) {
        if (excluded.has(id)) continue;
        if (selected.length === 4 || bytes + batch.bytes > 245760) break;
        selected.push({ id, body: batch.body });
        bytes += batch.bytes;
      }
      if (!selected.length) return null;
      const bodies = Object.freeze(selected.map((b) => b.body));
      return {
        batchIds: selected.map((b) => b.id),
        batchBodies: bodies.every((body) => typeof body === "string")
          ? bodies
          : undefined,
        // Keep the string interface for diagnostics/older consumers, but only
        // build it if requested. Runtime transport consumes batchBodies instead.
        get batchesJson() {
          return "[" + bodies.join(",") + "]";
        },
      };
    }
    if (operation === "stats")
      return {
        recording: "memory",
        bytes: this.bytes,
        batches: this.batches.size,
        expiredBatches: this.expiredBatches,
        expiredEvents: this.expiredEvents,
      };
    throw Error("telemetry_memory_operation");
  }
  reset() {
    this.batches.clear();
    this.bytes = 0;
  }
  async close() {
    this.closed = true;
    this.batches.clear();
    this.bytes = 0;
  }
}
