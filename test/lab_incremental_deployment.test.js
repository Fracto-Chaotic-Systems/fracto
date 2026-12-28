import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { handoffCommand } from "../scripts/managed_handoff.js";
import { run_managed_production } from "../scripts/managed_production.js";
import { apply_managed_configuration_mounts } from "../scripts/managed_mounts.js";
import { validateStep, candidate } from "../deploy/lab-host/workflow.mjs";
import { receiveUI } from "../deploy/lab-host/agent.mjs";
import { hash } from "../deploy/lab-host/common.mjs";
import { chunkSize } from "../deploy/lab-host/release.mjs";

const image = "sha256:" + "f".repeat(64);
test("controller handoff checks the tag, retains the installed source and leaves rollback alone", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-fixture-"));
  const dir = path.join(root, ".fracto-managed"),
    controller = path.join(dir, "manage-production.mjs");
  fs.mkdirSync(dir);
  const original =
    "const payload=(rehearsal,name)=>upgradePayload({old:current,rehearsal,name});";
  fs.writeFileSync(controller, original);
  fs.writeFileSync(
    path.join(root, ".fracto-production.json"),
    '{"schema_version":1}',
  );
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.match(path.basename(root), /^handoff-fixture-/);
    fs.rmSync(root, { recursive: true });
  });
  const opts = {
    root,
    action: "upgrade",
    prepared: image,
    verify: () => image,
    log() {},
    prepare_engine: () => 0,
    run: (_, args, options) => {
      assert.equal(args[0], "--import");
      assert.equal(options.env.FRACTO_HANDOFF_IMAGE, image);
      assert.match(
        fs.readFileSync(args[2], "utf8"),
        /__fracto_apply_configuration_mounts/,
      );
      return { status: 0 };
    },
  };
  assert.throws(
    () =>
      run_managed_production({
        ...opts,
        verify: () => "sha256:" + "1".repeat(64),
      }),
    /image changed/,
  );
  assert.equal(run_managed_production(opts), 0);
  assert.equal(fs.readFileSync(controller, "utf8"), original);
  assert.equal(
    run_managed_production({
      root,
      action: "rollback",
      run: (_, args) => {
        assert.deepEqual(args, [controller, "rollback"]);
        return { status: 0 };
      },
    }),
    0,
  );
});
test("managed upgrades consume the pinned image without reissuing builds", () => {
  for (const [bin, args] of [
    ["docker.exe", ["compose", "-f", "compose.yaml", "build", "fracto"]],
    ["docker", ["build", "-t", "fracto:local", "."]],
    [process.execPath, ["scripts/production_release.js", "build"]],
    ["node", ["scripts/build_windows_image.js", "prod"]],
  ])
    assert.deepEqual(handoffCommand(bin, args, image), [
      "docker",
      ["image", "inspect", "--format", "{{.Id}}", image],
      "reuse",
    ]);
  assert.throws(() =>
    handoffCommand("docker", ["build", "-t", "other", "."], image),
  );
  assert.throws(() =>
    handoffCommand("docker", ["compose", "up", "--build"], image),
  );
  const args = ["image", "save", "-o", "previous-image.tar", image];
  assert.deepEqual(handoffCommand("docker", args, image), [
    "docker",
    args,
    "save",
  ]);
});

test("upgrade preload records child durations without child arguments, output or paths", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-"));
  const log = path.join(dir, "timings");
  t.after(() => {
    fs.unlinkSync(log);
    fs.rmdirSync(dir);
  });
  execFileSync(
    process.execPath,
    [
      "--import",
      new URL("../scripts/managed_handoff.js", import.meta.url).href,
      "--input-type=module",
      "-e",
      "import {execFileSync,execFile} from 'node:child_process';import {promisify} from 'node:util';const args=['-e','console.log(123456)'];execFileSync(process.execPath,args);await promisify(execFile)(process.execPath,args)",
    ],
    {
      env: {
        ...process.env,
        FRACTO_HANDOFF_IMAGE: image,
        FRACTO_HANDOFF_LOG: log,
      },
      windowsHide: true,
    },
  );
  const times = fs
    .readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.equal(times.length, 2);
  for (const row of times)
    assert.ok(
      row.length === 2 &&
        row[0] === "node" &&
        Number.isInteger(row[1]) &&
        row[1] >= 0,
    );
});

test("rehearsals reject candidate drift before touching production", (t) => {
  const old = process.env.FRACTO_HANDOFF_IMAGE;
  t.after(() => {
    if (old === undefined) delete process.env.FRACTO_HANDOFF_IMAGE;
    else process.env.FRACTO_HANDOFF_IMAGE = old;
  });
  process.env.FRACTO_HANDOFF_IMAGE = image;
  const apply = (Image) =>
    apply_managed_configuration_mounts({ Image }, { rehearsal: true });
  assert.equal(apply("fracto:local").Image, image);
  assert.equal(apply(image).Image, image);
  assert.throws(() => apply("sha256:" + "0".repeat(64)), /candidate/);
});

test("coordinator accepts bounded deployment stage counters only, including failed attempts", () => {
  const plan = {
    operation: candidate,
    release: "abc",
    context: { scope: { action: "deploy", namespace: "xyz" } },
  };
  const validate = (x) =>
    validateStep(plan, { host: "lab182", name: "v3-deploy" }, x);
  for (const base of [
    { application: "abc", image, namespace: "xyz", paused: true },
    { issue: "service-unavailable", retry: true },
  ]) {
    const good = {
      ...base,
      timings: { "child-reuse": 53, "managed-upgrade": 708 },
    };
    assert.deepEqual(validate(good), good);
    for (const timings of [
      { stdout: 1 },
      { engine: -1 },
      { engine: "raw" },
      { engine: 90000000 },
      [],
    ])
      assert.throws(() => validate({ ...base, timings }));
  }
});

test("agent requires a complete digest-matching UI bundle across chunk boundaries", async () => {
  const data = Buffer.alloc(chunkSize + 10, 9);
  const plan = { size: data.length, archive: hash(data), issued: Date.now() };
  const send = async (_, b) => ({
    part: data.subarray(b.offset, b.offset + chunkSize).toString("base64"),
  });
  assert.equal(await receiveUI(plan, send), data.toString("base64"));
  await assert.rejects(
    receiveUI(plan, async () => ({ part: "" })),
    /ui-invalid/,
  );
  data[0] = 1;
  await assert.rejects(receiveUI(plan, send), /ui-invalid/);
});
