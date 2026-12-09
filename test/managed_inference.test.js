import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepare_managed_inference } from "../scripts/managed_inference.js";
import { run_managed_production } from "../scripts/managed_production.js";

function fixture(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "fracto-engine-preparation-"),
  );
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-engine-preparation-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, "servers/fracto-ai-server/scripts"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, "servers/fracto-ai-server/package.json"),
    JSON.stringify({
      fracto: { commands: { prepare_managed_inference: "scripts/prepare.js" } },
    }),
  );
  fs.mkdirSync(path.join(root, ".fracto-managed"));
  fs.writeFileSync(
    path.join(root, ".fracto-managed/manage-production.mjs"),
    "",
  );
  fs.writeFileSync(
    path.join(root, ".fracto-production.json"),
    JSON.stringify({ schema_version: 1 }),
  );
  return root;
}

test("managed host preparation passes only retained engine settings to the declared service command", (t) => {
  const root = fixture(t);
  let call;
  assert.equal(
    prepare_managed_inference({
      root,
      platform: "win32",
      inspect_current: () => ({
        Config: {
          Env: [
            "FRACTO_AI_ENGINE=ollama",
            "FRACTO_AI_MODEL=retained:latest",
            "FRACTO_OLLAMA_URL=http://host.docker.internal:11434",
            "FRACTO_OLLAMA_ALLOW_HOST_GATEWAY=true",
            "PRIVATE_TOKEN=never-forward",
          ],
        },
      }),
      run: (...args) => {
        call = args;
        return { status: 0 };
      },
    }),
    0,
  );
  assert.equal(call[0], process.execPath);
  assert.equal(
    call[1][0],
    path.join(root, "servers/fracto-ai-server/scripts/prepare.js"),
  );
  assert.equal(call[2].shell, false);
  assert.equal(call[2].windowsHide, true);
  assert.deepEqual(call[2].stdio, ["pipe", "inherit", "inherit"]);
  assert.equal(JSON.parse(call[2].input).FRACTO_AI_MODEL, "retained:latest");
  assert.ok(!call[2].input.includes("PRIVATE_TOKEN"));
});

test("managed inference preparation finishes before the controller and failure prevents invocation", (t) => {
  const root = fixture(t);
  for (const action of ["start", "upgrade"]) {
    const order = [];
    assert.equal(
      run_managed_production({
        root,
        action,
        prepare_engine: () => {
          order.push("prepare");
          return 0;
        },
        run: () => {
          order.push("controller");
          return { status: 0 };
        },
      }),
      0,
    );
    assert.deepEqual(order, ["prepare", "controller"]);
    assert.equal(
      run_managed_production({
        root,
        action,
        prepare_engine: () => 5,
        run: () =>
          assert.fail("Controller must not run before engine readiness"),
      }),
      5,
    );
  }
  for (const action of ["status", "logs", "is-running", "rollback", "stop"]) {
    assert.equal(
      run_managed_production({
        root,
        action,
        prepare_engine: () => assert.fail("Unexpected engine setup"),
        inspect_current: () => ({ State: { Running: true } }),
        run: () => ({ status: 0 }),
      }),
      0,
    );
  }
});

test("host preparation skips non-Windows and rejects missing or escaping declarations", (t) => {
  assert.equal(prepare_managed_inference({ platform: "linux" }), 0);
  const root = fixture(t);
  for (const command of [undefined, "../../../outside.js"]) {
    fs.writeFileSync(
      path.join(root, "servers/fracto-ai-server/package.json"),
      JSON.stringify({
        fracto: { commands: { prepare_managed_inference: command } },
      }),
    );
    assert.throws(
      () =>
        prepare_managed_inference({
          root,
          platform: "win32",
          inspect_current: () => assert.fail("Must validate command first"),
        }),
      /missing|Invalid/,
    );
  }
});

test("the declared preparation executable receives retained settings over stdin and its exit status is preserved", (t) => {
  const root = fixture(t);
  fs.writeFileSync(
    path.join(root, "servers/fracto-ai-server/scripts/prepare.js"),
    `
    const fs = require('node:fs');
    const settings = JSON.parse(fs.readFileSync(0, 'utf8'));
    process.exitCode = settings.FRACTO_AI_MODEL === 'retained:latest' && !('PRIVATE_TOKEN' in settings) ? 6 : 9;
  `,
  );
  assert.equal(
    prepare_managed_inference({
      root,
      platform: "win32",
      inspect_current: () => ({
        Config: {
          Env: ["FRACTO_AI_MODEL=retained:latest", "PRIVATE_TOKEN=hidden"],
        },
      }),
    }),
    6,
  );
});
