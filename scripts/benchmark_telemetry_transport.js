// Isolated delivery diagnostic; never an application performance acceptance gate.
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { TelemetryTransport } from "@fracto/sdk/utils/TelemetryTransport.js";
const token = "t".repeat(64),
  batchIds = ["unchanged"];
const body = JSON.stringify({
  schemaVersion: 1,
  batches: [
    {
      batchId: batchIds[0],
      events: Array.from({ length: 100 }, (_, i) => ({
        id: i,
        timestamp: 1700000000123,
        traceId: "a".repeat(32),
        spanId: "b".repeat(16),
        phase: "request_received",
        metadata: "é".repeat(100),
      })),
    },
  ],
});
let requests = 0;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString("utf8"), body);
  requests++;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ batchIds, durable: false }));
}).listen(0, "127.0.0.1");
await once(server, "listening");
const collector = `http://127.0.0.1:${server.address().port}`;
const transport = new TelemetryTransport({ collector, token });
async function run(mode, count) {
  const cpu = process.cpuUsage(),
    start = performance.now();
  for (let i = 0; i < count; i++) {
    const response =
      mode === "callback"
        ? await transport.send(body)
        : await fetch(`${collector}/internal/telemetry/v1/batch-groups`, {
            method: "POST",
            body,
            headers: {
              "content-type": "application/json",
              "x-fracto-telemetry-token": token,
            },
            signal: AbortSignal.timeout(2000),
          });
    assert.equal(response.ok, true);
    assert.deepEqual(await response.json(), { batchIds, durable: false });
  }
  const elapsedMs = performance.now() - start,
    usage = process.cpuUsage(cpu);
  return {
    mode,
    count,
    bodyBytes: Buffer.byteLength(body),
    elapsedMs,
    cpuMs: (usage.user + usage.system) / 1000,
  };
}
try {
  for (const mode of ["fetch", "callback"]) await run(mode, 30);
  for (let round = 0; round < 5; round++)
    for (const mode of round % 2
      ? ["callback", "fetch"]
      : ["fetch", "callback"])
      console.log(JSON.stringify({ round, ...(await run(mode, 200)) }));
  assert.equal(requests, 2060);
} finally {
  transport.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
