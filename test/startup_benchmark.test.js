import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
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
      prepare_engine: () => 0,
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
      prepare_engine: () => 0,
      root,
      action: "is-running",
      run: () => ({ status: 1 }),
    }),
    1,
  );
  assert.throws(
    () =>
      run_managed_production({
        prepare_engine: () => 0,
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
      prepare_engine: () => 0,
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
      prepare_engine: () => 0,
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
      prepare_engine: () => 0,
      root,
      action: "stop",
      inspect_current: () => ({ State: { Running: true } }),
      run: () => ({ status: 2 }),
      log() {},
      error_log() {},
    }),
    2,
  );
});

function managed_failure_fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-managed-report-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-managed-report-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const managed = path.join(root, ".fracto-managed");
  const captures = path.join(managed, "captures");
  fs.mkdirSync(captures, { recursive: true });
  fs.writeFileSync(path.join(managed, "manage-production.mjs"), "");
  fs.writeFileSync(
    path.join(root, ".fracto-production.json"),
    JSON.stringify({ schema_version: 1 }),
  );
  const operation = (name, text) => {
    const directory = path.join(captures, "managed-upgrade-" + name);
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, "operation.log");
    fs.writeFileSync(file, text);
    return file;
  };
  return { root, operation };
}

test("failed managed upgrade reports buried Docker errors without dumping protected output", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  operation("old", "Error response from daemon: obsolete error\n");
  const output = [];
  const code = run_managed_production({
    prepare_engine: () => 0,
    root,
    action: "upgrade",
    run: () => {
      operation(
        "new",
        "docker exec --env PRIVATE=unfiltered-command\n" +
          "Error: Command failed: docker exec --env PRIVATE=unfiltered-command\n" +
          "\u001b[31mError response from daemon: container example is not running\u001b[0m\n" +
          'Error: request failed token=private-token password="private password" Authorization: Bearer abc123 https://user:pass@host/path?api_key=private-key\n' +
          "ENVIRONMENT=private-environment\n" +
          "fracto-ai-server is healthy on port 3007\n".repeat(400),
      );
      return { status: 7 };
    },
    error_log: (line) => output.push(line),
  });
  assert.equal(code, 7);
  const text = output.join("\n");
  assert.match(
    text,
    /Error response from daemon: container example is not running/,
  );
  assert.match(text, /operation\.log/);
  assert.match(text, /\[redacted\]/);
  assert.doesNotMatch(
    text,
    /obsolete|unfiltered-command|private-token|private password|abc123|user:pass|private-key|private-environment|healthy|\u001b/,
  );
});

test("failure reporting reads only new bytes when an operation log is appended", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  const file = operation("same", "Error: old failure must not be replayed\n");
  const output = [];
  assert.equal(
    run_managed_production({
      prepare_engine: () => 0,
      root,
      action: "start",
      run: () => {
        fs.appendFileSync(file, "Error: connect ECONNREFUSED 127.0.0.1:3007\n");
        return { status: 1 };
      },
      error_log: (line) => output.push(line),
    }),
    1,
  );
  assert.match(output.join("\n"), /ECONNREFUSED/);
  assert.doesNotMatch(output.join("\n"), /old failure/);
});

test("managed log reporting is bounded and does not claim success when no error was captured", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  const output = [];
  assert.equal(
    run_managed_production({
      prepare_engine: () => 0,
      root,
      action: "rollback",
      run: () => {
        operation(
          "large",
          "Error: outside bounded excerpt\n" + "healthy\n".repeat(160000),
        );
        return { status: 3 };
      },
      error_log: (line) => output.push(line),
    }),
    3,
  );
  assert.match(output.join("\n"), /No recognizable error/);
  assert.doesNotMatch(output.join("\n"), /outside bounded excerpt|healthy/);
});

test("successful managed operations and is-running false never report log errors", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  for (const [action, status] of [
    ["upgrade", 0],
    ["is-running", 1],
  ]) {
    assert.equal(
      run_managed_production({
        prepare_engine: () => 0,
        root,
        action,
        run: () => {
          operation(action, "Error: should stay in protected log\n");
          return { status };
        },
        error_log: () => assert.fail("Unexpected failure report"),
      }),
      status,
    );
  }
});

test("missing diagnostics and unchanged old logs preserve the managed failure status", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  operation("old", "Error: unrelated previous operation\n");
  const output = [];
  const run = () =>
    run_managed_production({
      prepare_engine: () => 0,
      root,
      action: "upgrade",
      run: () => ({ status: 9 }),
      error_log: (line) => output.push(line),
    });
  assert.equal(run(), 9);
  assert.deepEqual(output, []);
  fs.renameSync(
    path.join(root, ".fracto-managed/captures"),
    path.join(root, ".fracto-managed/retained-captures"),
  );
  assert.equal(run(), 9);
  assert.match(output.join("\n"), /Could not read managed failure details/);
});

test("real controller failure keeps live progress and appends error details on stderr", (t) => {
  const { root } = managed_failure_fixture(t);
  fs.writeFileSync(
    path.join(root, ".fracto-managed/manage-production.mjs"),
    `
    import fs from 'node:fs';
    fs.mkdirSync('.fracto-managed/captures/managed-upgrade-executed');
    fs.writeFileSync('.fracto-managed/captures/managed-upgrade-executed/operation.log',
      'Error response from daemon: container stopped during inference\\n');
    console.log('Managed production: checking_existing_inference');
    console.error('Docker CLI operation failed (exit 1); see protected management log');
    process.exitCode = 1;
  `,
  );
  const module = pathToFileURL(
    path.resolve("scripts/managed_production.js"),
  ).href;
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { run_managed_production } from ${JSON.stringify(module)};
    process.exitCode = run_managed_production({ prepare_engine: () => 0,root: ${JSON.stringify(root)}, action: 'upgrade'});
  `,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /checking_existing_inference/);
  assert.match(result.stderr, /protected management log/);
  assert.match(
    result.stderr,
    /Error response from daemon: container stopped during inference/,
  );
});

test("managed failure reporting prints at most eight bounded error lines", (t) => {
  const { root, operation } = managed_failure_fixture(t);
  const output = [];
  run_managed_production({
    prepare_engine: () => 0,
    root,
    action: "upgrade",
    run: () => {
      operation(
        "many",
        Array.from(
          { length: 20 },
          (_, index) => `Error: ${index} ${"x".repeat(2000)}`,
        ).join("\n"),
      );
      return { status: 1 };
    },
    error_log: (line) => output.push(line),
  });
  const errors = output.filter((line) => line.startsWith("Error:"));
  assert.equal(errors.length, 8);
  assert.ok(errors.every((line) => line.length <= 1200));
  assert.ok(errors[0].startsWith("Error: 12 "));
  assert.ok(errors[7].startsWith("Error: 19 "));
});
