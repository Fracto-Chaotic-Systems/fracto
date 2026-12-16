import { spawn, execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import readline from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SERVICE_FIXTURE_DEFAULTS = Object.freeze({
  startup_timeout_ms: 60000,
  request_timeout_ms: 120000,
  shutdown_timeout_ms: 5000,
});
const deadline = (value) => {
  if (!Number.isInteger(value) || value < 1 || value > 300000)
    throw new TypeError(
      "Fixture deadlines must be integers from 1 to 300000 milliseconds",
    );
  return value;
};

/** Launch an owner-declared test executable. Limits bound the harness, not production APIs. */
export async function launch_service_fixture(
  entry,
  options = {},
  test,
  limits = {},
) {
  const timeouts = Object.fromEntries(
    Object.entries(SERVICE_FIXTURE_DEFAULTS).map(([name, value]) => [
      name,
      deadline(limits[name] ?? value),
    ]),
  );
  const signal = limits.signal ?? test?.signal;
  if (signal?.aborted)
    throw Object.assign(Error("Fixture launch aborted"), {
      code: "fixture_aborted",
    });
  const filename = entry instanceof URL ? fileURLToPath(entry) : entry;
  const label = path.basename(filename);
  const token = randomBytes(24).toString("hex");
  // Nested fixtures inherit the outer fixture's group. It owns the whole tree.
  const group =
    process.platform !== "win32" && !process.env.FRACTO_TEST_FIXTURE_TOKEN;
  const child = spawn(process.execPath, [filename, "--serve-fixture"], {
    windowsHide: true,
    detached: group,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      FRACTO_TEST_FIXTURE_TOKEN: token,
      FRACTO_TEST_FIXTURE_OPTIONS: JSON.stringify(options),
    },
  });
  let stderr = "",
    closed = false,
    base,
    closing;
  const running = () =>
    !closed && child.exitCode === null && child.signalCode === null;
  const kill = (force) => {
    if (!child.pid) return;
    if (process.platform === "win32") {
      if (running())
        execFile(
          "taskkill.exe",
          ["/pid", String(child.pid), "/t", "/f"],
          { windowsHide: true, timeout: timeouts.shutdown_timeout_ms },
          () => {
            if (running()) {
              try {
                child.kill("SIGKILL");
              } catch {}
            }
          },
        );
    } else {
      try {
        process.kill(
          group ? -child.pid : child.pid,
          force ? "SIGKILL" : "SIGTERM",
        );
      } catch (error) {
        if (error.code !== "ESRCH") {
          try {
            child.kill("SIGKILL");
          } catch {}
        }
      }
    }
  };
  const stop_child = () => {
    if (!running()) return;
    if (process.platform === "win32") {
      try {
        execFileSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore",
          timeout: timeouts.shutdown_timeout_ms,
        });
      } catch {}
    } else kill(true);
  };
  const stopped = new Promise((resolve) =>
    child.once("close", () => {
      closed = true;
      process.removeListener("exit", stop_child);
      signal?.removeEventListener("abort", abort);
      if (group) kill(true);
      resolve();
    }),
  );
  child.on("error", () => {}); // Startup reports spawn errors; cleanup must never emit an unhandled error.
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-8192);
  });
  process.once("exit", stop_child);
  const close = () => {
    if (closing) return closing;
    closing = (async () => {
      if (closed) return;
      const timer = setTimeout(() => kill(true), timeouts.shutdown_timeout_ms);
      timer.unref();
      try {
        if (running() && base) {
          try {
            const response = await fetch(base + "/__fixture/shutdown", {
              method: "POST",
              headers: { "X-Fixture-Token": token },
              signal: AbortSignal.timeout(
                Math.min(1000, timeouts.shutdown_timeout_ms),
              ),
            });
            if (!response.ok) kill(false);
            // A shutdown acknowledgement is sufficient; closing the server can
            // interrupt its response body while nested owners are being reaped.
            void response.body?.cancel().catch(() => {});
          } catch {
            if (running()) kill(false);
          }
        } else kill(false);
        await stopped;
      } finally {
        clearTimeout(timer);
      }
    })();
    return closing;
  };
  function abort() {
    void close();
  }
  signal?.addEventListener("abort", abort, { once: true });
  test?.after(close);
  try {
    base = await new Promise((resolve, reject) => {
      const error = (message, code) =>
        Object.assign(
          Error(message + " (" + label + ")" + (stderr ? ": " + stderr : "")),
          { code, fixture_pid: child.pid },
        );
      let settled = false;
      const timer = setTimeout(
        () =>
          finish(
            error(
              "Fixture startup timed out after " +
                timeouts.startup_timeout_ms +
                "ms",
              "fixture_startup_timeout",
            ),
          ),
        timeouts.startup_timeout_ms,
      );
      const lines = readline.createInterface({ input: child.stdout });
      const exited = () =>
        finish(
          error(
            "Fixture exited before readiness (code=" +
              child.exitCode +
              ", signal=" +
              child.signalCode +
              ")",
            "fixture_startup_exit",
          ),
        );
      const failed = () =>
        finish(error("Fixture could not start", "fixture_startup_error"));
      const cancelled = () =>
        finish(error("Fixture startup aborted", "fixture_aborted"));
      child.once("close", exited);
      child.once("error", failed);
      signal?.addEventListener("abort", cancelled, { once: true });
      lines.on("line", (line) => {
        if (!line.startsWith("@@fixture ")) return;
        try {
          const ready = JSON.parse(line.slice(10));
          const url = new URL(ready.url);
          if (
            url.protocol !== "http:" ||
            !["127.0.0.1", "[::1]"].includes(url.hostname) ||
            !url.port ||
            url.username ||
            url.password ||
            url.pathname !== "/" ||
            url.search ||
            url.hash
          )
            throw Error();
          finish(null, url.origin);
        } catch {
          finish(
            error(
              "Invalid fixture readiness response",
              "fixture_startup_invalid",
            ),
          );
        }
      });
      // Closing the reader after readiness still drains stdout to avoid blocking a noisy fixture.
      const finish = (reason, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        lines.close();
        child.stdout.resume();
        child.removeListener("close", exited);
        child.removeListener("error", failed);
        signal?.removeEventListener("abort", cancelled);
        if (reason) reject(reason);
        else resolve(value);
      };
    });
  } catch (error) {
    await close();
    throw error;
  }
  const timeout_error = (operation, timeout_ms, cause) =>
    Object.assign(
      Error(
        'Fixture request "' +
          operation +
          '" timed out after ' +
          timeout_ms +
          "ms",
        { cause },
      ),
      { code: "fixture_request_timeout" },
    );
  const request = async (
    operation,
    body = {},
    { timeout_ms = timeouts.request_timeout_ms } = {},
  ) => {
    deadline(timeout_ms);
    const timeout = AbortSignal.timeout(timeout_ms);
    const request_signal = signal
      ? AbortSignal.any([signal, timeout])
      : timeout;
    try {
      const response = await fetch(
        base + "/__fixture/" + encodeURIComponent(operation),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Fixture-Token": token,
          },
          body: JSON.stringify(body),
          signal: request_signal,
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw Object.assign(Error(data.error), {
          status: response.status,
          code: data.error,
        });
      return data;
    } catch (error) {
      if (timeout.aborted) throw timeout_error(operation, timeout_ms, error);
      if (signal?.aborted)
        throw Object.assign(
          Error('Fixture request "' + operation + '" aborted'),
          { code: "fixture_request_aborted" },
        );
      throw error;
    }
  };
  const sync = (
    operation,
    body = {},
    { timeout_ms = timeouts.request_timeout_ms } = {},
  ) => {
    deadline(timeout_ms);
    const code =
      'try{const r=await fetch(process.argv[1],{method:"POST",headers:{"Content-Type":"application/json","X-Fixture-Token":process.argv[2]},body:process.argv[3],signal:AbortSignal.timeout(Number(process.argv[4]))});process.stdout.write(JSON.stringify({status:r.status,data:await r.json()}));}catch(e){process.stdout.write(JSON.stringify({failed:true,timeout:e.name==="TimeoutError"||e.name==="AbortError"}));}';
    let result;
    try {
      result = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            code,
            base + "/__fixture/" + encodeURIComponent(operation),
            token,
            JSON.stringify(body),
            String(timeout_ms),
          ],
          {
            encoding: "utf8",
            windowsHide: true,
            timeout: timeout_ms + timeouts.startup_timeout_ms,
          },
        ),
      );
    } catch (error) {
      if (error.code === "ETIMEDOUT")
        throw timeout_error(operation, timeout_ms);
      throw Object.assign(
        Error('Fixture synchronous request "' + operation + '" failed'),
        { code: "fixture_request_failed" },
      );
    }
    if (result.timeout) throw timeout_error(operation, timeout_ms);
    if (result.failed)
      throw Object.assign(Error("Fixture synchronous request failed"), {
        code: "fixture_request_failed",
      });
    if (result.status >= 400)
      throw Object.assign(Error(result.data.error), {
        status: result.status,
        code: result.data.error,
      });
    return result.data;
  };
  return {
    base,
    close,
    request,
    sync,
    pid: child.pid,
    timeouts: Object.freeze(timeouts),
  };
}

