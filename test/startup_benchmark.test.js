import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  managed_production_plan,
  run_managed_production,
} from "../scripts/managed_production.js";
import test from "node:test";
import { start_windows_startup_benchmark } from "../utils/startup_benchmark.js";
import { create_health_handler } from "../handlers/health.js";

test("Windows observer bootstraps hidden; unsupported hosts do not spawn", () => {
  const calls = [];
  const child = new EventEmitter();
  const spawn_process = (...args) => {
    calls.push(args);
    return child;
  };
  assert.equal(
    start_windows_startup_benchmark({
      port: 3101,
      platform: "linux",
      spawn_process,
    }),
    false,
  );
  assert.equal(
    start_windows_startup_benchmark({
      port: 3101,
      platform: "win32",
      environment: { FRACTO_STARTUP_BENCHMARK: "false" },
      spawn_process,
    }),
    false,
  );
  assert.equal(
    start_windows_startup_benchmark({
      port: 3101,
      platform: "win32",
      environment: {},
      spawn_process,
    }),
    true,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "powershell.exe");
  assert.equal(calls[0][1].at(-1), "3101");
  assert.equal(calls[0][2].windowsHide, true);
});

test("failure to launch the host observer does not throw or fail startup", () => {
  let errors = 0;
  const result = start_windows_startup_benchmark({
    port: 3101,
    platform: "win32",
    environment: {},
    spawn_process: () => {
      throw new Error("blocked");
    },
    on_error: () => errors++,
  });
  assert.equal(result, false);
  assert.equal(errors, 1);
});

test("health has a stable non-personal startup marker unique to each handler instance", () => {
  const states = new Map([["data", "healthy"]]);
  let body;
  const headers = new Map([["Access-Control-Allow-Credentials", "true"]]);
  const res = {
    setHeader(name, value) {
      headers.set(name, value);
    },
    removeHeader(name) {
      headers.delete(name);
    },
    vary(value) {
      headers.set("Vary", value);
    },
    status() {
      return this;
    },
    json(value) {
      body = value;
    },
  };
  const first = create_health_handler(states);
  first({ path: "/healthz" }, res);
  assert.equal(headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(headers.has("Access-Control-Allow-Credentials"), false);
  assert.equal(headers.get("Vary"), "Origin");
  const id = body.startup_id;
  first({ path: "/readyz" }, res);
  assert.equal(body.startup_id, id);
  create_health_handler(states)({ path: "/healthz" }, res);
  assert.notEqual(body.startup_id, id);
});

test("Windows startup entrypoints include the nonblocking benchmark hook", () => {
  for (const file of [
    "launch-production.bat",
    "launch-development.bat",
    "first-run.bat",
    "cold_boot.bat",
  ]) {
    const source = fs.readFileSync(
      new URL(`../scripts/${file}`, import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /node scripts\\windows_host_startup\.js --port 3[01]01/,
    );
  }
});

test("managed launch uses the installed controller with a non-shell process", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-managed-test-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-managed-test-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, ".fracto-managed"));
  fs.writeFileSync(
    path.join(root, ".fracto-managed", "manage-production.mjs"),
    "",
  );
  fs.writeFileSync(
    path.join(root, ".fracto-production.json"),
    JSON.stringify({ schema_version: 1 }),
  );
  let called;
  assert.equal(
    run_managed_production({
      root,
      action: "upgrade",
      run: (...args) => {
        called = args;
        return { status: 0 };
      },
    }),
    0,
  );
  assert.equal(called[0], process.execPath);
  assert.equal(called[1][1], "upgrade");
  assert.equal(called[2].cwd, root);
  assert.equal(called[2].shell, false);
  assert.equal(called[2].windowsHide, true);
  assert.equal(
    run_managed_production({
      root,
      action: "is-running",
      run: () => ({ status: 1 }),
    }),
    1,
  );
  assert.throws(
    () =>
      run_managed_production({
        root,
        action: "is-running",
        run: () => ({ error: new Error("unavailable") }),
      }),
    /unavailable/,
  );
  assert.throws(
    () => managed_production_plan({ root, action: "delete" }),
    /Unknown/,
  );
  assert.equal(
    run_managed_production({
      root,
      action: "stop",
      inspect_current: () => ({ State: { Running: false } }),
      run: () => {
        throw Error("Already stopped containers must not be stopped again");
      },
      log() {},
    }),
    0,
  );
  let checks = 0;
  assert.equal(
    run_managed_production({
      root,
      action: "stop",
      inspect_current: () => ({ State: { Running: ++checks === 1 } }),
      run: () => ({ status: 2 }),
      log() {},
    }),
    0,
  );
  assert.equal(
    run_managed_production({
      root,
      action: "stop",
      inspect_current: () => ({ State: { Running: true } }),
      run: () => ({ status: 2 }),
      log() {},
    }),
    2,
  );
});
