// Isolated benchmark preparation, never called by application initialization.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
export async function prepare_aged_spool(directory, service) {
  await fs.mkdir(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, `${service}-spool.sqlite`));
  try {
    db.exec(
      "PRAGMA synchronous=FULL; PRAGMA auto_vacuum=INCREMENTAL; CREATE TABLE batches(id TEXT PRIMARY KEY,created INTEGER,body TEXT); CREATE INDEX pending_batches ON batches(created)",
    );
    const insert = db.prepare(
      "INSERT INTO batches VALUES(?,?,zeroblob(60000))",
    );
    db.exec("BEGIN IMMEDIATE");
    for (let i = 0; i < 3500; i++)
      insert.run(randomUUID(), Date.now() - 86400000);
    db.exec("COMMIT");
    // A healthy spool after a long outage has acknowledged rows and reusable
    // pages. Leave its grown file in place, not expired fake events to replay.
    db.exec("DELETE FROM batches");
  } finally {
    db.close();
  }
  return (await fs.stat(path.join(directory, `${service}-spool.sqlite`))).size;
  return (await fs.stat(path.join(directory, `${service}-spool.sqlite`))).size;
}
export function compact_aged_spool(directory, service) {
  const db = new DatabaseSync(path.join(directory, `${service}-spool.sqlite`));
  try {
    db.exec("PRAGMA synchronous=FULL; VACUUM");
  } finally {
    db.close();
  }
}
