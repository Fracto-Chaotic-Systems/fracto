import { dependency_fields } from "./Dependencies.js";
import { MeshInventory } from "./Inventory.js";

/** Indexed inventory. All large enumerations use keyset pages, never OFFSET/all(). */
export class SqliteMeshInventory {
  constructor(db, identity, meta) {
    this.db = db;
    this.meta = meta;
    this.validator = new MeshInventory(identity);
    this.namespace = this.validator.namespace;
    this.profile = this.validator.profile;
    this.windowed = this.validator.windowed;
    this.statements = new Map();
    this.hasDependencies = meta.get("schema") === 2;
    // A repair is a stale observation of an existing window in this namespace.
    // Older formats and invalid files need the separate migration audit.
    if (this.hasDependencies) {
      db.exec(`CREATE TABLE IF NOT EXISTS mesh_repairs(
        ns TEXT, code TEXT, level INTEGER, attempts INTEGER DEFAULT 0,
        retry_at INTEGER DEFAULT 0, reason TEXT,
        PRIMARY KEY(ns,code)) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS repair_due ON mesh_repairs(ns,level,retry_at,code);`);
      if (!meta.get("repairs_initialized")) {
        db.exec(`INSERT OR IGNORE INTO mesh_repairs(ns,code,level)
          SELECT namespace,code,level FROM meshes WHERE status='stale' AND dependency_current=0`);
        meta.set("repairs_initialized", true);
      }
    }
    const columns = [
      "code",
      "level",
      "namespace",
      "bytes",
      "sha256",
      "status",
      "left_x",
      "right_x",
      "top_y",
      "bottom_y",
    ];
    if (this.hasDependencies)
      columns.push("neighbor_mask", "window_sha256", "dependency_current");
    this.write = this.db.prepare(`INSERT INTO meshes(${columns.join(",")})
      VALUES(${columns.map(() => "?").join(",")}) ON CONFLICT(code) DO UPDATE SET
      ${columns
        .slice(2)
        .map((name) => name + "=excluded." + name)
        .join(",")}`);
  }
  sql(text) {
    if (!this.statements.has(text))
      this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text);
  }
  get epoch() {
    return this.meta.get("epoch");
  }
  get revision() {
    return this.meta.get("revision");
  }
  copy(row) {
    if (!row) return null;
    return {
      short_code: row.code,
      level: row.level,
      namespace: row.namespace,
      compressed_bytes: row.bytes,
      sha256: row.sha256,
      ...dependency_fields(row, this.profile),
      status:
        row.status === "invalid"
          ? "invalid"
          : row.status === "ready" &&
              row.namespace === this.namespace &&
              (!this.windowed || row.dependency_current === 1)
            ? "ready"
            : "stale",
      bounds: {
        left: row.left_x,
        right: row.right_x,
        top: row.top_y,
        bottom: row.bottom_y,
      },
    };
  }
  get(code) {
    // Reuse the public shortcode validator without populating a second inventory.
    this.validator.has(code);
    return this.copy(this.sql("SELECT * FROM meshes WHERE code=?").get(code));
  }
  has(code) {
    return this.get(code) !== null;
  }
  has_ready(code) {
    return this.get(code)?.status === "ready";
  }
  adjust(record, direction) {
    if (!record) return;
    this.sql(
      `INSERT INTO mesh_counts(level,namespace,status,total,bytes) VALUES(?,?,?,?,?)
      ON CONFLICT(level,namespace,status) DO UPDATE SET total=total+excluded.total, bytes=bytes+excluded.bytes`,
    ).run(
      record.level,
      record.namespace || "",
      record.status === "invalid"
        ? "invalid"
        : record.dependency_current === false
          ? "stale"
          : "ready",
      direction,
      direction * record.compressed_bytes,
    );
  }
  upsert(input) {
    this.validator.upsert(input);
    const next = this.validator.get(input.short_code);
    this.validator.remove(input.short_code);
    const old = this.get(next.short_code);
    if (
      old &&
      old.namespace === next.namespace &&
      old.sha256 === next.sha256 &&
      old.neighbor_mask === next.neighbor_mask &&
      old.window_sha256 === next.window_sha256 &&
      old.dependency_current === next.dependency_current &&
      old.compressed_bytes === next.compressed_bytes &&
      (old.status === "invalid") === (next.status === "invalid")
    )
      return false;
    this.adjust(old, -1);
    this.write.run(
      next.short_code,
      next.level,
      next.namespace,
      next.compressed_bytes,
      next.sha256,
      next.status === "invalid"
        ? "invalid"
        : next.dependency_current === false
          ? "stale"
          : "ready",
      next.bounds.left,
      next.bounds.right,
      next.bounds.top,
      next.bounds.bottom,
      ...(this.hasDependencies
        ? [
            next.neighbor_mask ?? null,
            next.window_sha256 ?? null,
            next.dependency_current == null
              ? null
              : Number(next.dependency_current),
          ]
        : []),
    );
    // Commit queue changes in the inventory journal transaction, including
    // index activation, peer writes and recovery of interrupted publications.
    if (this.hasDependencies) {
      if (
        old &&
        (old.namespace !== next.namespace ||
          old.sha256 !== next.sha256 ||
          next.status === "invalid" ||
          next.dependency_current !== false)
      )
        this.sql("DELETE FROM mesh_repairs WHERE ns=? AND code=?").run(
          old.namespace,
          next.short_code,
        );
      if (next.dependency_current === false && next.status !== "invalid")
        this.sql(
          "INSERT OR IGNORE INTO mesh_repairs(ns,code,level) VALUES(?,?,?)",
        ).run(next.namespace, next.short_code, next.level);
    }
    this.adjust(next, 1);
    this.meta.set("revision", this.revision + 1);
    return true;
  }
  remove(code) {
    const old = this.get(code);
    if (!old) return false;
    this.adjust(old, -1);
    if (this.hasDependencies)
      this.sql("DELETE FROM mesh_repairs WHERE ns=? AND code=?").run(
        old.namespace,
        code,
      );
    this.sql("DELETE FROM meshes WHERE code=?").run(code);
    this.meta.set("revision", this.revision + 1);
    return true;
  }
  page(after = "", limit = 1024) {
    if (
      (after !== "" && !/^[0-3]{2,34}$/.test(after)) ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 4096
    )
      throw Error("Invalid mesh page");
    return this.sql(
      "SELECT * FROM meshes WHERE code>? ORDER BY code COLLATE BINARY LIMIT ?",
    )
      .all(after, limit)
      .map((row) => this.copy(row));
  }
  *entries() {
    let after = "";
    for (;;) {
      const rows = this.page(after);
      if (!rows.length) return;
      for (const row of rows) yield row;
      after = rows.at(-1).short_code;
    }
  }
  snapshot() {
    if (this.summary().total > 10000)
      throw Error("Use inventory pages instead of a whole snapshot");
    return {
      epoch: this.epoch,
      revision: this.revision,
      records: [...this.entries()].map(
        ({
          short_code,
          namespace,
          compressed_bytes,
          sha256,
          status,
          ...rest
        }) => ({
          ...dependency_fields(rest, this.profile),
          short_code,
          namespace,
          compressed_bytes,
          sha256,
          status: status === "invalid" ? "invalid" : "ready",
        }),
      ),
    };
  }
  summary() {
    const empty = () => ({
      total: 0,
      ready: 0,
      stale: 0,
      invalid: 0,
      compressed_bytes: 0,
    });
    const result = {
      profile: this.profile,
      inventory_epoch: this.epoch,
      revision: this.revision,
      namespace: this.namespace,
      ...empty(),
      levels: [],
    };
    const levels = new Map();
    for (const row of this.sql(
      `SELECT level,SUM(total) AS total,SUM(bytes) AS bytes,
      SUM(CASE WHEN status='invalid' THEN total ELSE 0 END) AS invalid,
      SUM(CASE WHEN status='ready' AND namespace=? THEN total ELSE 0 END) AS ready,
      SUM(CASE WHEN status!='invalid' AND (status!='ready' OR namespace!=?) THEN total ELSE 0 END) AS stale
      FROM mesh_counts WHERE total>0 GROUP BY level ORDER BY level`,
    ).all(this.namespace, this.namespace)) {
      const level = levels.get(row.level) || { level: row.level, ...empty() };
      levels.set(row.level, level);
      for (const target of [result, level]) {
        target.total += row.total;
        for (const status of ["ready", "stale", "invalid"])
          target[status] += row[status];
        target.compressed_bytes += row.bytes;
      }
    }
    result.levels = [...levels.values()];
    return result;
  }
  tiles_in_scope(
    level,
    focal,
    scope,
    aspect = 1,
    { include_unavailable = false, mirror_y = true, limit = Infinity } = {},
  ) {
    if (
      !Number.isSafeInteger(level) ||
      level < 2 ||
      level > 34 ||
      !Number.isFinite(focal?.x) ||
      !Number.isFinite(focal?.y) ||
      !Number.isFinite(scope) ||
      scope <= 0 ||
      !Number.isFinite(aspect) ||
      aspect <= 0 ||
      (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0))
    )
      throw Error("Invalid mesh inventory viewport");
    const left = focal.x - scope / 2,
      right = focal.x + scope / 2,
      bottom = focal.y - (scope * aspect) / 2,
      top = focal.y + (scope * aspect) / 2;
    if (![left, right, bottom, top].every(Number.isFinite))
      throw Error("Invalid mesh inventory viewport");
    // The x range uses the level/x index; the bounded result is sorted like MeshInventory.
    const rows = this.sql(
      `SELECT * FROM meshes WHERE level=? AND left_x>? AND left_x<? AND
      (bottom_y<? AND top_y>? OR (? AND bottom_y>=0 AND bottom_y<? AND top_y>?)) AND
      (? OR (status='ready' AND namespace=?)) ORDER BY left_x,top_y DESC LIMIT ?`,
    ).all(
      level,
      left - 2 ** (2 - level),
      right,
      top,
      bottom,
      Number(mirror_y),
      -bottom,
      -top,
      Number(include_unavailable),
      this.namespace,
      limit === Infinity ? -1 : limit + 1,
    );
    if (rows.length > limit)
      throw Object.assign(Error("Mesh query limit exceeded"), {
        code: "MESH_QUERY_LIMIT",
      });
    return rows.map((row) => this.copy(row));
  }
}
