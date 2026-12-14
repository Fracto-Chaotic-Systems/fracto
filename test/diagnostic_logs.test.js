import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { diagnostic_path } from "@fracto/sdk/utils/DiagnosticLogs.js";
import { collect_log_records } from "@fracto/sdk/utils/Logging.js";

test("diagnostic logs stay in category directories and out of the service viewer", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-logs-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const logs = path.join(root, "logs");
  for (const [key, value] of Object.entries({
    FRACTO_WORKSPACE_DIR: root,
    FRACTO_LOG_DIR: logs,
  })) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  for (const file of ["run.json", "logs/run.json", "logs/mesh/run.json"]) {
    assert.equal(
      diagnostic_path("mesh", file),
      path.join(logs, "mesh", "run.json"),
    );
  }
  assert.throws(() => diagnostic_path("../", "run.json"));
  assert.throws(() => diagnostic_path("mesh", "logs/mesh/../../run.json"));
  assert.throws(() => diagnostic_path("mesh", "logs/other/run.json"));
  const capture = (...args) =>
    spawnSync(
      process.execPath,
      [
        path.resolve(import.meta.dirname, "../scripts/run_logged.js"),
        ...args,
        process.execPath,
        "-e",
        'console.log("hello"); process.stderr.write("end"); process.exitCode = 7',
      ],
      { cwd: root, encoding: "utf8" },
    );
  for (const [category, args] of [
    ["tests", []],
    ["mesh", ["--category", "mesh"]],
    ["", ["--service"]],
  ]) {
    const result = capture(...args, "example");
    assert.equal(result.status, 7, result.stderr);
    const dir = path.join(logs, category);
    const file = fs
      .readdirSync(dir)
      .find((name) => name.startsWith("example-log-"));
    const records = fs
      .readFileSync(path.join(dir, file), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(records.map((r) => r.message).sort(), ["end", "hello"]);
    assert.ok(records.every((r) => r.source === process.execPath));
    assert.equal(collect_log_records().length, category ? 0 : 2);
  }
  assert.notEqual(capture("../escape").status, 7);
  assert.deepEqual(fs.readdirSync(root), ["logs"]);
});
