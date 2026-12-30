import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { MESH_DIRECTORY, mesh_relative_path } from "@fracto/sdk/terrain/Paths.js";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import { decode_terrain_mesh_v3 } from "@fracto/sdk/terrain/MeshV3Node.js";
import { create_window_reader_v3 } from "@fracto/sdk/terrain/Window.js";
import { validate_mesh_source_v3 } from "@fracto/sdk/terrain/MeshV3.js";
import { MAX_COMPACT_BYTES } from "@fracto/sdk/terrain/CompactMesh.js";
import { MESH_VALIDATION_VERSION } from "@fracto/sdk/terrain/InventoryJournal.js";

// stdout is the complete JSON snapshot. Never start the writable inventory owner.
const root = process.argv[2] || MESH_DIRECTORY;
const identity = {
  source_generation:
    process.argv[3] ||
    process.env.FRACTO_TILE_SOURCE_GENERATION ||
    "remote-default",
};
const namespace = terrain_namespace(identity);
const { layout } = JSON.parse(
  fs.readFileSync(path.join(root, ".fracto-mesh-store.json")),
);
const db = new DatabaseSync(path.join(root, "inventory.sqlite"), {
  readOnly: true,
});
db.exec("PRAGMA query_only=ON; BEGIN");
const meta = Object.fromEntries(
  db
    .prepare("SELECT key,value FROM inventory_values WHERE collection='meta'")
    .all()
    .map((r) => [r.key, JSON.parse(r.value)]),
);
if (!meta.initialized || meta.schema !== 1)
  throw Error("Expected initialized mesh inventory");
const pending = db
  .prepare("SELECT key FROM inventory_values WHERE collection='pending'")
  .all()
  .map((r) => r.key);
const records = db
  .prepare(
    `SELECT code,level,namespace,bytes,sha256,status,v.value as receipt FROM meshes
LEFT JOIN inventory_values v ON v.collection='validations' AND v.key=code ORDER BY code`,
  )
  .all();
db.exec("COMMIT");
db.close();
const files = new Set();
let backups = 0;
function scan(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const name = path.posix.join(dir, entry.name);
    if (entry.isDirectory() && /^(L\d\d|[0-3]{4})$/.test(entry.name))
      scan(name);
    if (entry.isFile() && /^[0-3]+\.gz$/.test(entry.name)) files.add(name);
    if (entry.isFile() && entry.name.includes(".gz.pre-portable-")) backups++;
  }
}
scan("");
const levels = {},
  groups = new Map(),
  missing = [];
let bytes = 0,
  receipts = 0;
const waiting = new Set(pending);
for (const r of records) {
  const l = (levels[r.level] ??= { ready: 0, invalid: 0, stale: 0, bytes: 0 });
  r.status =
    r.status === "invalid"
      ? "invalid"
      : r.namespace === namespace
        ? "ready"
        : "stale";
  l[r.status]++;
  l.bytes += r.bytes;
  bytes += r.bytes;
  const receipt = JSON.parse(r.receipt);
  r.receipt = !!(
    receipt?.version === MESH_VALIDATION_VERSION &&
    receipt.namespace === namespace &&
    receipt.sha256 === r.sha256 &&
    /^[a-f0-9]{64}$/.test(r.sha256) &&
    r.status === "ready" &&
    !waiting.has(r.code)
  );
  if (r.receipt) receipts++;
  const rel = mesh_relative_path(r.code, layout);
  if (layout === "shortcode")
    r.source_present =
      fs
        .statSync(path.join(root, "..", rel), { throwIfNoEntry: false })
        ?.isFile() ?? false;
  if (!files.delete(rel)) missing.push(r.code);
  else if (r.status !== "invalid" && !waiting.has(r.code)) {
    const key = [r.namespace, r.level, r.source_present].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
}
const samples = [];
for (const group of groups.values()) {
  for (const r of new Set([
    group[0],
    group[Math.floor(group.length / 2)],
    group.at(-1),
  ])) {
    const result = {
      code: r.code,
      status: r.status,
      source_present: r.source_present,
    };
    samples.push(result);
    try {
      const rel = mesh_relative_path(r.code, layout);
      const data = fs.readFileSync(path.join(root, rel));
      if (
        data.length !== r.bytes ||
        createHash("sha256").update(data).digest("hex") !== r.sha256
      )
        throw Error("checksum mismatch");
      result.checksum = true;
      const { metadata } = await decode_terrain_mesh_v3(data);
      result.generation = metadata.source_generation;
      if (metadata.short_code !== r.code || metadata.namespace !== r.namespace ||
          metadata.namespace !== namespace || metadata.source_generation !== identity.source_generation)
        throw Error("inventory mismatch");
      result.envelope = true;
      if (r.source_present) {
        const codes = new Set([r.code, ...metadata.slots.filter(Boolean).map(slot => slot.short_code)]);
        const read = create_window_reader_v3({
          ...identity, has: code => codes.has(code),
          read_tile: code => JSON.parse(gunzipSync(
            fs.readFileSync(path.join(root, "..", mesh_relative_path(code, layout))),
            {maxOutputLength: 16777216}
          )),
        });
        await validate_mesh_source_v3(gunzipSync(data, {maxOutputLength: MAX_COMPACT_BYTES}), await read(r.code));
        result.numerical = true;
      }
    } catch (e) {
      result.error = e.code || e.message;
    }
  }
}
const summary = {
  identity,
  namespace,
  layout,
  meta,
  total: records.length,
  bytes,
  receipts,
  levels,
  pending,
  missing,
  unindexed: [...files],
  backups,
  samples,
};
console.log(JSON.stringify({ summary, records }));
