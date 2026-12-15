import {
  inference_policy,
  managed_policy,
  monitor_inference,
} from "../scripts/inference_policy.js";
import { adapt_inference_controller } from "../scripts/managed_controller_adapter.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepare_managed_inference } from "../scripts/managed_inference.js";
import { run_managed_production } from "../scripts/managed_production.js";
import { MOUNT_CONTRACT } from "../scripts/managed_mounts.js";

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

const source = fs.readFileSync(
  new URL(
    "./fixtures/managed-production/inference-controller.mjs",
    import.meta.url,
  ),
  "utf8",
);
const lab = {
  FRACTO_AUTH_MODE: "none",
  FRACTO_AUTH_REQUIRED: "false",
  FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
};

test("same-image managed reuse checks the requested mesh policy before skipping replacement", async (t) => {
  const root = fixture(t),
    file = path.join(root, ".fracto-managed/manage-production.mjs");
  fs.writeFileSync(file, source);
  fs.writeFileSync(
    path.join(root, ".env"),
    "FRACTO_AI_INFERENCE_POLICY=optional\n",
  );
  for (const enabled of ["true", "false"]) {
    const environment = {
      ...lab,
      FRACTO_UI_ORIGIN: "http://10.0.0.98:3000",
      FRACTO_MESH_PRODUCTION: enabled,
      FRACTO_MESH_LAB_BYPASS: enabled,
    };
    fs.writeFileSync(
      path.join(root, MOUNT_CONTRACT),
      JSON.stringify({
        schema_version: 1,
        mounts: [],
        authentication_environment: environment,
      }),
    );
    let invocation, script;
    assert.equal(
      run_managed_production({
        root,
        action: "upgrade",
        prepare_engine: () => 0,
        log: () => {},
        run: (_, [name]) => {
          invocation = name;
          script = fs.readFileSync(name, "utf8");
          return { status: 0 };
        },
      }),
      0,
    );
    const { verify } = await import(
      "data:text/javascript;base64," + Buffer.from(script).toString("base64")
    );
    const base = {
      FRACTO_AI_INFERENCE_POLICY: "optional",
      untouched: "retained",
    };
    const probe = async () => ({}),
      load = async () => base;
    const stale = {
      ...base,
      ...environment,
      FRACTO_MESH_PRODUCTION: enabled === "true" ? "false" : "true",
    };
    const changed = await verify(probe, load, stale);
    assert.equal(
      changed.reused,
      false,
      "same image with different environment must be replaced",
    );
    assert.equal(changed.runtimeEnvironment.FRACTO_MESH_PRODUCTION, enabled);
    assert.equal(changed.runtimeEnvironment.FRACTO_MESH_LAB_BYPASS, enabled);
    assert.equal(changed.runtimeEnvironment.untouched, "retained");
    assert.equal(
      (await verify(probe, load, { ...base, ...environment })).reused,
      true,
      "matching image and policy may be reused",
    );
    assert.equal(fs.existsSync(invocation), false);
    assert.equal(fs.readFileSync(file, "utf8"), source);
  }
});

