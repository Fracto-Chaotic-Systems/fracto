import fs from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { internal_service_headers } from "@fracto/sdk/utils/ServiceAuthorization.js";

// Run inside the tiles deployment. Input is the read-only audit JSON.
// Each output journal belongs to a single inventory snapshot and action.
const [file, action = "plan", output, limitArg = "32"] = process.argv.slice(2);
const limit = Number(limitArg);
if (
  !file ||
  !output ||
  !["plan", "inspect", "apply", "rollback"].includes(action) ||
  !Number.isSafeInteger(limit) ||
  limit < 1
)
  throw Error(
    "Usage: node scripts/recover_mesh_inventory.mjs AUDIT.json plan|inspect|apply|rollback OUTPUT.ndjson [limit]",
  );
const { records, summary } = JSON.parse(await fs.readFile(file, "utf8"));
const {
  namespace,
  meta: { epoch, revision },
} = summary;
if (
  (summary.meta.schema ?? 1) !== 1 ||
  (summary.identity?.terrain_profile?.version ?? 1) !== 1
)
  throw Error("Legacy recovery requires a v1 audit");
if (records.length !== summary.total || !namespace || !epoch)
  throw Error("Incomplete inventory snapshot");
const candidates = records
  .filter((r) => r.status === "stale")
  .sort((a, b) => Number(!!b.source_present) - Number(!!a.source_present));
const levels = {},
  done = new Set();
function account(row) {
  if (
    row.epoch !== epoch ||
    row.revision !== revision ||
    row.target !== namespace ||
    row.action !== action
  )
    throw Error("Output journal belongs to another run");
  if (done.has(row.code)) throw Error("Duplicate journal record");
  done.add(row.code);
  const level = (levels[row.code.length] ??= {});
  level[row.state] = (level[row.state] || 0) + 1;
}
const previous = await fs.readFile(output, "utf8").catch((e) => {
  if (e.code !== "ENOENT") throw e;
  return "";
});
for (const line of previous.split("\n")) if (line) account(JSON.parse(line));
if (previous && !previous.endsWith("\n"))
  throw Error("Incomplete output journal");
const url =
  "http://127.0.0.1:" +
  Number(process.env.FRACTO_TILES_PORT || 3004) +
  "/internal/mesh-recovery";
if (action !== "plan" && !process.env.FRACTO_INTERNAL_SERVICE_TOKEN)
  throw Error("Private service token required");
const request = async (rows) => {
  const response = await fetch(url, {
    method: "POST",
    headers: internal_service_headers({ "content-type": "application/json" }),
    body: JSON.stringify({
      action,
      codes: rows.map((r) => r.code),
      checksums: Object.fromEntries(rows.map((r) => [r.code, r.sha256])),
      namespace,
      epoch,
    }),
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok)
    throw Error(
      "Recovery stopped at " + rows[0].code + " (HTTP " + response.status + ")",
    );
  return response.json();
};
const pending = candidates.filter((r) => !done.has(r.code)).slice(0, limit);
const journal = await fs.open(output, previous ? "a" : "ax");
try {
  for (let i = 0; i < pending.length;) {
    const count = action === "plan" ? 1024 : pending[i].source_present ? 8 : 1;
    const rows = pending.slice(i, i + count);
    i += rows.length;
    const results =
      action === "plan"
        ? rows.map((r) => ({
            code: r.code,
            state: r.source_present ? "inspect_cached" : "locate_source",
          }))
        : await request(rows);
    if (results.length !== rows.length)
      throw Error("Incomplete recovery response");
    const lines = results.map((r, index) => {
      const original = rows[index];
      if (r.code !== original.code) throw Error("Unexpected recovery response");
      const row = {
        action,
        epoch,
        revision,
        target: namespace,
        original: original.sha256,
        namespace: original.namespace,
        source_present: original.source_present,
        generation: summary.identity.source_generation,
        ...r,
      };
      account(row);
      return JSON.stringify(row) + "\n";
    });
    await journal.writeFile(lines.join(""));
    await journal.sync();
    if (action !== "plan") await delay(100);
  }
} finally {
  await journal.close();
}
console.log(
  JSON.stringify(
    {
      action,
      candidates: candidates.length,
      accounted: done.size,
      remaining: candidates.length - done.size,
      levels,
    },
    null,
    2,
  ),
);
