import { timingSafeEqual, createHash } from "node:crypto";
const sync_error = (code, status = 409) =>
  Object.assign(new Error(code), { code, status });
export const normalize_peer = (value) => {
  const url = new URL(value);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw sync_error("invalid_sync_peer", 400);
  return url.href.replace(/\/+$/, "");
};
export function configured_peers(env = process.env) {
  try {
    const configured = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}");
    if (
      !configured ||
      typeof configured !== "object" ||
      Array.isArray(configured)
    )
      throw new Error("Peer map required");
    const peers = new Map();
    for (const [url, entry] of Object.entries(configured)) {
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        typeof entry.endpoint !== "string" ||
        typeof entry.token !== "string" ||
        entry.token.length < 32
      )
        throw new Error("Invalid peer entry");
      peers.set(normalize_peer(url), {
        endpoint: normalize_peer(entry.endpoint),
        token: entry.token,
      });
    }
    return peers;
  } catch {
    // Invalid JSON and primitive JSON values must not masquerade as an empty
    // address book. Do not expose configuration values or secrets in errors.
    throw sync_error("invalid_sync_peer_configuration", 503);
  }
}
// The sync address book may contain aliases and installations outside this
// generation group. Selection is explicit; health never changes membership.
export function mesh_level_peers(env = process.env) {
  const peers = configured_peers(env),
    raw = env.FRACTO_MESH_LEVEL_PEERS;
  if (!raw) return peers;
  try {
    const values = JSON.parse(raw);
    if (
      !Array.isArray(values) ||
      values.length > 63 ||
      values.some((value) => typeof value !== "string")
    )
      throw Error();
    const keys = values.map(normalize_peer);
    if (
      new Set(keys).size !== keys.length ||
      keys.some((key) => !peers.has(key))
    )
      throw Error();
    return new Map(keys.map((key) => [key, peers.get(key)]));
  } catch {
    throw sync_error("invalid_mesh_peer_configuration", 503);
  }
}

// Both ends opt in by the public keys of their own existing peer map.
// Invalid selections disable replication without affecting manual sync.
export function replication_peers(env = process.env) {
  const raw = env.FRACTO_MESH_REPLICATION_PEERS;
  if (!raw) return new Map();
  try {
    const selected = JSON.parse(raw);
    if (!Array.isArray(selected)) throw Error();
    const peers = configured_peers(env);
    return new Map(
      selected.map((value) => {
        if (typeof value !== "string") throw Error();
        const key = normalize_peer(value);
        if (!peers.has(key)) throw Error();
        return [key, peers.get(key)];
      }),
    );
  } catch {
    console.error("Mesh replication disabled: invalid peer selection");
    return new Map();
  }
}
// Invalid configuration must not prevent unrelated services starting.
export function replication_candidates(env = process.env) {
  try {
    return configured_peers(env);
  } catch {
    console.error(
      "Mesh replication unavailable: check trusted peer configuration",
    );
    return new Map();
  }
}
const token_digest = (value) => createHash("sha256").update(value).digest();
export const require_sync_peer =
  (peers = () => configured_peers()) =>
  (req, res, next) => {
    try {
      const supplied = req.get("x-fracto-sync-token") || "";
      const matches = [...peers().entries()].filter(([, p]) =>
        timingSafeEqual(token_digest(p.token), token_digest(supplied)),
      );
      const owner = matches[0];
      if (!owner)
        return res.status(403).json({ error: "sync_peer_unauthorized" });
      req.sync_peer_keys = matches.map(([key]) => key);
      req.sync_owner = token_digest(owner[1].token).toString("hex");
      next();
    } catch {
      res.status(503).json({ error: "invalid_sync_peer_configuration" });
    }
  };
