import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import express from "express";
import { createHash, randomUUID } from "node:crypto";
import { ServerConfiguration } from "../handlers/server_configuration.js";
import { ServerConfigurationStore, apply_startup_configuration } from "../utils/server_configuration_store.js";
import { create_health_handler } from "../handlers/health.js";
import { configuration_host_arguments } from "../scripts/server_config.js";
import { configuration_descriptor, configuration_issues, CONFIGURATION_MARKER } from "@fracto/sdk/utils/ServerConfiguration.js";
import { start_configuration_runtime, register_configuration_handler } from "@fracto/sdk/utils/ConfigurationRuntime.js";

test("private runtime starts only for an explicit supervised main-thread preload", () => {
  const specifier = "@fracto/sdk/utils/ConfigurationRuntime.js";
  for (const preload of [false, true]) {
    const program = `
      await import(${JSON.stringify(specifier)});
      const { Worker } = await import("node:worker_threads");
      const { once } = await import("node:events");
      const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(
        "await import(" + JSON.stringify(import.meta.resolve(${JSON.stringify(specifier)})) + ");"
      )), { execArgv: ["--import", ${JSON.stringify(specifier)}] });
      await once(worker, "exit");
      await new Promise(resolve => setTimeout(resolve, 30));
    `;
    const result = spawnSync(process.execPath, [
      ...(preload ? ["--import", specifier] : []), "--input-type=module", "-e", program,
    ], {
      cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8", timeout: 30000, windowsHide: true,
      env: { ...process.env, FRACTO_CONFIG_RUNTIME_TOKEN: "fixture-runtime-only-token", FRACTO_CONFIG_SERVICE_ID: "fixture-service" },
    });
    assert.equal(result.status, 0, result.stderr);
    const announcements = result.stdout.split(/\r?\n/).filter(line => line.startsWith(CONFIGURATION_MARKER));
    assert.equal(announcements.length, preload ? 1 : 0, "Only the supervised service main thread may announce an adapter");
  }
});

test("host commands resolve exactly one container and never execute a caller-supplied command", () => {
  const id = "a".repeat(64), root = path.join(os.tmpdir(), "not-a-registered-config-test-checkout");
  const run = (command, args, options) => {
    assert.equal(command, "docker"); assert.ok(args.includes("fracto-dev")); assert.equal(options.shell, false);
    return { status: 0, stdout: id + "\n" };
  };
  assert.deepEqual(configuration_host_arguments("restart", { root, dev: true, run }), ["container", "restart", "--time", "30", id]);
  assert.throws(() => configuration_host_arguments("pair", { root, dev: true, run }), /Usage/);
  assert.throws(() => configuration_host_arguments("restart", { root, dev: true, run: () => ({status:0,stdout:id+"\n"+id}) }), /exactly one/);
  assert.throws(() => configuration_host_arguments("arbitrary", { root, dev: true, run }), /Usage/);
});

