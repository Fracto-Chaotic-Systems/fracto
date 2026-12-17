import { createHash } from "node:crypto";
import {
  valid_trace,
  valid_uuid,
} from "@fracto/sdk/utils/TelemetryContract.js";
function frame(payload, opcode = 1) {
  const data = Buffer.from(payload);
  const header = Buffer.alloc(data.length < 126 ? 2 : 4);
  header[0] = 0x80 | opcode;
  header[1] = data.length < 126 ? data.length : 126;
  if (data.length >= 126) header.writeUInt16BE(data.length, 2);
  return Buffer.concat([header, data]);
}
/** Read-only RFC6455 stream. Clients may send only bounded control frames. */
export function attach_telemetry_stream(
  server,
  { authorize, snapshot, topology, subscribe, observation, origins = [] },
) {
  const sockets = new Set();
  let upgrades = 0;
  const reset = setInterval(() => {
    upgrades = 0;
  }, 1000);
  reset.unref();
  const upgrade = async (req, socket, head) => {
    if (req.url?.split("?")[0] !== "/ws/telemetry") return;
    const traceId = new URL(req.url, "http://localhost").searchParams.get(
      "traceId",
    );
    if (traceId && !valid_trace(traceId))
      return socket.end(
        "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n",
      );
    const deny = (status) =>
      socket.end(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`);
    if (++upgrades > 20) return deny(429);
    if (req.headers.origin && !origins.includes(req.headers.origin))
      return deny(403);
    if (!(await authorize(req))) return deny(403);
    if (socket.destroyed) return;
    if (
      req.headers["sec-websocket-version"] !== "13" ||
      !/^[A-Za-z0-9+/]{22}==$/.test(req.headers["sec-websocket-key"] || "") ||
      head.length
    )
      return deny(400);
    const viewerId = new URL(req.url, "http://localhost").searchParams.get(
      "viewerId",
    );
    if (!valid_uuid(viewerId)) return deny(400);
    if (!observation.acquire(viewerId, socket)) return deny(429);
    const accept = createHash("sha1")
      .update(
        req.headers["sec-websocket-key"] +
          "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      )
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    sockets.add(socket);
    socket.setTimeout(30000, () => socket.destroy());
    const send = (value) => {
      const body = JSON.stringify(value);
      if (
        Buffer.byteLength(body) > 60000 ||
        socket.writableLength > 256 * 1024
      ) {
        socket.destroy();
        return;
      }
      socket.write(frame(body));
    };
    send({ type: "topology", topology: topology() });
    const initial = snapshot();
    for (
      let offset = 0;
      offset < Math.max(1, initial.latest.length);
      offset += 40
    )
      send({
        type: "snapshot",
        ...initial,
        latest: initial.latest.slice(offset, offset + 40),
        part: offset / 40,
        final: offset + 40 >= initial.latest.length,
      });
    const demandStop = observation.subscribe(() =>
      send({ type: "observation", observation: snapshot().observation }),
    );
    let pending = [],
      bytes = 0;
    const unsubscribe = subscribe((event) => {
      if (
        traceId
          ? event.traceId !== traceId
          : !["health", "activity_summary", "gap"].includes(event.type)
      )
        return;
      const n = Buffer.byteLength(JSON.stringify(event));
      if (bytes + n > 60000) {
        socket.destroy();
        return;
      }
      pending.push(event);
      bytes += n;
    });
    const timer = setInterval(() => {
      if (pending.length) {
        send({ type: "events", events: pending });
        pending = [];
        bytes = 0;
      }
    }, 100);
    timer.unref();
    const ping = setInterval(() => {
      if (!socket.destroyed) socket.write(frame("", 9));
    }, 10000);
    ping.unref();
    const reauth = setInterval(() => {
      void authorize(req)
        .then((ok) => {
          if (!ok) socket.destroy();
        })
        .catch(() => socket.destroy());
    }, 30000);
    reauth.unref();
    let buffer = Buffer.alloc(0);
    socket.on("data", (data) => {
      buffer = Buffer.concat([buffer, data]);
      if (buffer.length > 1024) return socket.destroy();
      while (buffer.length >= 2) {
        const opcode = buffer[0] & 15,
          n = buffer[1] & 127;
        if (
          !(buffer[0] & 128) ||
          !(buffer[1] & 128) ||
          buffer[0] & 0x70 ||
          n > 125 ||
          ![8, 9, 10].includes(opcode)
        )
          return socket.destroy();
        if (buffer.length < n + 6) return;
        const payload = Buffer.from(buffer.subarray(6, n + 6));
        for (let i = 0; i < n; i++) payload[i] ^= buffer[2 + (i % 4)];
        buffer = buffer.subarray(n + 6);
        if (opcode === 8) return socket.end(frame(payload, 8));
        if (opcode === 9) socket.write(frame(payload, 10));
      }
    });
    socket.once("close", () => {
      clearInterval(timer);
      clearInterval(ping);
      clearInterval(reauth);
      unsubscribe();
      demandStop();
      sockets.delete(socket);
      observation.release(viewerId, socket);
    });
    socket.on("error", () => socket.destroy());
  };
  const safeUpgrade = (...args) => {
    void upgrade(...args).catch(() => args[1].destroy());
  };
  server.on("upgrade", safeUpgrade);
  return () => {
    clearInterval(reset);
    server.off("upgrade", safeUpgrade);
    for (const socket of sockets) socket.destroy();
  };
}
