// Offline storage diagnostic; acceptance still uses the complete service load.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { TelemetryDisk } from "@fracto/sdk/utils/TelemetryDisk.js";
const root = path.resolve("logs/telemetry/storage-profile", randomUUID());
await fs.mkdir(root, { recursive: true });
const results = [];
const modes = ["DELETE", "PERSIST", "WAL_PREVIOUS_GUARD", "WAL"];
for (let round = 0; round < 3; round++)
  for (const journalMode of [...modes.slice(round), ...modes.slice(0, round)]) {
    for (const collector of [false, true]) {
      if (collector && journalMode === "WAL_PREVIOUS_GUARD") continue;
      const disk = new TelemetryDisk({
        filename: path.join(
          root,
          `${round}-${journalMode}-${collector}.sqlite`,
        ),
        collector,
        journalMode: journalMode.startsWith("WAL") ? "WAL" : journalMode,
        walCheckpointGuardBytes:
          journalMode === "WAL_PREVIOUS_GUARD" ? 2 * 1024 ** 2 : undefined,
        maxBytes: (collector && journalMode === "WAL" ? 512 : 64) * 1024 ** 2,
      });
      try {
        await disk.call("stats");
        const batches = Array.from({ length: 60 }, (_, i) => ({
          schemaVersion: 1,
          batchId: randomUUID(),
          events: Array.from({ length: 99 }, (_, j) => ({
            schemaVersion: 1,
            id: randomUUID(),
            nodeId: "storage-test/fracto-root",
            instanceId: "a".repeat(8) + "-aaaa-aaaa-aaaa-" + "a".repeat(12),
            sequence: i * 99 + j + 1,
            timestamp: Date.now(),
            type: "activity",
            traceId: (i + 1).toString(16).padStart(32, "0"),
            spanId: (j + 1).toString(16).padStart(16, "0"),
            parentSpanId: null,
            spanSequence: 1,
            actionId: randomUUID(),
            stageId: "tile.disk",
            phase: "started",
            root: true,
          })),
        }));
        // Data construction is excluded from the measured durable transaction path.
        const prepared = batches.map((batch) =>
          collector
            ? {
                batchId: batch.batchId,
                records: batch.events.map((event) => ({
                  id: event.id,
                  traceId: event.traceId,
                  spanId: event.spanId,
                  instanceId: event.instanceId,
                  sequence: event.sequence,
                  timestamp: event.timestamp,
                  type: event.type,
                  body: JSON.stringify(event),
                })),
              }
            : { batchId: batch.batchId, body: JSON.stringify(batch) },
        );
        const started = performance.now(),
          cpu = process.cpuUsage();
        let prior = [];
        for (let i = 0; i < prepared.length; i += 3) {
          const group = prepared.slice(i, i + 3);
          await disk.call(collector ? "ingest_many" : "append_many", {
            batches: group,
            acknowledged: prior,
          });
          prior = group.map((b) => b.batchId);
        }
        const elapsedMs = performance.now() - started,
          usage = process.cpuUsage(cpu);
        const row = {
          round,
          journalMode,
          collector,
          elapsedMs,
          cpuMs: (usage.user + usage.system) / 1000,
          transactions: 20,
          stats: await disk.call("stats"),
        };
        results.push(row);
        console.log(JSON.stringify(row));
      } finally {
        await disk.close();
      }
    }
  }
await fs.writeFile(
  path.join(root, "results.json"),
  JSON.stringify(results, null, 2),
);
console.log(JSON.stringify({ report: root }));
