import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes } from "node:crypto";
import { configuration_descriptor, configuration_error, validate_configuration_value } from "@fracto/sdk/utils/ServerConfiguration.js";

/** Root-owned installation settings, independent of service application data. */
export class ServerConfigurationStore {
  constructor(directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    this.directory = directory;
    const file = path.join(directory, "configuration.sqlite");
    this.db = new DatabaseSync(file);
    fs.chmodSync(file, 0o600);
    this.db.exec("PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS installation (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL)");
    this.db.prepare("INSERT OR IGNORE INTO installation VALUES (1, ?)").run(JSON.stringify({
      server_id: randomUUID(), revision: randomUUID(), digest_key: randomBytes(32).toString("hex"), overrides: {}, operations: {}, grants: {}, pairing: null,
    }));
    // Upgrade stores initialized during an earlier bootstrap without changing
    // installation identity, saved overrides or grants.
    if (!this.read().digest_key) this.update(state => { state.digest_key ||= randomBytes(32).toString("hex"); });
  }
  read() {
    try {
      const state = JSON.parse(this.db.prepare("SELECT document FROM installation WHERE id=1").get().document);
      if (!state.server_id || !state.revision || !state.overrides || !state.operations || !state.grants) throw Error();
      return state;
    } catch { throw Error("Invalid server configuration store; refusing to ignore saved policy"); }
  }
  update(callback) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const state = this.read(), result = callback(state);
      this.db.prepare("UPDATE installation SET document=? WHERE id=1").run(JSON.stringify(state));
      this.db.exec("COMMIT"); return result;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  close() { this.db.close(); }
}

export function apply_startup_configuration(store, env) {
  const deployment = { ...env };
  for (const [name, override] of Object.entries(store.read().overrides)) {
    const descriptor = configuration_descriptor(name);
    if (descriptor.read_only || descriptor.apply === "build" || !override ||
        validate_configuration_value(descriptor, override.value)) throw configuration_error("saved_configuration_is_locked_or_invalid", 503);
    if (override.value === null) delete env[name]; else env[name] = override.value;
  }
  return deployment;
}
