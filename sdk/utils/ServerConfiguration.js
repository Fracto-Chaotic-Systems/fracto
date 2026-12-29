/** Environment configuration contracts. Storage and routes belong to consumers. */
export const CONFIGURATION_PROTOCOL = 1;
export const CONFIGURATION_MARKER = "@@FRACTO_CONFIG_RUNTIME ";
export const MASKED_CONFIGURATION_VALUE = "<hidden>";
const main = ["main"], tiles = ["fracto-tiles-server"], operators = ["fracto-admin-server", "fracto-tiles-server"];
export const CONFIGURATION_DEFINITIONS = {
  FRACTO_TELEMETRY_ENABLED: {type: "boolean", default: "false", description: "Emit local correlated lifecycle telemetry. Restart required."},
  FRACTO_TELEMETRY_RECORDING: {type: "enum", choices: ["memory", "durable"], default: "memory", description: "Keep telemetry in memory by default; durable opts into disk recording. Restart required."},
  FRACTO_TELEMETRY_MEMORY_RETENTION_SECONDS: {type: "integer", min: 60, max: 60, default: "60", description: "One-minute memory-only collector history, subject to its 64 MiB database cap. Restart required."},
  FRACTO_TELEMETRY_DEPLOYMENT_ID: {type: "string", max_length: 96, pattern: "^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$", description: "Stable non-personal installation ID for telemetry. Restart required."},
  FRACTO_SERVER_NAME: { type: "string", max_length: 160, owners: main, apply: "live", sensitive: false, description: "Public name reported by this server's health endpoint." },
  FRACTO_CONFIG_PEER_READ: { type: "boolean", default: "false", owners: main, apply: "live", description: "Allow verified mesh members to read redacted configuration outside lab mode. Lab mode permits these reads automatically. Editing remains local." },
  FRACTO_MESH_PRODUCTION: { type: "boolean", default: "false", owners: tiles, description: "Enable the server production engine. Application restart required." },
  FRACTO_MESH_LAB_BYPASS: { type: "boolean", default: "false", owners: tiles, apply: "live", description: "Permit anonymous lab workers when the other lab authorization checks also pass." },
  FRACTO_ADMIN_SYNC_LAB_BYPASS: { type: "boolean", default: "false", owners: ["main", ...operators], apply: "live", description: "Enable anonymous lab sync, operator and local configuration access when authentication is disabled." },
  FRACTO_MESH_BROWSER_LIMIT: { type: "integer", min: 0, max: 8, default: "8", owners: tiles, description: "Any positive value enables dynamic browser dispatch in operator-controlled v3. Older modes limit browser tiles in flight. Zero reserves work for the server worker." },
  FRACTO_MESH_BROWSER_PREFIX: { type: "string", pattern: "^(?:[0-3]{2,34})?$", default: "", owners: tiles, description: "Optional prefix restriction for browser claims." },
  FRACTO_MESH_STORED_SOURCES: { type: "boolean", default: "true", owners: tiles, description: "Send browsers in the lab the stored file of a source tile that was checked before, instead of unpacking and packing it again. The browser checks its digest. Restart required." },
  FRACTO_MESH_TRUST_PEER: { type: "boolean", default: "true", owners: tiles, description: "Store meshes from the paired tiles server when their SHA-256 and window identity match, without decoding them or reading source tiles. Restart required." },
  FRACTO_TILES_IO_THREADS: { type: "integer", min: 4, max: 128, default: "32", owners: tiles, description: "Threads the tiles server shares between file reads, disk flushes, compression and name lookups. Node alone would use 4. Restart required." },
  FRACTO_AUTH_MODE: { type: "enum", choices: ["none", "oidc"], default: "oidc", description: "Authentication mode used at startup." },
  FRACTO_AUTH_REQUIRED: { type: "boolean", default: "false", description: "Require authenticated enabled users." },
  FRACTO_UI_ORIGIN: { type: "origin", default_kind: "ui_origin", description: "Trusted browser origin. Changing this can require reconnecting through another URL." },
  FRACTO_LAB_SYNC_ORIGIN: { type: "origin" },
  FRACTO_OIDC_ISSUER: { type: "url" },
  FRACTO_OIDC_CLIENT_ID: { type: "string", sensitive: false },
  FRACTO_OIDC_CLIENT_SECRET: { type: "string", sensitive: true },
  FRACTO_OIDC_REDIRECT_URI: { type: "url" },
  FRACTO_LOG_RETENTION_DAYS: { type: "number", min: Number.MIN_VALUE, default: "30" },
  FRACTO_STARTUP_TIMEOUT_MS: { type: "integer", min: 1, default: "300000" },
  FRACTO_AI_INFERENCE_POLICY: { type: "enum", choices: ["required", "optional", "disabled"] },
  FRACTO_OLLAMA_URL: { type: "url" },
  FRACTO_DATABASE_SYNC_PEERS: { type: "json", sensitive: true, read_only: true, reason: "trusted_peer_workflow" },
  FRACTO_MESH_LEVEL_PEERS: { type: "json", read_only: true, reason: "membership_workflow" },
  FRACTO_MESH_GROUP_ID: { type: "string", read_only: true, reason: "membership_workflow" },
  FRACTO_INTERNAL_SERVICE_TOKEN: { type: "string", sensitive: true, read_only: true, reason: "generated_or_deployment_managed" },
};
for (const name of ["SERVER", "DATA", "ASSET", "TILES", "ADMIN", "UI", "AI"]) {
  CONFIGURATION_DEFINITIONS[`FRACTO_${name}_PORT`] = { type: "integer", min: 1, max: 65535, read_only: true, reason: "deployment_port_binding" };
  CONFIGURATION_DEFINITIONS[`VITE_FRACTO_${name}_PORT`] = { type: "integer", min: 1, max: 65535, sensitive: false, apply: "build", owners: ["fracto-ui"] };
}
CONFIGURATION_DEFINITIONS.VITE_FRACTO_PROD_URL = { type: "origin", sensitive: false, apply: "build", owners: ["fracto-ui"] };

