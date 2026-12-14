import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

// Only non-secret authentication policy is reconciled here. Credentials, storage,
// resource limits and all other installation-specific settings stay retained.
const KEYS = new Set([
  "FRACTO_AUTH_MODE",
  "FRACTO_AUTH_REQUIRED",
  "FRACTO_ADMIN_READONLY_BYPASS",
  "FRACTO_ADMIN_SYNC_LAB_BYPASS",
  "FRACTO_ADMIN_CHAT_LAB_BYPASS",
  "FRACTO_UI_ORIGIN",
  "FRACTO_LAB_SYNC_ORIGIN",
  "FRACTO_MESH_PRODUCTION",
  "FRACTO_MESH_LAB_BYPASS",
  "FRACTO_MESH_BROWSER_LIMIT",
  "FRACTO_MESH_GROUP_ID",
  "FRACTO_MESH_LEVEL_PEERS",
]);

function validate(environment) {
  if (
    !environment ||
    typeof environment !== "object" ||
    Array.isArray(environment)
  )
    throw Error("Invalid managed authentication environment contract");
  for (const [key, value] of Object.entries(environment)) {
    if (!KEYS.has(key) || typeof value !== "string")
      throw Error("Unsupported managed authentication setting");
    if (key === "FRACTO_MESH_LEVEL_PEERS") {
      try {
        const values = JSON.parse(value);
        if (
          !Array.isArray(values) ||
          values.length > 63 ||
          new Set(values).size !== values.length ||
          values.some(
            (entry) =>
              typeof entry !== "string" ||
              new URL(entry).origin !== entry ||
              !["http:", "https:"].includes(new URL(entry).protocol),
          )
        )
          throw Error();
      } catch {
        throw Error("Invalid managed mesh peer selection");
      }
    } else if (key === "FRACTO_MESH_GROUP_ID") {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(value))
        throw Error("Invalid managed mesh group ID");
    } else if (key === "FRACTO_MESH_BROWSER_LIMIT") {
      if (!/^[0-8]$/.test(value))
        throw Error("Invalid managed mesh browser limit");
    } else if (key === "FRACTO_AUTH_MODE") {
      if (!["none", "oidc"].includes(value))
        throw Error(`Invalid managed setting: ${key}`);
    } else if (key === "FRACTO_UI_ORIGIN" || key === "FRACTO_LAB_SYNC_ORIGIN") {
      if (key === "FRACTO_LAB_SYNC_ORIGIN" && value === "") continue;
      let url;
      try {
        url = new URL(value);
      } catch {
        throw Error(`Invalid managed setting: ${key}`);
      }
      if (
        url.hostname.includes("*") ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      )
        throw Error(`Invalid managed setting: ${key}`);
    } else if (!["true", "false"].includes(value))
      throw Error(`Invalid managed setting: ${key}`);
  }
  return environment;
}