/** Owner fixtures call this only behind their explicit CLI flag, never in production. */
export async function serve_fixture(
  app,
  express,
  handlers = {},
  lifecycle = {},
) {
  if (
    !process.argv.includes("--serve-fixture") ||
    !process.env.FRACTO_TEST_FIXTURE_TOKEN
  )
    throw Error("Fixture executable requires explicit test invocation");
  const authorize = (req, res, next) =>
    req.get("X-Fixture-Token") === process.env.FRACTO_TEST_FIXTURE_TOKEN
      ? next()
      : res.sendStatus(403);
  let closing;
  const shutdown = () => {
    if (closing) return closing;
    closing = (async () => {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await lifecycle.close?.();
      process.exit(0);
    })().catch(() => process.exit(1));
    return closing;
  };
  app.post("/__fixture/shutdown", authorize, (req, res) => {
    res.status(202).json({ closing: true });
    setImmediate(() => {
      void shutdown();
    });
  });
  app.post(
    "/__fixture/:operation",
    authorize,
    express.json({ limit: "8mb" }),
    async (req, res) => {
      const operation = handlers[req.params.operation];
      if (!operation)
        return res.status(404).json({ error: "unknown_fixture_operation" });
      try {
        res.json((await operation(req.body)) ?? {});
      } catch (error) {
        res
          .status(error.status || 400)
          .json({ error: error.code || error.message });
      }
    },
  );
  const server = app.listen(0, "127.0.0.1", () =>
    console.log(
      "@@fixture " +
        JSON.stringify({ url: "http://127.0.0.1:" + server.address().port }),
    ),
  );
  process.on("SIGTERM", () => {
    void shutdown();
  });
  return server;
}
