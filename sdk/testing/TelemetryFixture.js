// Executable isolated service fixture; no consumer implementation imports.
import express from "express";
import { start_service_telemetry } from "../utils/TelemetryRuntime.js";
import { telemetry_middleware } from "../utils/TelemetryHttp.js";
import { trace_activity } from "../utils/TelemetryContext.js";
import { telemetry_fetch } from "../utils/TelemetryFetch.js";
const runtime = start_service_telemetry(
  process.env.FRACTO_TELEMETRY_SERVICE_ID,
  { observation: { active: true, id: "11111111-1111-4111-8111-111111111111" } },
);
const app = express();
app.use(telemetry_middleware);
app.get("/work", async (req, res) => {
  try {
    await trace_activity("tile.lookup", async () => {
      await trace_activity("tile.source", async () => {
        await new Promise((r) => setTimeout(r, Number(req.query.delay) || 10));
        if (req.query.fail)
          throw Object.assign(Error("secret payload must not escape"), {
            code: "ENOENT",
          });
      });
      await trace_activity("mesh.build", () => Promise.resolve());
      await trace_activity("mesh.commit", () => Promise.resolve());
    });
    res.json({
      traceId: req.telemetrySpan.context.traceId,
      actionId: req.telemetrySpan.context.actionId,
    });
  } catch {
    res.status(500).json({ traceId: req.telemetrySpan.context.traceId });
  }
});
app.get("/call", async (req, res) => {
  const port = Number(req.query.port);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
    return res.sendStatus(400);
  process.env.FRACTO_DATA_PORT = String(port);
  try {
    const response = await telemetry_fetch(
      `http://127.0.0.1:${port}/work?fail=1`,
    );
    const nested = await response.json();
    res.json({
      traceId: req.telemetrySpan.context.traceId,
      nestedTraceId: nested.traceId,
    });
  } catch {
    res.sendStatus(502);
  }
});
app.get("/stream", (_req, res) => {
  res.write("first");
  setTimeout(() => res.end("second"), 100);
});
const server = app.listen(0, "127.0.0.1", () =>
  console.log(JSON.stringify({ port: server.address().port })),
);
process.on("message", async (value) => {
  if (value === "flush") {
    for (let i = 0; i < 120; i++) {
      await runtime.flush();
      if (!(await runtime.disk.call("stats")).batches) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    process.send?.({
      state: runtime.state,
      stats: await runtime.disk.call("stats"),
    });
  }
  if (value === "close") {
    server.closeAllConnections();
    server.close();
    await runtime.close();
    process.exit(0);
  }
});
