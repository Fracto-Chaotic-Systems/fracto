// Orchestrates declared service fixtures; domain implementation stays in its owner.
import "./configure_environment.js";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { launch_service_fixture } from "@fracto/sdk/testing/ServiceFixture.js";
import { tile_index_paths } from "@fracto/sdk/FractoTilePaths.js";
import { create_telemetry_collector } from "../handlers/telemetry.js";
import { telemetry_load_profile } from "@fracto/sdk/testing/TelemetryLoadProfile.js";

const root = path.resolve("logs/telemetry/representative", randomUUID());
await fs.mkdir(root, { recursive: true });
async function fixture_executable(service) {
  const directory = path.resolve("servers", service);
  const manifest = JSON.parse(
    await fs.readFile(path.join(directory, "package.json"), "utf8"),
  );
  const entry = manifest.fracto?.commands?.telemetry_load_fixture;
  if (typeof entry !== "string")
    throw Error("Missing declared telemetry load fixture");
  const executable = path.resolve(directory, entry);
  if (!executable.startsWith(directory + path.sep))
    throw Error("Invalid fixture path");
  return executable;
}
const adminExecutable = await fixture_executable("fracto-admin-server"),
  tilesExecutable = await fixture_executable("fracto-tiles-server");
const count = Number(process.argv[3] || 32),
  rounds = Number(process.argv[2] || 3);
const agedSpool = process.argv[4] === "aged";
const viewers = Number(process.env.FRACTO_TELEMETRY_BENCH_VIEWERS || 3);
if (![1, 3].includes(viewers)) throw Error("Viewer count must be 1 or 3");
if (process.argv[4] && !agedSpool)
  throw Error("Optional scenario must be aged");
if (
  !Number.isSafeInteger(count) ||
  count < 8 ||
  count > 128 ||
  !Number.isSafeInteger(rounds) ||
  rounds < 1 ||
  rounds > 10
)
  throw Error("Usage: rounds(1..10) tiles(8..128)");
const index = tile_index_paths().source;
const packet = (await fs.readdir(index)).find((n) => n.includes("level_12_"));
const codes = JSON.parse(await fs.readFile(path.join(index, packet), "utf8"))
  .columns.flatMap((c) => c.tiles.map((t) => t.short_code))
  .slice(0, count);
const token = randomBytes(32).toString("hex"),
  tilesToken = randomBytes(32).toString("hex"),
  context = randomBytes(32).toString("hex");
process.env.FRACTO_INTERNAL_SERVICE_TOKEN = randomBytes(32).toString("hex");
const env = {
  FRACTO_TELEMETRY_ENABLED: "true",
  FRACTO_TELEMETRY_RECORDING:
    process.env.FRACTO_TELEMETRY_RECORDING || "memory",
  FRACTO_TELEMETRY_DEPLOYMENT_ID: "benchmark-local",
  FRACTO_TELEMETRY_DIRECTORY: path.join(root, "collector"),
  FRACTO_TELEMETRY_TOKEN: token,
  FRACTO_TELEMETRY_CONTEXT_TOKEN: context,
};
if (agedSpool && env.FRACTO_TELEMETRY_RECORDING !== "durable")
  throw Error("Aged disk-spool validation requires durable recording");
const collector = create_telemetry_collector({
  env,
  authorize: async () => true,
});
collector.register("fracto-admin-server", token);
collector.register("fracto-tiles-server", tilesToken);
const app = express();
let ingestionUnavailable = false;
// Restore ingestion at the same address without restarting memory-only emitters.
// Reader sockets remain available, exercising fan-out alongside collector outage.
app.use((req, res, next) => {
  if (ingestionUnavailable && /\/internal\/telemetry\/v1\/batch/.test(req.path))
    return res.status(503).set("Retry-After", "1").end();
  next();
});
app.use(collector.router);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
collector.attach(server);
const viewerBase = `http://127.0.0.1:${server.address().port}`;
async function attach_viewers(count) {
  if (!count)
    return async () => ({ clients: 0, receivedFrames: 0, failures: 0 });
  const child = fork(
    new URL("./telemetry_viewer_load.js", import.meta.url),
    ["--serve-fixture", viewerBase, String(count)],
    { execArgv: [], stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  const ready = await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      child.kill();
      reject(Error("Viewer startup deadline"));
    }, 15000);
    child.once("message", (result) => {
      clearTimeout(deadline);
      resolve(result);
    });
    child.once("error", (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    child.once("exit", () => {
      clearTimeout(deadline);
      reject(Error("Viewer exited before ready"));
    });
  });
  if (!ready.ready) {
    child.kill();
    throw Error("Viewer fixture startup failed");
  }
  let stopping;
  return () =>
    (stopping ||= new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(Error("Viewer shutdown deadline"));
      }, 5000);
      child.once("message", (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      child.send("stop");
    }));
}

