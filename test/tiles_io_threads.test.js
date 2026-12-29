import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { configure_tiles_io_threads } from "../scripts/tiles_io_threads.js";
import {
  CONFIGURATION_DEFINITIONS,
  configuration_descriptor,
  validate_configuration_value,
} from "@fracto/sdk/utils/ServerConfiguration.js";

const launch = (environment, name = "fracto-tiles-server") => {
  configure_tiles_io_threads(name, environment);
  return environment.UV_THREADPOOL_SIZE;
};

test("the tiles server gets more I/O threads than Node's 4", () => {
  assert.equal(launch({}), "32");
  assert.equal(
    launch({}),
    CONFIGURATION_DEFINITIONS.FRACTO_TILES_IO_THREADS.default,
  );
});

test("the setting wins over an inherited value, which wins over the default", () => {
  assert.equal(launch({ UV_THREADPOOL_SIZE: "8" }), "8");
  assert.equal(
    launch({ UV_THREADPOOL_SIZE: "8", FRACTO_TILES_IO_THREADS: "4" }),
    "4",
  );
});

test("other services keep what they have", () => {
  assert.equal(launch({}, "fracto-data-server"), undefined);
});

test("the configuration page offers it within bounds, for the tiles server, on restart", () => {
  const setting = configuration_descriptor("FRACTO_TILES_IO_THREADS");
  assert.deepEqual(
    [setting.owners, setting.apply, setting.read_only, setting.sensitive],
    [["fracto-tiles-server"], "restart", false, false],
  );
  assert.equal(validate_configuration_value(setting, "32"), null);
  assert.equal(validate_configuration_value(setting, "3"), "out_of_bounds");
  assert.equal(validate_configuration_value(setting, "129"), "out_of_bounds");
});

test(
  "a process launched with it really has that many",
  { skip: process.platform !== "linux" },
  () => {
    const threads = (size) =>
      Number(
        spawnSync(
          process.execPath,
          [
            "-e",
            'const fs=require("fs");fs.readFile("/dev/null",()=>console.log(fs.readdirSync("/proc/self/task").length))',
          ],
          { env: { ...process.env, UV_THREADPOOL_SIZE: size } },
        ).stdout,
      );
    assert.equal(threads("32") - threads("4"), 28);
  },
);
