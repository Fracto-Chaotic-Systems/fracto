import { store_profile, TERRAIN_MESH_PROFILE_V2 } from "./Profile.js";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { InventoryJournal } from "./InventoryJournal.js";
import { SqliteCollection } from "./SqliteCollections.js";
import { SqliteMeshInventory } from "./SqliteInventory.js";
import { migrate_inventory } from "./InventoryMigration.js";

export class SqliteInventoryJournal {
  constructor(root, source_identity) {
    this.root = root;
    this.source_identity = source_identity;
    const profile = store_profile(source_identity);
    this.db = new DatabaseSync(path.join(root, "inventory.sqlite"));
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA cache_size=-32768;
      PRAGMA temp_store=FILE; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS inventory_values(collection TEXT,key TEXT,value TEXT,PRIMARY KEY(collection,key)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS meshes(code TEXT PRIMARY KEY,level INTEGER,namespace TEXT,bytes INTEGER,sha256 TEXT,status TEXT,
        left_x REAL,right_x REAL,top_y REAL,bottom_y REAL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS meshes_spatial ON meshes(level,left_x,top_y DESC);
      CREATE TABLE IF NOT EXISTS mesh_counts(level INTEGER,namespace TEXT,status TEXT,total INTEGER,bytes INTEGER,
        PRIMARY KEY(level,namespace,status)) WITHOUT ROWID;`);
    this.meta = new SqliteCollection(this.db, "meta");
    if (
      this.meta.get("mesh_retirement") &&
      profile !== TERRAIN_MESH_PROFILE_V2
    ) {
      this.db.close();
      throw Error("Accepted mesh store requires the windowed profile");
    }
    if (this.meta.get("schema") === undefined) {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        for (const [key, value] of Object.entries({
          schema: 1,
          epoch: randomUUID(),
          revision: 0,
          sequence: 0,
          initialized: false,
        }))
          this.meta.set(key, value);
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
    if (this.meta.get("schema") === 1 && profile.version >= 2) {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.db.exec(`ALTER TABLE meshes ADD COLUMN neighbor_mask INTEGER;
          ALTER TABLE meshes ADD COLUMN window_sha256 TEXT;
          ALTER TABLE meshes ADD COLUMN dependency_current INTEGER;`);
        this.meta.set("schema", 2);
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
    if (![1, 2].includes(this.meta.get("schema")))
      throw Error("Unsupported SQLite inventory schema");
    this.inventory = new SqliteMeshInventory(
      this.db,
      source_identity,
      this.meta,
    );
    this.sources = new SqliteCollection(this.db, "window-sources");
    this.intents = new SqliteCollection(this.db, "intents");
    this.pending = new SqliteCollection(this.db, "pending");
    this.signatures = new SqliteCollection(this.db, "signatures");
    this.validations = new SqliteCollection(this.db, "validations");
  }
  get sequence() {
    return this.meta.get("sequence");
  }
  apply(event) {
    InventoryJournal.prototype.apply.call(this, event);
    if (
      event.type === "validated" &&
      event.recovered &&
      this.inventory.profile.version === 3 &&
      this.validations.has(event.short_code)
    ) {
      this.db
        .prepare(
          "INSERT OR REPLACE INTO inventory_values(collection,key,value) VALUES('recovered-outbox',?,?)",
        )
        .run(event.short_code, event.sha256);
    }
  }
  matches_validation(code, receipt) {
    return InventoryJournal.prototype.matches_validation.call(
      this,
      code,
      receipt,
    );
  }
  async load() {
    if (this.meta.get("initialized")) return true;
    try {
      return await migrate_inventory(
        this,
        path.join(this.root, "inventory.json"),
        path.join(this.root, "inventory.journal.ndjson"),
      );
    } catch (error) {
      // Invalid legacy metadata is reconstructible; keep its files and scan meshes.
      this.migration_error = error.message;
      return false;
    }
  }
  async append(event) {
    return this.append_many([event]);
  }
  async append_many(events) {
    if (this.failure) throw this.failure;
    if (!events.length) return;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const event of events) {
        this.apply(event);
        this.meta.set("sequence", this.sequence + 1);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      this.failure = error;
      throw error;
    }
  }
  async checkpoint() {
    if (this.failure) throw this.failure;
    this.meta.set("initialized", true);
    this.db.exec("PRAGMA wal_checkpoint(PASSIVE)");
  }
  begin_scan() {
    this.db.exec(
      "DROP TABLE IF EXISTS temp.scan_seen;CREATE TEMP TABLE scan_seen(code TEXT PRIMARY KEY) WITHOUT ROWID",
    );
    this.scan_insert = this.db.prepare(
      "INSERT OR IGNORE INTO temp.scan_seen VALUES(?)",
    );
  }
  mark_seen(code) {
    this.scan_insert.run(code);
  }
  *unseen_codes() {
    let after = "";
    const query = this.db
      .prepare(`SELECT m.code FROM meshes m LEFT JOIN temp.scan_seen s ON s.code=m.code
      WHERE m.code>? AND s.code IS NULL ORDER BY m.code LIMIT 1024`);
    for (;;) {
      const rows = query.all(after);
      if (!rows.length) return;
      for (const row of rows) yield row.code;
      after = rows.at(-1).code;
    }
  }
  end_scan() {
    this.db.exec("DROP TABLE IF EXISTS temp.scan_seen");
  }
  close() {
    this.db.close();
  }
}