test("rollback ignores newer mesh policy, and upgrade rejects credentials in the policy contract", (t) => {
  const root = fixture(t),
    file = path.join(root, ".fracto-managed/manage-production.mjs");
  fs.writeFileSync(file, source);
  fs.writeFileSync(
    path.join(root, ".env"),
    "FRACTO_AI_INFERENCE_POLICY=optional\n",
  );
  fs.writeFileSync(
    path.join(root, MOUNT_CONTRACT),
    JSON.stringify({
      schema_version: 1,
      mounts: [],
      authentication_environment: { FRACTO_MESH_PRODUCTION: "true" },
    }),
  );
  let script;
  assert.equal(
    run_managed_production({
      root,
      action: "rollback",
      log: () => {},
      run: (_, [name]) => {
        script = fs.readFileSync(name, "utf8");
        return { status: 0 };
      },
    }),
    0,
  );
  assert.ok(!script.includes('"FRACTO_MESH_PRODUCTION":"true"'));
  fs.writeFileSync(
    path.join(root, MOUNT_CONTRACT),
    JSON.stringify({
      schema_version: 1,
      authentication_environment: {
        FRACTO_DATABASE_SYNC_PEERS: "private-credential",
      },
    }),
  );
  assert.throws(
    () =>
      run_managed_production({
        root,
        action: "upgrade",
        log: () => {},
        run: () => assert.fail("Must reject before invocation"),
      }),
    /Unsupported managed authentication setting/,
  );
  assert.equal(fs.readFileSync(file, "utf8"), source);
});
test("only configured labs default to optional and invalid policies fail closed", (t) => {
  const root = fixture(t);
  fs.writeFileSync(
    path.join(root, ".env"),
    Object.entries(lab)
      .map(([k, v]) => k + "=" + v)
      .join("\n"),
  );
  assert.equal(managed_policy(root, {}), "optional");
  assert.equal(
    managed_policy(root, { FRACTO_AI_INFERENCE_POLICY: "required" }),
    "required",
  );
  assert.equal(inference_policy({}), "required");
  assert.equal(
    inference_policy({ ...lab, FRACTO_AUTH_REQUIRED: "true" }),
    "required",
  );
  assert.throws(() => inference_policy({ FRACTO_AI_INFERENCE_POLICY: "off" }));
  assert.throws(
    () =>
      adapt_inference_controller(
        source.replace("state.previous.inference", "state.changed"),
        "optional",
      ),
    /Unsupported/,
  );
});
for (const policy of ["required", "optional", "disabled"]) {
  test(
    policy +
      " controller preserves mandatory probes and only required gates on inference",
    async () => {
      const script = adapt_inference_controller(source, policy);
      const { verify } = await import(
        "data:text/javascript;base64," + Buffer.from(script).toString("base64")
      );
      const calls = [];
      const check = (fail) =>
        verify(
          async (id, name) => {
            calls.push(name);
            if (name === fail) throw Error(name);
            return {
              request_id: "old",
              result_sha256: "a",
              retained_result_sha256: "a",
            };
          },
          async () => ({ untouched: "yes" }),
        );
      const result = await check();
      assert.equal(
        result.runtimeEnvironment.FRACTO_AI_INFERENCE_POLICY,
        policy,
      );
      assert.equal(result.runtimeEnvironment.untouched, "yes");
      assert.equal(
        calls.filter((n) => n === "probe-inference.mjs").length,
        policy === "required" ? 3 : 0,
      );
      assert.equal(calls.filter((n) => n === "probe-schema.mjs").length, 2);
      for (const name of ["probe-coverage-source.mjs", "probe-schema.mjs"])
        await assert.rejects(check(name), new RegExp(name));
      if (policy === "required")
        await assert.rejects(check("probe-inference.mjs"), /probe-inference/);
      else assert.equal((await check("probe-inference.mjs")).inference, null);
    },
  );
}
test("optional preparation failure continues, disabled skips it and neither modifies the installed controller", (t) => {
  const root = fixture(t),
    file = path.join(root, ".fracto-managed/manage-production.mjs");
  fs.writeFileSync(file, source);
  const prepared = [];
  for (const policy of ["optional", "disabled"]) {
    fs.writeFileSync(
      path.join(root, ".env"),
      "FRACTO_AI_INFERENCE_POLICY=" + policy,
    );
    let invoked;
    assert.equal(
      run_managed_production({
        root,
        action: "upgrade",
        prepare_engine: (mode) => {
          prepared.push(mode);
          return 9;
        },
        log: () => {},
        error_log: () => {},
        run: (_, [filename]) => {
          invoked = filename;
          assert.doesNotMatch(
            fs.readFileSync(filename, "utf8"),
            /probe-inference/,
          );
          return { status: 0 };
        },
      }),
      0,
    );
    assert.equal(fs.existsSync(invoked), false);
    assert.equal(fs.readFileSync(file, "utf8"), source);
  }
  assert.deepEqual(prepared, ["optional"]);
});
test("availability monitor is nonblocking, redacts errors and skips disabled engines", async () => {
  const disabled = { policy: "disabled", state: "disabled" };
  assert.equal(
    monitor_inference(disabled, 3007, () => assert.fail()),
    undefined,
  );
  for (const state of ["ready", "model_missing", "private-error"]) {
    const status = { policy: "optional", state: "checking" };
    const timer = monitor_inference(
      status,
      3007,
      async () => ({ ok: true, json: async () => ({ state }) }),
      () => {},
    );
    clearInterval(timer);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      status.state,
      state === "private-error" ? "unavailable" : state,
    );
  }
});