export function configuration_descriptor(name, declarations = {}) {
  const declared = declarations[name], known = CONFIGURATION_DEFINITIONS[name];
  const app = /^(FRACTO|VITE)_/.test(name);
  const generated = /^FRACTO_CONFIG_(?!PEER_READ$)/.test(name) || name === "FRACTO_CONFIGURATION_DIR" || name === "FRACTO_WORKSPACE_DIR";
  const location = /_(DIR|DIRECTORY|ROOT|FILE)$/.test(name);
  const membership = /^FRACTO_(MESH_(LEVEL|GROUP|REPLICATION_PEERS)|DATABASE_SYNC_PEERS)/.test(name);
  const sensitive = /SECRET|PASSWORD|TOKEN|CREDENTIAL|(?:^|_)KEY(?:_|$)/i.test(name);
  return {
    name, type: "string", apply: name.startsWith("VITE_") ? "build" : "restart", owners: declared?.owners || main,
    sensitive: sensitive || (known?.sensitive ?? declared?.sensitive ?? !(known || declared)),
    registered: !!(known || declared), read_only: !app || generated || location || membership || (name.startsWith("VITE_") && !known),
    reason: !app ? "platform_managed" : generated ? "generated_or_deployment_managed" : membership ? "membership_workflow" : location ? "deployment_mount" : undefined,
    ...declared, ...known, name,
  };
}

export function configuration_default(descriptor, env = {}) {
  return descriptor.default_kind === "ui_origin" ? `http://localhost:${env.FRACTO_UI_PORT || 3006}` : descriptor.default;
}

export function configuration_value(name, env, declarations = {}) {
  return env[name] ?? configuration_default(configuration_descriptor(name, declarations), env);
}

