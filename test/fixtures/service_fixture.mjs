import express from "express";
import { spawn } from "node:child_process";
import { serve_fixture } from "@fracto/sdk/testing/ServiceFixture.js";

if (process.argv.includes("--serve-fixture")) {
  const options = JSON.parse(process.env.FRACTO_TEST_FIXTURE_OPTIONS || "{}");
  if (options.startup_delay_ms)
    await new Promise((resolve) =>
      setTimeout(resolve, options.startup_delay_ms),
    );
  const child = options.nested_child
    ? spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        stdio: "ignore",
        windowsHide: true,
      })
    : null;
  const app = express();
  if (options.ignore_shutdown)
    app.post("/__fixture/shutdown", (req, res) => {
      if (req.get("X-Fixture-Token") !== process.env.FRACTO_TEST_FIXTURE_TOKEN)
        res.sendStatus(403);
    });
  await serve_fixture(
    app,
    express,
    {
      pids() {
        return { parent: process.pid, child: child?.pid ?? null };
      },
      async delayed() {
        await new Promise((resolve) =>
          setTimeout(resolve, options.request_delay_ms ?? 250),
        );
        return { complete: true };
      },
    },
    {
      close: async () => {
        if (child && child.exitCode === null && child.signalCode === null) {
          const stopped = new Promise((resolve) =>
            child.once("close", resolve),
          );
          child.kill("SIGTERM");
          await stopped;
        }
      },
    },
  );
  if (options.ignore_shutdown) {
    process.removeAllListeners("SIGTERM");
    process.on("SIGTERM", () => {});
  }
}
