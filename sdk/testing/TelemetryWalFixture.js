// Private IPC fixture for a real process crash without SQLite shutdown handlers.
import { TelemetryDisk } from "../utils/TelemetryDisk.js";
if (!process.argv.includes("--serve-fixture") || !process.send)
  throw Error("Explicit IPC fixture required");
const {
  filename,
  collector = false,
  maxBytes = collector ? 512 * 1024 ** 2 : 32 * 1024 ** 2,
} = JSON.parse(process.env.FRACTO_TEST_FIXTURE_OPTIONS || "{}");
const disk = new TelemetryDisk({
  filename,
  maxBytes,
  collector,
  journalMode: "WAL",
});
process.on("message", async (message) => {
  try {
    if (message.operation !== "commit") throw Error();
    await disk.call(collector ? "ingest_many" : "append_many", {
      batches: message.batches,
    });
    process.send({ committed: true, stats: await disk.call("stats") });
  } catch {
    process.send({ failed: true });
  }
});
