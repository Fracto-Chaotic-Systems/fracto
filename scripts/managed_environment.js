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
    if (key === "FRACTO_AUTH_MODE") {
      if (!["none", "oidc"].includes(value))
        throw Error(`Invalid managed setting: ${key}`);
    } else if (key === "FRACTO_UI_ORIGIN") {
      let url;
      try {
        url = new URL(value);
      } catch {
        throw Error(`Invalid managed setting: ${key}`);
      }
      if (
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
