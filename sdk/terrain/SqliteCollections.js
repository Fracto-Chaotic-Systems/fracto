/** Small Map/Set-compatible facades backed by indexed rows, not JavaScript maps. */
export class SqliteCollection {
  constructor(db, name) {
    this.db = db;
    this.name = name;
    this.read = db.prepare(
      "SELECT value FROM inventory_values WHERE collection=? AND key=?",
    );
    this.write = db.prepare(
      "INSERT INTO inventory_values VALUES(?,?,?) ON CONFLICT(collection,key) DO UPDATE SET value=excluded.value",
    );
    this.erase = db.prepare(
      "DELETE FROM inventory_values WHERE collection=? AND key=?",
    );
  }
  get(key) {
    const row = this.read.get(this.name, key);
    return row ? JSON.parse(row.value) : undefined;
  }
  set(key, value) {
    this.write.run(this.name, key, JSON.stringify(value));
    return this;
  }
  add(key) {
    return this.set(key, true);
  }
  has(key) {
    return this.get(key) !== undefined;
  }
  delete(key) {
    return Boolean(this.erase.run(this.name, key).changes);
  }
  clear() {
    this.db
      .prepare("DELETE FROM inventory_values WHERE collection=?")
      .run(this.name);
  }
  get size() {
    return this.db
      .prepare("SELECT count(*) AS n FROM inventory_values WHERE collection=?")
      .get(this.name).n;
  }
  *[Symbol.iterator]() {
    let after = "";
    const query = this.db.prepare(
      "SELECT key,value FROM inventory_values WHERE collection=? AND key>? ORDER BY key LIMIT 1024",
    );
    for (;;) {
      const rows = query.all(this.name, after);
      if (!rows.length) return;
      for (const row of rows)
        yield this.name === "pending"
          ? row.key
          : [row.key, JSON.parse(row.value)];
      after = rows.at(-1).key;
    }
  }
}
