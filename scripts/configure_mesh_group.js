import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";

const require_value = (condition, message) => {
  if (!condition) throw Error(message);
};
const origin = (value) => {
  require_value(typeof value === "string", "Supply a server origin");
  const url = new URL(value),
    key = value.replace(/\/+$/, "");
  require_value(
    ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.origin === key,
    "Mesh members must be server origins without paths",
  );
  return key;
};
const endpoint = (value) => {
  const url = new URL(value);
  if (["3001", "3101"].includes(url.port)) {
    url.port = String(Number(url.port) + 4);
    return url.origin;
  }
  return value + "/api/admin";
};

/** Configuration only: no policy writes, peer requests or application data. */
export function mesh_group_settings(
  source,
  { local, members, credential_peer },
) {
  const env = parseEnv(source),
    here = origin(local),
    all = members.map(origin);
  require_value(
    all.length > 0 &&
      all.length <= 64 &&
      new Set(all).size === all.length &&
      all.includes(here),
    "List one to 64 distinct mesh members, including this server",
  );
  let peers;
  try {
    peers = JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}");
  } catch {
    throw Error("Invalid trusted peer configuration");
  }
  require_value(
    peers && typeof peers === "object" && !Array.isArray(peers),
    "Invalid trusted peer configuration",
  );
  const trusted = new Map(
    Object.entries(peers).map(([key, value]) => [
      key.replace(/\/+$/, ""),
      value,
    ]),
  );
  const selected = all.filter((value) => value !== here).sort();
  const credential = credential_peer
    ? trusted.get(origin(credential_peer))?.token
    : undefined;
  require_value(
    !credential_peer ||
      (typeof credential === "string" && credential.length >= 32),
    "The credential peer must already be configured",
  );
  for (const key of selected) {
    const existing = trusted.get(key);
    require_value(
      !existing ||
        (typeof existing.token === "string" && existing.token.length >= 32),
      "Invalid selected peer credential",
    );
    require_value(
      existing || credential,
      `Missing trusted connection for ${key}; supply an existing --credential-peer only for a shared-secret lab`,
    );
    // Preserve pair-specific secrets; the explicit lab option supplies only new entries.
    peers[key] = {
      ...peers[key],
      endpoint: endpoint(key),
      token: existing?.token || credential,
    };
  }
  const updates = {
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify(peers),
    FRACTO_MESH_LEVEL_PEERS: JSON.stringify(selected),
  };
  let text = source;
  for (const [key, value] of Object.entries(updates)) {
    require_value(
      !value.includes("'") && !value.includes("\\"),
      "Complex quoted settings must be edited manually",
    );
    const pattern = new RegExp(
      "^[ \\t]*(?:export[ \\t]+)?" + key + "[ \\t]*=.*$",
      "gm",
    );
    const matches = text.match(pattern) || [];
    require_value(
      matches.length === (Object.hasOwn(env, key) ? 1 : 0),
      "Duplicate or unsupported setting " + key,
    );
    require_value(
      !matches.length || parseEnv(matches[0])[key] === env[key],
      "Multiline settings must be edited manually",
    );
    const line = `${key}='${value}'`;
    text = matches.length
      ? text.replace(pattern, () => line)
      : text + (text.endsWith("\n") ? "" : "\n") + line + "\n";
  }
  const result = parseEnv(text);
  for (const [key, value] of Object.entries({ ...env, ...updates }))
    require_value(result[key] === value, "Unexpected setting change " + key);
  return { text, selected };
}

function main() {
  const args = process.argv.slice(2),
    options = {};
  require_value(
    args.length % 2 === 0,
    "Expected --local URL --members URL,URL [--credential-peer URL]",
  );
  for (let i = 0; i < args.length; i += 2) {
    require_value(
      ["--local", "--members", "--credential-peer"].includes(args[i]) &&
        !Object.hasOwn(options, args[i]),
      "Unknown or repeated argument",
    );
    options[args[i]] = args[i + 1];
  }
  require_value(
    options["--local"] && options["--members"],
    "Supply --local and --members, including this server",
  );
  const root = path.resolve(import.meta.dirname, ".."),
    file = path.join(root, ".env");
  const source = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const { text, selected } = mesh_group_settings(source, {
    local: options["--local"],
    members: options["--members"].split(","),
    credential_peer: options["--credential-peer"],
  });
  if (text === source)
    return console.log("Mesh group configuration is already current.");
  if (fs.existsSync(file))
    fs.copyFileSync(
      file,
      file + ".mesh-group-backup-" + randomUUID(),
      fs.constants.COPYFILE_EXCL,
    );
  const temporary = file + ".mesh-group-" + randomUUID();
  fs.writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
  fs.renameSync(temporary, file);
  console.log(
    `Saved ${selected.length + 1}-server mesh group. Recreate through the installed deployment workflow to load it.`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