async function fixture(t, extra = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-configuration-"));
  const store = new ServerConfigurationStore(directory);
  const env = { FRACTO_AUTH_MODE: "none", FRACTO_AUTH_REQUIRED: "false", FRACTO_UI_ORIGIN: "https://lab.example", FRACTO_SERVER_NAME: "Before", FRACTO_OIDC_CLIENT_SECRET: "private-test-value", FRACTO_INTERNAL_SERVICE_TOKEN: "private-internal-token", FRACTO_MESH_PRODUCTION: "false", FRACTO_MESH_LEVEL_PEERS: '["https://peer.example"]', ...extra };
  const manager = new ServerConfiguration({ store, deployment: { ...env }, env, boot_id: randomUUID(), administrator: async req => req.headers.cookie === "admin=1" });
  const app = express(); app.use("/server-config", manager.router());
  app.use("/internal/server-config", manager.internal_router(env.FRACTO_INTERNAL_SERVICE_TOKEN));
  app.get("/healthz", create_health_handler(new Map(), null, () => env.FRACTO_SERVER_NAME));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const request = async (route = "/status", body, headers = {}) => {
    const response = await fetch(base + "/server-config" + route, { method: body ? "POST" : "GET", headers: { Origin: env.FRACTO_UI_ORIGIN, Cookie: "admin=1", ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  const input = (status, changes, extra = {}) => ({ server_id: status.server_id, boot_id: status.boot_id, expected_revision: status.revision, changes, request_id: randomUUID(), ...extra });
  return { store, directory, env, manager, base, request, input };
}

test("peer redacted read requires private service authentication and explicit target opt-in", async t => {
  const f = await fixture(t);
  const post = async (route, body = {}, token) => {
    const response = await fetch(f.base + "/internal/server-config/" + route, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { "X-Fracto-Service-Token": token } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await post("remote-status")).status, 403);
  assert.equal((await post("remote-status", {}, f.env.FRACTO_INTERNAL_SERVICE_TOKEN)).status, 403);
  f.env.FRACTO_CONFIG_PEER_READ = "true";
  const view = await post("remote-status", {}, f.env.FRACTO_INTERNAL_SERVICE_TOKEN);
  assert.equal(view.status, 200); assert.equal(view.body.local, false); assert.equal(view.body.csrf, undefined);
  assert.ok(view.body.variables.every(v => v.read_only));
  assert.ok(!JSON.stringify(view.body).includes("private-test-value"));
  assert.equal((await post("check-access", { origin: "https://peer.example", cookie: "admin=1" }, f.env.FRACTO_INTERNAL_SERVICE_TOKEN)).status, 403);
  assert.equal((await post("check-access", { origin: f.env.FRACTO_UI_ORIGIN, cookie: "admin=1" }, f.env.FRACTO_INTERNAL_SERVICE_TOKEN)).status, 200);
});

test("inventory masks all secrets, includes unset registered settings, and validates dependent configuration", async t => {
  const f = await fixture(t);
  const status = await f.request();
  assert.equal(status.status, 200);
  assert.equal(status.headers.get("cache-control"), "no-store");
  assert.ok(!JSON.stringify(status.body).includes("private-test-value"));
  assert.ok(!JSON.stringify(status.body).includes("private-internal-token"));
  const values = Object.fromEntries(status.body.variables.map(v => [v.name, v]));
  assert.equal(values.FRACTO_MESH_PRODUCTION.sensitive, false);
  assert.equal(values.FRACTO_OIDC_ISSUER.source, "unset");
  assert.equal(values.FRACTO_INTERNAL_SERVICE_TOKEN.read_only, true);
  assert.equal(configuration_descriptor("PATH").read_only, true);
  assert.equal(configuration_descriptor("FRACTO_UNREGISTERED_CREDENTIAL").sensitive, true);
  const issues = configuration_issues({ FRACTO_AUTH_REQUIRED: "true", FRACTO_AUTH_MODE: "none" });
  assert.ok(issues.some(i => i.code === "oidc_required"));
  const missing = configuration_issues({ FRACTO_AUTH_MODE: "oidc" });
  assert.ok(missing.some(i => i.name === "FRACTO_OIDC_CLIENT_SECRET"));
});

test("mutations require local origin, editor authorization, CSRF and current server identity", async t => {
  const f = await fixture(t), status = (await f.request()).body;
  const input = f.input(status, [{ name: "FRACTO_SERVER_NAME", action: "set", value: "After" }]);
  assert.equal((await f.request("/save", input)).status, 403);
  assert.equal((await f.request("/save", input, { "X-Fracto-Config-CSRF": status.csrf, Origin: "https://peer.example" })).status, 403);
  assert.equal((await f.request("/status", undefined, { Cookie: "" })).status, 401);
  const csrf = { "X-Fracto-Config-CSRF": status.csrf };
  assert.equal((await f.request("/save", { ...input, server_id: randomUUID() }, csrf)).status, 409);
  assert.equal((await f.request("/save", { ...input, boot_id: randomUUID() }, csrf)).status, 409);
  assert.equal((await f.request("/save", { ...input, expected_revision: "stale" }, csrf)).status, 409);
  const remote = await f.request("/status", undefined, { Origin: "https://peer.example" });
  assert.equal(remote.status, 200);
  assert.equal(remote.body.local, false);
  assert.equal(remote.body.csrf, undefined);
  assert.ok(remote.body.variables.every(v => v.read_only));
  const sameOrigin = await f.request("/status", undefined, { Origin: "", Referer: "https://lab.example/admin" });
  assert.equal(sameOrigin.status, 200);
});

test("validation rejects bounds, booleans, invalid origins, dependency conflicts and protected fields", async t => {
  const f = await fixture(t), status = (await f.request()).body, csrf = { "X-Fracto-Config-CSRF": status.csrf };
  for (const [name, value] of [["FRACTO_MESH_BROWSER_LIMIT", "9"], ["FRACTO_MESH_PRODUCTION", "yes"], ["FRACTO_UI_ORIGIN", "http://example/path"], ["FRACTO_MESH_LAB_BYPASS", "true"], ["PATH", "bad"], ["FRACTO_MESH_LEVEL_PEERS", "[]"], ["FRACTO_SERVER_PORT", "2000"]]) {
    const response = await f.request("/save", f.input(status, [{ name, action: "set", value }]), csrf);
    assert.equal(response.status, 422, name);
  }
  assert.equal(f.store.read().revision, status.revision);
  const response = await f.request("/validate", f.input(status, [
    { name: "FRACTO_MESH_LAB_BYPASS", action: "set", value: "true" },
    { name: "FRACTO_ADMIN_SYNC_LAB_BYPASS", action: "set", value: "true" },
  ]), csrf);
  assert.equal(response.body.valid, true);
});

test("save applies real live health changes and persists restart settings without claiming application", async t => {
  const f = await fixture(t), status = (await f.request()).body;
  const input = f.input(status, [
    { name: "FRACTO_SERVER_NAME", action: "set", value: "After" },
    { name: "FRACTO_MESH_PRODUCTION", action: "set", value: "true" },
  ]);
  const csrf = { "X-Fracto-Config-CSRF": status.csrf };
  const saved = await f.request("/save", input, csrf);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.applied, ["FRACTO_SERVER_NAME"]);
  assert.deepEqual(saved.body.restart_required, ["FRACTO_MESH_PRODUCTION"]);
  assert.equal((await (await fetch(f.base + "/healthz")).json()).server_name, "After");
  assert.equal(f.env.FRACTO_MESH_PRODUCTION, "false");
  const repeated = await f.request("/save", input, csrf);
  assert.deepEqual(repeated.body, saved.body);
  const reused = await f.request("/save", { ...input, changes: [{ name: "FRACTO_SERVER_NAME", action: "set", value: "Other" }] }, csrf);
  assert.equal(reused.status, 409);
  const pending = (await f.request()).body;
  assert.equal(pending.restart_required, true);
  assert.equal(pending.variables.find(v => v.name === "FRACTO_MESH_PRODUCTION").pending, true);
  const reopened = new ServerConfigurationStore(f.directory);
  const restartedEnv = { ...f.manager.deployment };
  apply_startup_configuration(reopened, restartedEnv);
  assert.equal(restartedEnv.FRACTO_MESH_PRODUCTION, "true");
  assert.equal(restartedEnv.FRACTO_SERVER_NAME, "After");
  assert.equal(reopened.read().server_id, status.server_id);
  reopened.close();
});

test("reset and unset preserve the distinction between deployment defaults and explicit removal", async t => {
  const f = await fixture(t);
  let status = (await f.request()).body;
  await f.request("/save", f.input(status, [{ name: "FRACTO_SERVER_NAME", action: "unset" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.equal(f.env.FRACTO_SERVER_NAME, undefined);
  status = (await f.request()).body;
  assert.equal(status.variables.find(v => v.name === "FRACTO_SERVER_NAME").pending, false);
  await f.request("/save", f.input(status, [{ name: "FRACTO_SERVER_NAME", action: "reset" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.equal(f.env.FRACTO_SERVER_NAME, "Before");
  assert.equal(Object.hasOwn(f.store.read().overrides, "FRACTO_SERVER_NAME"), false);
});

test("resetting a running startup override remains restart-required until a subsequent boot", async t => {
  const f = await fixture(t, { FRACTO_LOG_RETENTION_DAYS: "30" });
  let status = (await f.request()).body;
  await f.request("/save", f.input(status, [{ name: "FRACTO_LOG_RETENTION_DAYS", action: "set", value: "15" }]), { "X-Fracto-Config-CSRF": status.csrf });
  apply_startup_configuration(f.store, f.env);
  f.manager.boot_id = randomUUID();
  status = (await f.request()).body;
  assert.equal(status.variables.find(v => v.name === "FRACTO_LOG_RETENTION_DAYS").pending, false);
  await f.request("/save", f.input(status, [{ name: "FRACTO_LOG_RETENTION_DAYS", action: "reset" }]), { "X-Fracto-Config-CSRF": status.csrf });
  status = (await f.request()).body;
  assert.equal(status.restart_required, true);
  assert.equal(status.variables.find(v => v.name === "FRACTO_LOG_RETENTION_DAYS").pending, true);
  f.env.FRACTO_LOG_RETENTION_DAYS = "30";
  f.manager.boot_id = randomUUID();
  status = (await f.request()).body;
  assert.equal(status.restart_required, false);
});

test("lab browsers edit without pairing, retain overrides across startup, and cannot edit peers", async t => {
  const f = await fixture(t, { FRACTO_ADMIN_SYNC_LAB_BYPASS: "true", FRACTO_UI_ORIGIN: "http://10.0.0.98:3000", FRACTO_LAB_SYNC_ORIGIN: "http://lab98:3000" });
  const headers = { Cookie: "" };
  const status = (await f.request("/status", undefined, headers)).body;
  assert.equal(status.access_mode, "lab"); assert.ok(status.csrf);
  const input = f.input(status, [{ name: "FRACTO_SERVER_NAME", action: "set", value: "Lab 98" }]);
  assert.equal((await f.request("/save", input, headers)).status, 403);
  assert.equal((await f.request("/save", input, { ...headers, "X-Fracto-Config-CSRF": status.csrf, Origin: "https://peer.example" })).status, 403);
  assert.equal((await f.request("/status", undefined, { ...headers, Origin: "https://peer.example" })).status, 401);
  assert.equal((await f.request("/status", undefined, { ...headers, Origin: "http://unrelated:3000" })).status, 403);
  assert.equal((await f.request("/status", undefined, { ...headers, Origin: "http://lab98:3000" })).status, 200);
  assert.equal((await f.request("/save", input, { ...headers, "X-Fracto-Config-CSRF": status.csrf })).status, 200);
  f.manager.boot_id = randomUUID();
  const refreshed = (await f.request("/status", undefined, headers)).body;
  assert.equal(refreshed.variables.find(v => v.name === "FRACTO_SERVER_NAME").saved, "Lab 98");
  const restarted = { ...f.manager.deployment };
  apply_startup_configuration(f.store, restarted);
  assert.equal(restarted.FRACTO_SERVER_NAME, "Lab 98");
  assert.equal((await f.request("/save", f.input(refreshed, input.changes), { ...headers, "X-Fracto-Config-CSRF": status.csrf })).status, 403);
});

test("lab config access and peer inspection remain private to the configured lab and never bypass authenticated deployments", async t => {
  const f = await fixture(t, { FRACTO_ADMIN_SYNC_LAB_BYPASS: "true" });
  const post = async (route, body, token = f.env.FRACTO_INTERNAL_SERVICE_TOKEN) => {
    const r = await fetch(f.base + "/internal/server-config/" + route, { method: "POST", headers: { "Content-Type": "application/json", "X-Fracto-Service-Token": token }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  assert.equal((await post("check-access", { origin: f.env.FRACTO_UI_ORIGIN })).status, 200);
  assert.equal((await post("check-access", { origin: "https://peer.example" })).status, 403);
  assert.equal((await post("remote-status", {}, "bad-token")).status, 403);
  const view = await post("remote-status", {});
  assert.equal(view.status, 200); assert.equal(view.body.local, false); assert.equal(view.body.csrf, undefined);
  assert.ok(view.body.variables.every(v => v.read_only));
  assert.ok(!JSON.stringify(view.body).includes("private-test-value"));
  for (const [name, value] of [["FRACTO_AUTH_REQUIRED", "true"], ["FRACTO_AUTH_MODE", "oidc"], ["FRACTO_ADMIN_SYNC_LAB_BYPASS", "false"]]) {
    const before = f.env[name]; f.env[name] = value;
    assert.equal((await f.request("/status", undefined, { Cookie: "" })).status, 401);
    assert.equal((await post("check-access", { origin: f.env.FRACTO_UI_ORIGIN })).status, 401);
    assert.equal((await post("remote-status", {})).status, 403);
    assert.equal((await f.request()).status, 200);
    f.env[name] = before;
  }
  f.store.update(state => { state.grants[createHash("sha256").update("obsolete-grant").digest("hex")] = { expires: Date.now() + 28800000, origin: f.env.FRACTO_UI_ORIGIN }; });
  f.env.FRACTO_AUTH_REQUIRED = "true";
  assert.equal((await f.request("/status", undefined, { Cookie: "fracto_config_editor=obsolete-grant" })).status, 401);
  f.env.FRACTO_AUTH_REQUIRED = "false"; f.env.FRACTO_ADMIN_SYNC_LAB_BYPASS = "false";
  assert.equal((await f.request("/status", undefined, { Cookie: "fracto_config_editor=obsolete-grant" })).status, 401);
});

test("secret replacement is write-only; non-lab HTTP remains restricted", async t => {
  const f = await fixture(t);
  const status = (await f.request()).body;
  const saved = await f.request("/save", f.input(status, [{ name: "FRACTO_OIDC_CLIENT_SECRET", action: "set", value: "new-private-secret" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.equal(saved.status, 200);
  assert.ok(!JSON.stringify(saved.body).includes("new-private-secret"));
  assert.ok(!JSON.stringify((await f.request()).body).includes("new-private-secret"));
  const http = await fixture(t, { FRACTO_UI_ORIGIN: "http://10.0.0.98:3000" });
  const httpStatus = (await http.request()).body;
  const invalid = await http.request("/save", http.input(httpStatus, [{ name: "FRACTO_OIDC_CLIENT_SECRET", action: "set", value: "private" }]), { "X-Fracto-Config-CSRF": httpStatus.csrf });
  assert.equal(invalid.status, 422);
  assert.ok(invalid.body.details.issues.some(i => i.code === "https_required_for_secret_changes"));
  http.env.FRACTO_ADMIN_SYNC_LAB_BYPASS = "true";
  const labStatus = (await http.request("/status", undefined, { Cookie: "" })).body;
  const labSave = await http.request("/save", http.input(labStatus, [{ name: "FRACTO_OIDC_CLIENT_SECRET", action: "set", value: "lab-private-secret" }]), { Cookie: "", "X-Fracto-Config-CSRF": labStatus.csrf });
  assert.equal(labSave.status, 200);
  assert.ok(!JSON.stringify((await http.request()).body).includes("lab-private-secret"));
});

test("service live handlers require private authentication and explicit acknowledgement; failures stay pending", async t => {
  const f = await fixture(t), serviceEnv = { FRACTO_CONFIG_RUNTIME_TOKEN: "private-runtime-token", FRACTO_MESH_LAB_BYPASS: "false" };
  let fail = false;
  register_configuration_handler("FRACTO_MESH_LAB_BYPASS", { apply(value) { if (fail) throw Error("private-failure-value"); serviceEnv.FRACTO_MESH_LAB_BYPASS = value; }, read() { return serviceEnv.FRACTO_MESH_LAB_BYPASS; } });
  const server = start_configuration_runtime({ env: serviceEnv }); await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}/snapshot`, { method: "POST", headers: { "X-Fracto-Config-Runtime": serviceEnv.FRACTO_CONFIG_RUNTIME_TOKEN } });
  const snapshot = await response.json();
  f.manager.register_runtime("fracto-tiles-server", serviceEnv.FRACTO_CONFIG_RUNTIME_TOKEN);
  f.manager.announce("fracto-tiles-server", CONFIGURATION_MARKER + JSON.stringify({ port, instance_id: snapshot.instance_id }));
  assert.equal((await fetch(`http://127.0.0.1:${port}/snapshot`, { method: "POST" })).status, 403);
  f.env.FRACTO_ADMIN_SYNC_LAB_BYPASS = "true"; f.manager.deployment.FRACTO_ADMIN_SYNC_LAB_BYPASS = "true";
  let status = (await f.request()).body;
  assert.equal(status.variables.find(v => v.name === "FRACTO_MESH_LAB_BYPASS").application, "live");
  const saved = await f.request("/save", f.input(status, [{ name: "FRACTO_MESH_LAB_BYPASS", action: "set", value: "true" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.deepEqual(saved.body.applied, ["FRACTO_MESH_LAB_BYPASS"]);
  assert.equal(serviceEnv.FRACTO_MESH_LAB_BYPASS, "true");
  status = (await f.request()).body; fail = true;
  const failed = await f.request("/save", f.input(status, [{ name: "FRACTO_MESH_LAB_BYPASS", action: "set", value: "false" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.equal(failed.body.failed.length, 1);
  assert.deepEqual(failed.body.restart_required, ["FRACTO_MESH_LAB_BYPASS"]);
  assert.ok(!JSON.stringify(failed.body).includes("private-failure-value"));
  assert.equal(f.store.read().overrides.FRACTO_MESH_LAB_BYPASS.value, "false");
  // All live consumers, including root access policy, acknowledge lab flag changes.
  register_configuration_handler("FRACTO_ADMIN_SYNC_LAB_BYPASS", { apply(value) { serviceEnv.FRACTO_ADMIN_SYNC_LAB_BYPASS = value; }, read() { return serviceEnv.FRACTO_ADMIN_SYNC_LAB_BYPASS; } });
  f.manager.register_runtime("fracto-admin-server", serviceEnv.FRACTO_CONFIG_RUNTIME_TOKEN);
  f.manager.announce("fracto-admin-server", CONFIGURATION_MARKER + JSON.stringify({ port, instance_id: snapshot.instance_id }));
  status = (await f.request()).body;
  assert.equal(status.variables.find(v => v.name === "FRACTO_ADMIN_SYNC_LAB_BYPASS").application, "live");
  const disabled = await f.request("/save", f.input(status, [{ name: "FRACTO_ADMIN_SYNC_LAB_BYPASS", action: "set", value: "false" }]), { "X-Fracto-Config-CSRF": status.csrf });
  assert.deepEqual(disabled.body.applied, ["FRACTO_ADMIN_SYNC_LAB_BYPASS"]);
  assert.equal(f.env.FRACTO_ADMIN_SYNC_LAB_BYPASS, "false");
  assert.equal(serviceEnv.FRACTO_ADMIN_SYNC_LAB_BYPASS, "false");
  assert.equal((await f.request("/status", undefined, { Cookie: "" })).status, 401);

});
