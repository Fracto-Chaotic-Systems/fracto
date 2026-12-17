import { Agent, request } from "node:http";

/** Private loopback batch delivery. One in-flight request; never touches payloads. */
export class TelemetryTransport {
  constructor({ collector, token, timeout = 2000 }) {
    this.url = new URL("/internal/telemetry/v1/batch-groups", collector);
    this.token = token;
    this.timeout = timeout;
    this.agent = new Agent({
      keepAlive: true,
      maxSockets: 1,
      maxFreeSockets: 1,
    });
    this.closed = false;
    this.busy = false;
  }
  send(body) {
    if (this.closed || this.busy || typeof body !== "string")
      return Promise.reject(Error("telemetry_transport_unavailable"));
    this.busy = true;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.busy = false;
        error ? reject(error) : resolve(result);
      };
      const req = request(this.url, {
        method: "POST",
        agent: this.agent,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "x-fracto-telemetry-token": this.token,
        },
      });
      const timer = setTimeout(() => {
        req.destroy(Error("telemetry_transport_timeout"));
      }, this.timeout);
      timer.unref();
      req.on("error", () => finish(Error("telemetry_transport_failed")));
      req.on("response", (response) => {
        const chunks = [];
        let bytes = 0;
        response.on("error", () => finish(Error("telemetry_transport_failed")));
        response.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > 8192) {
            req.destroy();
            response.destroy();
            finish(Error("telemetry_ack_bound"));
          } else chunks.push(chunk);
        });
        response.on("end", () => {
          if (settled) return;
          try {
            const ok = response.statusCode >= 200 && response.statusCode < 300;
            const ack = ok
              ? JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"))
              : null;
            finish(null, { ok, json: async () => ack });
          } catch {
            finish(Error("telemetry_ack_invalid"));
          }
        });
        response.on("close", () => {
          if (!response.complete) finish(Error("telemetry_ack_incomplete"));
        });
      });
      req.end(body);
    });
  }
  close() {
    this.closed = true;
    this.agent.destroy();
  }
}