const result = [];
const modes = ["disabled", "idle", "enabled", "viewers", "collector_down"];
const percentile = (a, p) =>
  [...a].sort((a, b) => a - b)[
    Math.min(a.length - 1, Math.floor(a.length * p))
  ];
try {
  for (let round = 0; round < rounds; round++)
    for (const mode of [
      ...modes.slice(round % modes.length),
      ...modes.slice(0, round % modes.length),
    ]) {
      const telemetry = {
        ...env,
        FRACTO_TELEMETRY_ENABLED: mode === "disabled" ? "false" : "true",
        FRACTO_TELEMETRY_DIRECTORY: path.join(
          root,
          `${round}-${mode}`,
          "admin",
        ),
        FRACTO_TELEMETRY_COLLECTOR_URL: `http://127.0.0.1:${server.address().port}`,
      };
      ingestionUnavailable = mode === "collector_down";
      const fixture = await launch_service_fixture(adminExecutable, {
        root: path.join(root, `${round}-${mode}`),
        telemetry,
        tilesToken,
        tilesExecutable,
        agedSpool,
      });
      let stopViewers;
      try {
        stopViewers = await attach_viewers(
          ["viewers", "collector_down"].includes(mode)
            ? viewers
            : mode === "enabled"
              ? 1
              : 0,
        );
        const call = (op, body = {}) =>
          fixture.request(op, body, { timeout_ms: 180000 });
        if (!["disabled", "idle"].includes(mode)) {
          const readyAt = Date.now() + 10000;
          while (
            collector.snapshot().observation.ready.length < 2 &&
            Date.now() < readyAt
          )
            await new Promise((r) => setTimeout(r, 20));
          assert.equal(
            collector.snapshot().observation.ready.length,
            2,
            "Both producers must acknowledge capture before work",
          );
        }
        const acceptedBefore = collector.snapshot().counters.accepted;
        const coldStarted = performance.now();
        await call("tiles", { codes });
        const coldMs = performance.now() - coldStarted;
        await call("start");
        const profile = telemetry_load_profile(
          path.join(root, `${round}-${mode}`, "collector-profile"),
          collector.disk,
        );
        await profile.start();
        const cpu = process.cpuUsage(),
          started = performance.now(),
          samples = [],
          stages = [];
        // Disk reread, memory hit, worker build, validation and durable publication.
        for (let i = 0; i < codes.length; i += 2) {
          const pair = codes.slice(i, i + 2),
            t = performance.now();
          await call("tiles", { codes: pair, release: true });
          const diskFinished = performance.now();
          await call("tiles", { codes: pair });
          const memoryFinished = performance.now();
          await call("build", { codes: pair });
          const finished = performance.now();
          samples.push(finished - t);
          stages.push({
            diskMs: diskFinished - t,
            memoryMs: memoryFinished - diskFinished,
            buildMs: finished - memoryFinished,
          });
        }
        const builtMs = performance.now() - started;
        const shareStarted = performance.now();
        const share = await call("share");
        const shareMs = performance.now() - shareStarted;
        const elapsed = performance.now() - started,
          collectorCpu = process.cpuUsage(cpu);
        const metrics = await call("metrics");
        await profile.stop();
        const verified = await call("verify", { codes });
        for (const measured of [metrics, ...metrics.children]) {
          assert.equal(measured.telemetry.droppedTotal || 0, 0);
          assert.equal(measured.telemetry.storageFailures || 0, 0);
          if (["enabled", "viewers"].includes(mode))
            assert.equal(measured.telemetry.sendFailures || 0, 0);
        }
        assert.equal(metrics.children[0].cache.disk_hits, codes.length);
        assert.equal(metrics.children[0].cache.downloads, codes.length);
        assert.equal(metrics.children[0].cache.memory_hits, codes.length * 2);
        assert.equal(share.files_processed, codes.length);
        let recovery;
        if (!["disabled", "idle"].includes(mode)) {
          const error = await call("error");
          if (mode === "collector_down") ingestionUnavailable = false;
          const deadline = Date.now() + 20000;
          while (Date.now() < deadline) {
            await call("metrics");
            const state = await collector.disk.call("state", {
              traceId: error.traceId,
            });
            if (
              state.errorCount &&
              state.spans.length &&
              state.spans.every((s) => s.ended)
            ) {
              const events = (
                await collector.disk.call("trace", {
                  traceId: error.traceId,
                  limit: 100,
                })
              ).events;
              const failure = events.find(
                (e) => e.type === "error" && e.code === "ENOENT",
              );
              assert.ok(failure);
              assert.equal(failure.actionId, error.actionId);
              assert.ok(
                events.some((e) => e.root && e.phase === "request_received"),
              );
              assert.ok(events.some((e) => e.spanId === failure.parentSpanId));
              assert.equal(state.gap, 0);
              assert.equal(state.interrupted, 0);
              recovery = {
                traceId: error.traceId,
                errorToOrigin: true,
                spans: state.spans.length,
                gaps: state.gap,
              };
              break;
            }
            await new Promise((r) => setTimeout(r, 100));
          }
          assert.ok(
            recovery,
            "Error trace must be recoverable after transport recovery",
          );
        }
        if (mode === "idle")
          assert.equal(
            collector.snapshot().counters.accepted,
            acceptedBefore,
            "No data emitted without a viewer",
          );
        const row = {
          viewers: await stopViewers(),
          round,
          mode,
          tiles: codes.length,
          coldMs,
          builtMs,
          shareMs,
          elapsed,
          tilesPerSecond: codes.length / (elapsed / 1000),
          pairP95Ms: percentile(samples, 0.95),
          pairSamplesMs: samples,
          pairStagesMs: stages,
          collectorCpu,
          metrics,
          share,
          verified,
          recovery,
        };
        result.push(row);
        await fs.writeFile(
          path.join(root, "results.json"),
          JSON.stringify(result, null, 2),
        );
        console.log(JSON.stringify(row));
      } finally {
        await stopViewers?.();
        await fixture.close();
      }
    }
  const medians = Object.fromEntries(
    modes.map((mode) => {
      const rows = result.filter((r) => r.mode === mode);
      return [
        mode,
        Object.fromEntries(
          ["tilesPerSecond", "pairP95Ms", "coldMs", "shareMs"].map((key) => [
            key,
            percentile(
              rows.map((r) => r[key]),
              0.5,
            ),
          ]),
        ),
      ];
    }),
  );
  const baseline = medians.disabled;
  const gates = Object.fromEntries(
    modes.slice(1).map((mode) => {
      const throughputLossPercent =
          100 * (1 - medians[mode].tilesPerSecond / baseline.tilesPerSecond),
        p95IncreaseMs = medians[mode].pairP95Ms - baseline.pairP95Ms;
      return [
        mode,
        {
          throughputLossPercent,
          p95IncreaseMs,
          passed:
            throughputLossPercent <= 2 &&
            p95IncreaseMs <= Math.max(1, baseline.pairP95Ms * 0.02),
        },
      ];
    }),
  );
  const summary = {
    recording: env.FRACTO_TELEMETRY_RECORDING,
    viewers,
    scenario: agedSpool ? "aged-spool" : "fresh-spool",
    report: root,
    rounds,
    tilesPerRound: codes.length,
    medians,
    gates,
    collector: collector.snapshot().counters,
    storage: await collector.disk.call("stats"),
  };
  await fs.writeFile(
    path.join(root, "summary.json"),
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary));
} finally {
  collector.stop_stream();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await collector.close();
}
