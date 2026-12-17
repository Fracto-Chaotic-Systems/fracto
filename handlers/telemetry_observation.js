import { uuid } from "@fracto/sdk/utils/TelemetryContract.js";

/** Server-owned viewing demand. HTTP readers cannot acquire viewing slots. */
export function telemetry_observation() {
  const viewers = new Map(),
    controls = new Map(),
    ready = new Set();
  let id = uuid(),
    changedAt = Date.now(),
    revision = 0,
    closed = false;
  const listeners = new Set();
  const state = () => ({
    id,
    active: viewers.size > 0,
    clients: viewers.size,
    limit: 3,
    changedAt,
    revision,
    ready: [...ready],
  });
  const notify = () => {
    for (const fn of listeners) fn();
  };
  function changed() {
    revision++;
    changedAt = Date.now();
    if (viewers.size === 1) id = uuid();
    ready.clear();
    notify();
  }
  return {
    state,
    canRead: (viewerId) => viewers.has(viewerId),
    acquire(viewerId, socket) {
      if (closed || (!viewers.has(viewerId) && viewers.size >= 3)) return false;
      const wasActive = viewers.size > 0,
        old = viewers.get(viewerId);
      viewers.set(viewerId, socket);
      if (!wasActive) changed();
      else notify();
      old?.destroy();
      return true;
    },
    release(viewerId, socket) {
      if (viewers.get(viewerId) !== socket) return;
      viewers.delete(viewerId);
      if (!viewers.size) changed();
      else notify();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    acknowledge(service, session) {
      if (!viewers.size || session !== id || !controls.has(service))
        return false;
      if (!ready.has(service)) {
        ready.add(service);
        notify();
      }
      return true;
    },
    control(service, req, res) {
      if (closed) return res.sendStatus(503);
      controls.get(service)?.();
      let finished = false,
        timer;
      res.set({
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      });
      const stop = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        listeners.delete(write);
        if (controls.get(service) === stop) {
          controls.delete(service);
          ready.delete(service);
          notify();
        }
        res.end();
      };
      const write = () => {
        if (finished) return;
        if (res.destroyed || res.writableLength > 4096) return stop();
        clearTimeout(timer);
        res.write(
          JSON.stringify({ ...state(), expiresAt: Date.now() + 2500 }) + "\n",
        );
        timer = setTimeout(write, viewers.size ? 1000 : 20000);
        timer.unref();
      };
      controls.set(service, stop);
      listeners.add(write);
      res.once("close", stop);
      write();
    },
    close() {
      closed = true;
      for (const s of viewers.values()) s.destroy();
      viewers.clear();
      notify();
      for (const send of controls.values()) send();
      controls.clear();
      listeners.clear();
    },
  };
}