/** Use resolved Compose values only for keys explicitly declared by the operator. */
export function explicit_managed_environment(
  configuration,
  root,
  host_environment = process.env,
) {
  let declared = {};
  try {
    declared = parseEnv(
      fs.readFileSync(path.join(root, ".env"), "utf8").replace(/^\uFEFF/, ""),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const resolved = configuration.services?.fracto?.environment || {};
  const selected = {};
  for (const key of KEYS) {
    if (!Object.hasOwn(declared, key) && !Object.hasOwn(host_environment, key))
      continue;
    if (!Object.hasOwn(resolved, key))
      throw Error(
        `Explicit managed setting is absent from resolved Compose: ${key}`,
      );
    selected[key] = resolved[key];
  }
  return validate(selected);
}

/** Replace only selected policy entries; retain unrelated env bytes and payload. */
export function reconcile_managed_environment(payload, environment = {}) {
  validate(environment);
  const keys = new Set(Object.keys(environment));
  if (!keys.size) return payload;
  if (
    !Array.isArray(payload?.Env) ||
    payload.Env.some(
      (value) => typeof value !== "string" || value.indexOf("=") < 1,
    )
  )
    throw Error("Invalid managed container environment");
  return {
    ...payload,
    Env: [
      ...payload.Env.filter(
        (value) => !keys.has(value.slice(0, value.indexOf("="))),
      ),
      ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
    ],
  };
}

/** Resolve explicitly selected active peer entries without recording secrets in
 * the mount/policy contract. Retained unrelated connections stay byte-equivalent.
 */
export function merge_mesh_group_peers(payload, root, policy) {
  if (policy?.FRACTO_MESH_LEVEL_PEERS === undefined) return payload;
  validate({ FRACTO_MESH_LEVEL_PEERS: policy.FRACTO_MESH_LEVEL_PEERS });
  const selected = JSON.parse(policy.FRACTO_MESH_LEVEL_PEERS);
  if (!selected.length) return payload;
  const prefix = "FRACTO_DATABASE_SYNC_PEERS=";
  try {
    const source = parseEnv(fs.readFileSync(path.join(root, ".env"), "utf8"));
    const declared = JSON.parse(source.FRACTO_DATABASE_SYNC_PEERS || "{}");
    const existing = payload.Env.filter((value) => value.startsWith(prefix));
    if (existing.length > 1) throw Error();
    const peers = JSON.parse(existing[0]?.slice(prefix.length) || "{}");
    if (!peers || typeof peers !== "object" || Array.isArray(peers))
      throw Error();
    for (const key of selected) {
      const entry = declared[key],
        endpoint = new URL(entry.endpoint);
      if (
        typeof entry.token !== "string" ||
        entry.token.length < 32 ||
        !["http:", "https:"].includes(endpoint.protocol) ||
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash
      )
        throw Error();
      if (peers[key] && peers[key].token !== entry.token)
        throw Object.assign(Error(), { conflict: true });
      peers[key] = { endpoint: entry.endpoint, token: entry.token };
    }
    return {
      ...payload,
      Env: [
        ...payload.Env.filter((value) => !value.startsWith(prefix)),
        prefix + JSON.stringify(peers),
      ],
    };
  } catch (error) {
    throw Error(
      error.conflict
        ? "Conflicting selected mesh peer credential; reconcile explicitly"
        : "Invalid selected mesh peer configuration",
    );
  }
}

// Resolve the explicitly selected lab entry at container creation. Never copy
// tokens to the mount contract or print them in preflight diagnostics.
export function merge_lab_peer(payload, root, policy) {
  if (
    policy?.FRACTO_MESH_LAB_BYPASS !== "true" ||
    policy.FRACTO_ADMIN_SYNC_LAB_BYPASS !== "true" ||
    policy.FRACTO_AUTH_MODE !== "none" ||
    policy.FRACTO_AUTH_REQUIRED !== "false"
  )
    return payload;
  const file = path.join(root, ".env");
  if (!fs.existsSync(file)) return payload;
  const env = parseEnv(fs.readFileSync(file, "utf8"));
  const key = env.FRACTO_MESH_LAB_PEER;
  if (!key) return payload;
  const prefix = "FRACTO_DATABASE_SYNC_PEERS=";
  try {
    const entries = payload.Env.filter((s) => s.startsWith(prefix));
    if (entries.length > 1) throw Error();
    const peers = JSON.parse(entries[0]?.slice(prefix.length) || "{}");
    const entry = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS)[key];
    const url = new URL(key);
    if (
      !peers ||
      typeof peers !== "object" ||
      Array.isArray(peers) ||
      url.origin !== key ||
      url.hostname.includes("*") ||
      !["http:", "https:"].includes(url.protocol) ||
      entry.endpoint !== key + "/api/admin" ||
      typeof entry.token !== "string" ||
      entry.token.length < 32
    )
      throw Error();
    const existing = peers[key];
    if (
      existing &&
      (existing.token !== entry.token || existing.endpoint !== entry.endpoint)
    )
      throw Error();
    peers[key] = { endpoint: entry.endpoint, token: entry.token };
    return {
      ...payload,
      Env: [
        ...payload.Env.filter((v) => !v.startsWith(prefix)),
        prefix + JSON.stringify(peers),
      ],
    };
  } catch {
    throw Error(
      "Invalid or conflicting managed lab peer. Check the selected .env entry.",
    );
  }
}
