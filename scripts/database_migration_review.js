import fs from "node:fs";
import crypto from "node:crypto";
import { migration_checksums } from "@fracto/sdk/utils/MigrationChecksums.js";

// H4 only updates an initialized database. Bind approval to its identity,
// exact applied history and reviewed SQL, then recheck under the schema lock.
export async function review_migrations(connection, database, migration_paths) {
  const [[server]] = await connection.query(
    "SELECT @@server_uuid AS server_id, DATABASE() AS db",
  );
  if (!server.server_id || server.db !== database)
    throw Error("Unknown database identity");
  const [rows] = await connection.query(
    "SELECT version, checksum FROM fracto_schema_migrations ORDER BY version",
  );
  const applied = new Map(rows.map((r) => [r.version, r.checksum]));
  if (
    !applied.has("001_baseline.sql") ||
    rows.some((r) => !migration_paths.has(r.version))
  )
    throw Error("Unknown migration baseline");
  const fingerprint = (value) =>
    crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const pending = [];
  const files = [...migration_paths.keys()].map((name) => {
    const sql = fs.readFileSync(migration_paths.get(name));
    const { accepted, canonical } = migration_checksums(sql);
    if (applied.has(name)) {
      if (!accepted.has(applied.get(name))) throw Error("Applied SQL changed");
    } else {
      if (/^--\s*FRACTO-BACKUP-REFRESH:/im.test(sql.toString()))
        throw Error("Backup refresh requires manual review");
      pending.push(name);
    }
    return [name, canonical];
  });
  const id = fingerprint([server.server_id, database]);
  return {
    id,
    pending,
    schema: fingerprint(files),
    review: fingerprint([id, rows, files]),
  };
}
