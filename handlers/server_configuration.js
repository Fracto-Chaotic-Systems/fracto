import express from "express";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { CONFIGURATION_DEFINITIONS, CONFIGURATION_MARKER, configuration_descriptor,
  configuration_default, configuration_issues, validate_configuration_value,
  redact_configuration, configuration_error } from "@fracto/sdk/utils/ServerConfiguration.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const equal = (a, b) => typeof a === "string" && typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const origin = (value) => { try { return new URL(value).origin; } catch { return null; } };
const own = (object, key) => Object.hasOwn(object, key);

export class ServerConfiguration {
  constructor({ store, deployment, boot_id, env = process.env, administrator, now = Date.now }) {
    Object.assign(this, { store, deployment, boot_id, env, administrator, now });
    this.runtimes = new Map();
    this.csrf_key = randomBytes(32);
    this.busy = false;
    this.pair_attempts = [];
    this.ui_origin = origin(env.FRACTO_UI_ORIGIN || `http://localhost:${env.FRACTO_UI_PORT || 3006}`);
  }
  register_runtime(service, token) { this.runtimes.set(service, { token }); }
  announce(service, line) {
    if (!line.startsWith(CONFIGURATION_MARKER)) return false;
    try {
      const data = JSON.parse(line.slice(CONFIGURATION_MARKER.length));
      if (Number.isInteger(data.port) && data.port > 0 && data.port < 65536 && typeof data.instance_id === "string")
        Object.assign(this.runtimes.get(service), { port: data.port, instance_id: data.instance_id });
    } catch { /* A malformed child announcement never grants access. */ }
    return true;
  }
  async runtime(service, route, input = {}) {
    const target = this.runtimes.get(service);
    if (!target?.port) throw configuration_error("service_configuration_unavailable", 503);
    const response = await fetch(`http://127.0.0.1:${target.port}${route}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Fracto-Config-Runtime": target.token },
      body: JSON.stringify(input), signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw configuration_error("service_configuration_unavailable", 503);
    const value = await response.json();
    if (value.protocol !== 1 || value.instance_id !== target.instance_id) throw configuration_error("service_configuration_changed", 409);
    if (route === "/snapshot") {
      if (!value.values || typeof value.values !== "object" || Array.isArray(value.values) || Object.keys(value.values).length > 4096 || !Array.isArray(value.live))
        throw configuration_error("invalid_service_configuration_snapshot", 503);
      // Enforce masking again at the public boundary, independent of owner output.
      value.values = Object.fromEntries(Object.entries(value.values).map(([name, entry]) => {
        const sensitive = configuration_descriptor(name).sensitive;
        return [name, { sensitive, has_value: entry?.has_value === true,
          value: !sensitive && typeof entry?.value === "string" ? entry.value : null }];
      }));
    }
    return value;
  }
  async snapshots() {
    const result = { main: { values: redact_configuration(this.env), live: ["FRACTO_SERVER_NAME", "FRACTO_CONFIG_PEER_READ"] } };
    await Promise.all([...this.runtimes.keys()].map(async service => {
      try { result[service] = await this.runtime(service, "/snapshot"); }
      catch { result[service] = { unavailable: true, values: {}, live: [] }; }
    }));
    return result;
  }
  desired(state = this.store.read()) {
    const env = { ...this.deployment };
    for (const [name, { value }] of Object.entries(state.overrides)) {
      if (value === null) delete env[name]; else env[name] = value;
    }
    return env;
  }
  csrf(actor) {
    return createHmac("sha256", this.csrf_key).update(`${this.store.read().server_id}:${this.boot_id}:${actor}`).digest("hex");
  }
  pairing_available() { return this.env.FRACTO_AUTH_MODE === "none" && this.env.FRACTO_AUTH_REQUIRED !== "true"; }
  create_pair_code() {
    if (!this.pairing_available()) throw configuration_error("administrator_sign_in_required", 403);
    const code = randomBytes(24).toString("base64url");
    this.store.update(state => { state.pairing = { hash: hash(code), expires: this.now() + 600000 }; });
    return { code, expires_in: 600 };
  }
  async actor(req) {
    const cookie = /(?:^|;\s*)fracto_config_editor=([^;]+)/.exec(req.headers.cookie || "")?.[1];
    if (this.pairing_available() && cookie) {
      const digest = hash(cookie), grant = this.store.read().grants[digest];
      if (grant?.expires > this.now() && grant.origin === this.ui_origin) return `paired:${digest}`;
    }
    if (await this.administrator(req)) return "administrator:" + hash(req.headers.cookie || "");
    throw configuration_error("configuration_access_required", 401, { pairing_available: this.pairing_available() });
  }
  identity(body) {
    const state = this.store.read();
    if (body.server_id !== state.server_id || body.boot_id !== this.boot_id) throw configuration_error("server_identity_changed", 409);
    if (body.expected_revision !== state.revision) throw configuration_error("configuration_revision_changed", 409);
  }
  async status(actor, local = true) {
    const state = this.store.read(), desired = this.desired(state), snapshots = await this.snapshots();
    const names = new Set([...Object.keys(CONFIGURATION_DEFINITIONS), ...Object.keys(desired), ...Object.values(snapshots).flatMap(s => Object.keys(s.values))]);
    const issues = configuration_issues(desired);
    const variables = [...names].sort().map(name => {
      const descriptor = configuration_descriptor(name);
      // Build-time and deployment values cannot be changed by runtime overrides.
      if (descriptor.apply === "build") Object.assign(descriptor, { read_only: true, reason: "image_rebuild_required" });
      const saved_value = desired[name], active_value = this.env[name];
      const scopes = Object.fromEntries(Object.entries(snapshots).filter(([, s]) => own(s.values, name)).map(([key, s]) => [key, s.values[name]]));
      const owners = descriptor.owners;
      const live = descriptor.apply === "live" && owners.every(owner => snapshots[owner]?.live?.includes(name));
      const managed = own(state.overrides, name) || own(state.changed || {}, name);
      const startup_default = saved_value === undefined && state.changed?.[name]?.boot_id !== this.boot_id;
      const pending = managed && !startup_default && (saved_value !== active_value || owners.some(owner => {
        const v = snapshots[owner]?.values[name];
        return !snapshots[owner] || snapshots[owner].unavailable || (!descriptor.sensitive && (v?.value ?? null) !== (saved_value ?? null));
      }));
      return { ...descriptor, read_only: descriptor.read_only || !local,
        source: own(state.overrides, name) ? "server_override" : own(this.deployment, name) ? "deployment_environment" : "unset",
        active: descriptor.sensitive ? null : active_value ?? null, saved: descriptor.sensitive ? null : saved_value ?? null,
        has_value: !!saved_value, default: descriptor.sensitive ? null : configuration_default(descriptor, desired) ?? null,
        pending, application: live ? "live" : descriptor.apply === "build" ? "image_rebuild" : "application_restart",
        scopes, issues: issues.filter(issue => issue.name === name),
      };
    });
    return { protocol: 1, server_id: state.server_id, boot_id: this.boot_id, revision: state.revision,
      local, csrf: local ? this.csrf(actor) : undefined, variables,
      services: Object.fromEntries(Object.entries(snapshots).map(([key, s]) => [key, { available: !s.unavailable }])),
      pending_application: variables.some(v => v.pending),
      restart_required: variables.some(v => v.pending && v.application !== "live"), restart_command: "node scripts/server_config.js restart [--dev]",
    };
  }
  preview(input) {
    this.identity(input);
    if (!Array.isArray(input.changes) || input.changes.length < 1 || input.changes.length > 100) throw configuration_error("invalid_changes");
    const desired = this.desired(), candidate = { ...desired }, overrides = { ...this.store.read().overrides }, names = new Set();
    const errors = [];
    for (const change of input.changes) {
      if (!change || typeof change !== "object" || Array.isArray(change)) throw configuration_error("invalid_changes");
      const { name, action, value } = change;
      if (typeof name !== "string" || !/^[A-Z][A-Z0-9_]{0,127}$/.test(name) || names.has(name)) throw configuration_error("invalid_changes");
      names.add(name);
      const d = configuration_descriptor(name);
      if (d.read_only || d.apply === "build") errors.push({ name, code: d.reason || "read_only" });
      if (!["set", "reset", "unset"].includes(action)) throw configuration_error("invalid_changes");
      if (action === "set") {
        const code = validate_configuration_value(d, value);
        if (code) errors.push({ name, code });
        candidate[name] = value; overrides[name] = { value };
      } else if (action === "unset") { delete candidate[name]; overrides[name] = { value: null }; }
      else { delete overrides[name]; if (own(this.deployment, name)) candidate[name] = this.deployment[name]; else delete candidate[name]; }
      // Plain HTTP lab access permits flags, never credential replacement.
      const url = new URL(this.ui_origin);
      if (d.sensitive && url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) errors.push({ name, code: "https_required_for_secret_changes" });
    }
    const baseline = new Set(configuration_issues(desired).map(issue => `${issue.name}:${issue.code}`));
    if (Object.keys(overrides).length > 1024 || Buffer.byteLength(JSON.stringify(overrides)) > 262144)
      throw configuration_error("configuration_store_limit_exceeded", 413);
    if (new Set([...Object.keys(this.store.read().changed || {}), ...names]).size > 2048)
      throw configuration_error("configuration_store_limit_exceeded", 413);
    for (const issue of configuration_issues(candidate)) {
      if (!baseline.has(`${issue.name}:${issue.code}`) || names.has(issue.name) || issue.related.some(name => names.has(name))) errors.push(issue);
    }
    return { valid: !errors.length, issues: errors, overrides, names: [...names] };
  }
  async save(input, actor) {
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(input.request_id || "")) throw configuration_error("invalid_request_id");
    if (input.server_id !== this.store.read().server_id) throw configuration_error("server_identity_changed", 409);
    const digest = createHmac("sha256", this.store.read().digest_key).update(JSON.stringify({ changes: input.changes, apply_live: input.apply_live !== false })).digest("hex");
    const previous = this.store.read().operations[input.request_id];
    if (previous) {
      if (previous.digest !== digest || previous.actor !== hash(actor)) throw configuration_error("request_id_reused", 409);
      return previous.result;
    }
    const preview = this.preview(input);
    if (!preview.valid) throw configuration_error("configuration_validation_failed", 422, { issues: preview.issues });
    const operation = { id: input.request_id, state: "saved", saved: preview.names, applied: [], failed: [], restart_required: [...preview.names], at: new Date(this.now()).toISOString() };
    this.store.update(state => {
      this.identity(input);
      state.overrides = preview.overrides;
      state.changed ||= {};
      for (const name of preview.names) state.changed[name] = { boot_id: this.boot_id };
      state.revision = randomBytes(16).toString("hex");
      operation.revision = state.revision;
      // Metadata only: no values, raw cookies or credential digests in audit responses.
      state.operations[input.request_id] = { digest, actor: hash(actor), result: operation };
      for (const old of Object.keys(state.operations).slice(0, -100)) delete state.operations[old];
    });
    if (input.apply_live !== false) {
      operation.restart_required = [];
      await this.apply_names(preview.names, operation);
      operation.state = operation.failed.length ? "partial" : "completed";
    }
    this.store.update(state => { state.operations[input.request_id].result = operation; });
    return operation;
  }
  async apply_names(names, operation) {
    const env = this.desired(), snapshots = await this.snapshots();
    for (const name of names) {
      const descriptor = configuration_descriptor(name), value = env[name] ?? null;
      if (descriptor.apply !== "live" || !descriptor.owners.every(owner => snapshots[owner]?.live.includes(name))) {
        operation.restart_required.push(name); continue;
      }
      try {
        for (const owner of descriptor.owners) {
          if (owner !== "main") await this.runtime(owner, "/apply", { name, value, instance_id: snapshots[owner].instance_id });
        }
        if (value === null) delete this.env[name]; else this.env[name] = value;
        operation.applied.push(name);
      } catch { operation.failed.push({ name, code: "live_application_failed" }); operation.restart_required.push(name); }
    }
  }
  internal_router(token) {
    const router = express.Router();
    router.use((req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) ||
          !equal(req.headers["x-fracto-service-token"], token)) return res.status(403).json({ error: "forbidden" });
      next();
    });
    router.use(express.json({ limit: "16kb" }));
    router.post("/pair-code", (req, res, next) => {
      try { res.json(this.create_pair_code()); } catch (error) { next(error); }
    });
    router.post("/check-access", async (req, res, next) => {
      try {
        if (req.body.origin !== this.ui_origin) throw configuration_error("local_browser_required", 403);
        await this.actor({ headers: { cookie: req.body.cookie || "" } });
        res.json({ authorized: true });
      } catch (error) { next(error); }
    });
    router.post("/remote-status", async (req, res, next) => {
      try {
        if (this.env.FRACTO_CONFIG_PEER_READ !== "true") throw configuration_error("remote_configuration_read_disabled", 403);
        res.json(await this.status("verified-mesh-peer", false));
      } catch (error) { next(error); }
    });
    router.use((error, req, res, next) => res.status(error.status || 503).json({ error: error.code || "configuration_request_failed" }));
    return router;
  }
  router() {
    const router = express.Router();
    router.use((req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Vary", "Origin");
      const supplied = req.headers.origin || (req.method === "GET" ? origin(req.headers.referer) : undefined);
      const local = supplied === this.ui_origin;
      // A selected remote server may only be read with its own administrator session.
      const peers = (() => { try { return JSON.parse(this.env.FRACTO_MESH_LEVEL_PEERS || "[]").map(origin); } catch { return []; } })();
      const remote_read = req.method === "GET" && req.path === "/status" && peers.includes(supplied);
      if (!local && !remote_read) { res.status(403).json({ error: "local_browser_required" }); return; }
      res.setHeader("Access-Control-Allow-Origin", supplied);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Fracto-Config-CSRF");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") { res.sendStatus(204); return; }
      req.configuration_local = local; next();
    });
    router.use(express.json({ limit: "128kb", strict: true }));
    router.post("/pair", (req, res, next) => {
      try {
        this.pair_attempts = this.pair_attempts.filter(at => at > this.now() - 60000);
        if (this.pair_attempts.length >= 10) throw configuration_error("pairing_rate_limited", 429);
        this.pair_attempts.push(this.now());
        if (!this.pairing_available() || typeof req.body.code !== "string" || req.body.code.length > 100) throw configuration_error("invalid_pairing_code", 403);
        const token = randomBytes(32).toString("base64url");
        this.store.update(state => {
          if (!state.pairing || state.pairing.expires <= this.now() || !equal(state.pairing.hash, hash(req.body.code))) throw configuration_error("invalid_pairing_code", 403);
          state.pairing = null;
          state.grants = Object.fromEntries(Object.entries(state.grants).filter(([, g]) => g.expires > this.now()));
          state.grants[hash(token)] = { expires: this.now() + 28800000, origin: this.ui_origin };
        });
        res.cookie("fracto_config_editor", token, { httpOnly: true, sameSite: "strict", secure: this.ui_origin.startsWith("https:"), path: "/", maxAge: 28800000 });
        res.json({ paired: true });
      } catch (error) { next(error); }
    });
    router.use(async (req, res, next) => {
      try {
        req.configuration_actor = await this.actor(req);
        if (!req.configuration_local && req.configuration_actor.startsWith("paired:")) throw configuration_error("remote_administrator_required", 403);
        if (req.method !== "GET" && !equal(req.headers["x-fracto-config-csrf"], this.csrf(req.configuration_actor))) throw configuration_error("invalid_configuration_csrf", 403);
        next();
      } catch (error) { next(error); }
    });
    router.get("/status", async (req, res, next) => {
      try { res.json(await this.status(req.configuration_actor, req.configuration_local)); } catch (error) { next(error); }
    });
    router.post("/validate", (req, res, next) => {
      try { const { valid, issues, names } = this.preview(req.body); res.json({ valid, issues, names }); } catch (error) { next(error); }
    });
    router.post("/save", async (req, res, next) => {
      if (this.busy) return res.status(409).json({ error: "configuration_operation_in_progress" });
      this.busy = true;
      try { res.json(await this.save(req.body, req.configuration_actor)); } catch (error) { next(error); }
      finally { this.busy = false; }
    });
    router.post("/apply", async (req, res, next) => {
      if (this.busy) return res.status(409).json({ error: "configuration_operation_in_progress" });
      this.busy = true;
      try {
        this.identity(req.body);
        const operation = { applied: [], failed: [], restart_required: [] };
        await this.apply_names(Object.keys(this.store.read().overrides), operation);
        res.json(operation);
      } catch (error) { next(error); } finally { this.busy = false; }
    });
    router.get("/operations/:id", (req, res) => {
      const op = this.store.read().operations[req.params.id];
      if (!op) return res.status(404).json({ error: "operation_not_found" });
      res.json(op.result);
    });
    router.use((error, req, res, next) => {
      res.status(error.status || 500).json({ error: error.code || "configuration_request_failed", ...(error.details ? { details: error.details } : {}) });
    });
    return router;
  }
}