export function validate_configuration_value(descriptor, value) {
  if (value === undefined || value === null) return descriptor.required ? "required" : null;
  if (typeof value !== "string" || value.includes("\0") || value.length > 65536) return "invalid_value";
  if (descriptor.type === "boolean" && !["true", "false"].includes(value)) return "invalid_boolean";
  if (["integer", "number"].includes(descriptor.type)) {
    if (!value.trim() || !Number.isFinite(Number(value)) || (descriptor.type === "integer" && !/^-?\d+$/.test(value))) return "invalid_number";
    if ((descriptor.min !== undefined && Number(value) < descriptor.min) || (descriptor.max !== undefined && Number(value) > descriptor.max)) return "out_of_bounds";
  }
  if (descriptor.type === "enum" && !descriptor.choices.includes(value)) return "invalid_choice";
  if (["url", "origin"].includes(descriptor.type) && value) {
    try { const url = new URL(value); if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || (descriptor.type === "origin" && (url.origin !== value || url.search || url.hash || url.pathname !== "/"))) return "invalid_url"; } catch { return "invalid_url"; }
  }
  if (descriptor.type === "json" && value) { try { JSON.parse(value); } catch { return "invalid_json"; } }
  if (descriptor.max_length && value.length > descriptor.max_length) return "too_long";
  if (descriptor.pattern && !new RegExp(descriptor.pattern).test(value)) return "invalid_format";
  return null;
}

export function configuration_issues(env, declarations = {}) {
  const issues = [];
  for (const name of new Set([...Object.keys(declarations), ...Object.keys(CONFIGURATION_DEFINITIONS), ...Object.keys(env)])) {
    const descriptor = configuration_descriptor(name, declarations), code = validate_configuration_value(descriptor, env[name] ?? configuration_default(descriptor, env));
    if (code) issues.push({ name, code, severity: "error", related: [] });
  }
  const issue = (name, code, related) => issues.push({ name, code, severity: "error", related });
  if (env.FRACTO_AUTH_REQUIRED === "true" && (env.FRACTO_AUTH_MODE || "oidc") !== "oidc") issue("FRACTO_AUTH_MODE", "oidc_required", ["FRACTO_AUTH_REQUIRED"]);
  if ((env.FRACTO_AUTH_MODE || "oidc") === "oidc") {
    for (const name of ["FRACTO_OIDC_ISSUER", "FRACTO_OIDC_CLIENT_ID", "FRACTO_OIDC_CLIENT_SECRET", "FRACTO_OIDC_REDIRECT_URI"]) if (!env[name]) issue(name, "required_for_authentication", ["FRACTO_AUTH_REQUIRED", "FRACTO_AUTH_MODE"]);
  }
  if (env.FRACTO_MESH_LAB_BYPASS === "true") {
    for (const [name, value] of Object.entries({ FRACTO_AUTH_MODE: "none", FRACTO_AUTH_REQUIRED: "false", FRACTO_ADMIN_SYNC_LAB_BYPASS: "true" })) if (env[name] !== value) issue(name, "lab_worker_policy_conflict", ["FRACTO_MESH_LAB_BYPASS"]);
  }
  const ports = new Map();
  for (const name of Object.keys(env).filter(name => /^FRACTO_(SERVER|DATA|ASSET|TILES|ADMIN|UI|AI)_PORT$/.test(name))) {
    if (ports.has(env[name])) issue(name, "duplicate_port", [ports.get(env[name])]); else ports.set(env[name], name);
  }
  return issues;
}

export function redact_configuration(env, declarations = {}) {
  return Object.fromEntries(Object.entries(env).map(([name, value]) => {
    const d = configuration_descriptor(name, declarations);
    return [name, { value: d.sensitive ? null : String(value), has_value: value !== undefined && value !== "", sensitive: d.sensitive }];
  }));
}

export function configuration_error(code, status = 400, details) {
  return Object.assign(new Error(code), { code, status, details });
}
