// Explicit benchmark client process. Never imported by application startup.
import { once } from "node:events";
import { randomUUID } from "node:crypto";
if (process.argv[2] !== "--serve-fixture" || !process.send)
  throw Error("Explicit fixture IPC required");
const base = new URL(process.argv[3]),
  count = Number(process.argv[4]);
if (
  base.protocol !== "http:" ||
  base.hostname !== "127.0.0.1" ||
  !base.port ||
  ![1, 3].includes(count)
)
  throw Error("Private loopback fixture only");
const sockets = [],
  timers = [],
  requests = new Set(),
  abort = new AbortController();
let stopped = false,
  failures = 0,
  receivedFrames = 0;
const before = process.cpuUsage();
async function stop() {
  if (stopped) return;
  stopped = true;
  abort.abort();
  timers.forEach(clearInterval);
  sockets.forEach((s) => s.close());
  await Promise.allSettled([...requests]);
  process.send?.({
    clients: count,
    failures,
    receivedFrames,
    clientCpu: process.cpuUsage(before),
  });
  setTimeout(() => process.exit(0), 100).unref();
}
process.on("message", (message) => {
  if (message === "stop") void stop();
});
process.on("disconnect", () => {
  void stop();
});
try {
  for (let i = 0; i < count; i++) {
    const viewerId = randomUUID();
    const socket = new WebSocket(
      new URL(`/ws/telemetry?viewerId=${viewerId}`, base).href.replace(
        "http:",
        "ws:",
      ),
    );
    sockets.push(socket);
    socket.addEventListener("message", (e) => {
      JSON.parse(e.data);
      receivedFrames++;
    });
    socket.addEventListener("error", () => {
      if (!stopped) failures++;
    });
    await once(socket, "open");
    let busy = false;
    const read = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const r = await fetch(new URL("/api/telemetry/v1/activities", base), {
          signal: abort.signal,
          headers: { "X-Fracto-Telemetry-Viewer": viewerId },
        });
        if (!r.ok) failures++;
        else await r.json();
      } catch {
        if (!stopped) failures++;
      } finally {
        busy = false;
      }
    };
    const run = () => {
      const job = read();
      requests.add(job);
      job.finally(() => requests.delete(job));
    };
    run();
    timers.push(setInterval(run, 5000));
  }
  process.send({ ready: true });
} catch {
  process.send({ failed: true });
  await stop();
}
