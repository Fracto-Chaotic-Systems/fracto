import fs from "node:fs/promises";
import path from "node:path";
import { durable_replace } from "./DurableFile.js";
import { MeshInventory } from "./Inventory.js";

export const MESH_VALIDATION_VERSION = 1;

/** One service-owned writer. A failed append poisons further writes until reopen. */
export class InventoryJournal {
  constructor(root, source_identity) {
    this.root = root;
    this.source_identity = source_identity;
    this.snapshot_file = path.join(root, "inventory.json");
    this.journal_file = path.join(root, "inventory.journal.ndjson");
    this.inventory = new MeshInventory(source_identity);
    this.pending = new Set();
    this.signatures = new Map();
    this.validations = new Map();
    this.sequence = 0;
  }

  apply(event) {
    if (event.type === "begin") {
      // Validate through the same shortcode path contract without mutating presence.
      this.inventory.has(event.short_code);
      this.pending.add(event.short_code);
      this.validations.delete(event.short_code);
      const current = this.inventory.get(event.short_code);
      if (current) this.inventory.upsert({ ...current, status: "invalid" });
    } else if (event.type === "observe") {
      if (event.record) this.inventory.upsert(event.record);
      else this.inventory.remove(event.short_code);
      if (event.signature)
        this.signatures.set(event.short_code, event.signature);
      else this.signatures.delete(event.short_code);
      if (event.complete) this.pending.delete(event.short_code);
      const receipt = this.validations.get(event.short_code);
      if (receipt && !this.matches_validation(event.short_code, receipt))
        this.validations.delete(event.short_code);
    } else if (event.type === "validated") {
      this.inventory.has(event.short_code);
      const receipt = {
        version: event.version,
        namespace: event.namespace,
        sha256: event.sha256,
      };
      if (this.matches_validation(event.short_code, receipt))
        this.validations.set(event.short_code, receipt);
      else this.validations.delete(event.short_code);
    } else throw new Error("Invalid mesh inventory event");
  }

  matches_validation(code, receipt) {
    const record = this.inventory.get(code);
    return (
      receipt?.version === MESH_VALIDATION_VERSION &&
      record?.status === "ready" &&
      !this.pending.has(code) &&
      receipt.namespace === this.inventory.namespace &&
      receipt.namespace === record.namespace &&
      receipt.sha256 === record.sha256 &&
      /^[a-f0-9]{64}$/.test(receipt.sha256 || "")
    );
  }

  async load() {
    let snapshot;
    try {
      snapshot = JSON.parse(await fs.readFile(this.snapshot_file, "utf8"));
    } catch (error) {
      this.validations.clear();
      if (error.code === "ENOENT") return false;
      return false;
    }
    try {
      if (
        snapshot.schema_version !== 1 ||
        !Number.isSafeInteger(snapshot.sequence) ||
        snapshot.sequence < 0 ||
        !Array.isArray(snapshot.pending) ||
        !Array.isArray(snapshot.signatures)
      )
        throw new Error("Invalid snapshot");
      this.inventory = MeshInventory.restore(
        this.source_identity,
        snapshot.inventory,
      );
      this.sequence = snapshot.sequence;
      this.pending = new Set(snapshot.pending);
      for (const code of this.pending) this.inventory.has(code);
      this.signatures = new Map(snapshot.signatures);
      this.validations = new Map(snapshot.validations || []);
      for (const [code, receipt] of this.validations)
        if (!this.matches_validation(code, receipt))
          this.validations.delete(code);
      let journal = "";
      try {
        journal = await fs.readFile(this.journal_file, "utf8");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      for (const line of journal.split("\n")) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (!Number.isSafeInteger(event.sequence) || event.sequence < 1)
          throw new Error("Invalid sequence");
        if (event.sequence <= snapshot.sequence) continue; // snapshot published before journal truncation
        if (event.sequence !== this.sequence + 1)
          throw new Error("Mesh journal sequence gap");
        this.apply(event);
        this.sequence = event.sequence;
      }
      return true;
    } catch {
      // Preserve any validated prefix as a baseline for monotonic revisions;
      // a forced disk reconciliation replaces every observation before serving.
      this.pending.clear();
      this.signatures.clear();
      this.validations.clear();
      return false;
    }
  }

  async append(event) {
    return this.append_many([event]);
  }
  /** One durable barrier for a bounded set of already ordered owner events. */
  async append_many(events) {
    if (this.failure) throw this.failure;
    if (!events.length) return;
    const batch = events.map((event, i) => ({
      ...event,
      sequence: this.sequence + i + 1,
    }));
    let handle;
    try {
      handle = await fs.open(this.journal_file, "a");
      await handle.writeFile(
        batch.map((event) => JSON.stringify(event) + "\n").join(""),
      );
      await handle.sync();
      await handle.close();
      handle = null;
    } catch (error) {
      this.failure = error;
      throw error;
    } finally {
      await handle?.close().catch(() => {});
    }
    try {
      for (const event of batch) {
        this.apply(event);
        this.sequence = event.sequence;
      }
    } catch (error) {
      this.failure = error;
      throw error;
    }
  }

  async checkpoint() {
    if (this.failure) throw this.failure;
    await durable_replace(
      this.snapshot_file,
      JSON.stringify({
        schema_version: 1,
        sequence: this.sequence,
        inventory: this.inventory.snapshot(),
        pending: [...this.pending],
        signatures: [...this.signatures],
        validations: [...this.validations],
      }) + "\n",
    );
    await durable_replace(this.journal_file, "");
  }
}
