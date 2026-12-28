import { capture_snapshot } from "./SourceSnapshot.js";
import { window_codec } from "./WindowCodec.js";
import {
  TERRAIN_MESH_PROFILE_V2,
  store_profile,
  resolve_terrain_profile,
} from "./Profile.js";
import {
  coverage_changes,
  current_window,
  same_window,
  window_fields,
  dependency_fields,
} from "./Dependencies.js";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { decode_terrain_mesh, terrain_namespace } from "./Cache.js";
import {
  initialize_mesh_storage,
  MESH_DIRECTORY,
  MESH_LAYOUT,
  mesh_relative_path,
} from "./Paths.js";
import { InventoryJournal, validation_version } from "./InventoryJournal.js";

const signature = (stat) =>
  [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs]
    .map(String)
    .join(":");

/** Single service owner serializes all persistence; readers use inventory directly. */
export class MeshInventoryStore extends EventEmitter {
  constructor({
    root = MESH_DIRECTORY,
    layout = MESH_LAYOUT,
    source_identity,
    backend = "journal",
    window_index,
  }) {
    super();
    this.root = path.resolve(root);
    this.layout = layout;
    if (!["journal", "sqlite"].includes(backend))
      throw Error("Invalid inventory backend");
    this.backend = backend;
    const profile = store_profile(source_identity);
    if (
      window_index &&
      profile.version === 1 &&
      source_identity &&
      (Object.hasOwn(source_identity, "terrain_profile") ||
        Object.hasOwn(source_identity, "profile"))
    )
      throw Error("Window index conflicts with terrain profile");
    if (window_index)
      source_identity = {
        ...source_identity,
        terrain_profile:
          profile.version === 1 ? TERRAIN_MESH_PROFILE_V2 : profile,
      };
    this.v3 = profile.version === 3;
    this.window_index = this.v3
      ? capture_snapshot(source_identity.source_generation, window_index)
      : window_index;
    if (this.v3)
      source_identity = Object.freeze({
        ...source_identity,
        terrain_profile: profile,
        ...(source_identity.profile && { profile }),
      });
    this.source_identity = source_identity;
    this.journal =
      backend === "journal"
        ? new InventoryJournal(this.root, source_identity)
        : null;
    this.chain = Promise.resolve();
    this.staging = new Set();
  }
  get inventory() {
    return this.journal.inventory;
  }
  get migration_retired() {
    return Boolean(this.journal?.meta?.get("mesh_retirement"));
  }
  is_validated(code, sha256) {
    const receipt = this.journal.validations.get(code);
    return Boolean(
      receipt &&
      (sha256 === undefined || receipt.sha256 === sha256) &&
      this.journal.matches_validation(code, receipt),
    );
  }
  /** Caller must already hold the single-owner queue and have checked these bytes. */
  async confirm_validation_file(code, sha256) {
    const record = this.inventory.get(code);
    if (record) this.assert_window(code, record);
    if (
      record?.status !== "ready" ||
      record.sha256 !== sha256 ||
      this.journal.pending.has(code)
    )
      throw Error("Mesh changed before validation receipt publication");
    if (this.is_validated(code, sha256)) return;
    await this.journal.append({
      type: "validated",
      short_code: code,
      version: validation_version(record, this.inventory.profile),
      ...window_fields(record, this.inventory.profile),
      namespace: this.inventory.namespace,
      sha256,
    });
  }
  confirm_validation(code, sha256) {
    return this.enqueue(() => this.confirm_validation_file(code, sha256));
  }
  enqueue(operation) {
    const result = this.chain.then(operation);
    this.chain = result.catch(() => {});
    return result;
  }
  async stage(operation) {
    if (this.closing) throw Error("Inventory closing");
    const result = Promise.resolve().then(operation);
    this.staging.add(result);
    try {
      return await result;
    } finally {
      this.staging.delete(result);
    }
  }
  async close() {
    this.closing = true;
    this.emit("closing");
    await Promise.allSettled(this.staging);
    await this.chain;
    this.journal?.close?.();
  }
  async initialize() {
    await initialize_mesh_storage({
      namespace_v3: this.v3
        ? terrain_namespace(this.source_identity)
        : undefined,
      root: this.root,
      layout: this.layout,
    });
    if (this.backend === "sqlite") {
      const { SqliteInventoryJournal } =
        await import("./SqliteInventoryJournal.js");
      this.journal = new SqliteInventoryJournal(
        this.root,
        this.source_identity,
      );
    }
    const loaded = await this.journal.load();
    if (this.inventory.windowed)
      await this.activate_index(this.window_index, undefined, true);
    if (loaded) await this.recover_pending();
    else await this.reconcile({ force: true });
    return this;
  }
  activate_index(index, delta, startup = false) {
    if (this.v3)
      index = capture_snapshot(this.source_identity.source_generation, index);
    // Callers often reuse a mutable coverage set to prepare the next release.
    // Capture this release before waiting behind any queued publication.
    if (index instanceof Set) index = new Set(index);
    if (delta != null) delta = [...delta];
    return this.enqueue(async () => {
      if (!this.inventory.windowed)
        throw Error("Window activation requires a windowed profile");
      if (this.sync_owner || this.paged_sync_owner)
        throw Error("Mesh sync owns the inventory");
      if (this.v3)
        delta = startup === true ? undefined : index.changes(this.window_index);
      const changes = coverage_changes(this.inventory, index, delta);
      if (changes.length)
        await this.journal.append({ type: "coverage", changes });
      this.window_index = index;
      this.emit("coverage");
      return changes.map(([code]) => code);
    });
  }
  // V3 checks the snapshot. V2 pins trusted window sources. A v2 coverage change
  // can change membership, never the digest of a tile in this namespace.
  // Caller holds the inventory queue.
  async pin_sources(metadata) {
    const ns = this.inventory.namespace;
    if (metadata.namespace !== ns) throw Error("Mesh namespace changed");
    if (this.v3) {
      this.assert_window(metadata.short_code, metadata);
      return;
    }
    const entries = new Map(),
      affected = new Set();
    for (const { short_code, source_sha256 } of [
      metadata,
      ...metadata.slots.filter(Boolean),
    ]) {
      const key = ns + "/" + short_code,
        known = this.journal.sources.get(key);
      if (known === source_sha256) continue;
      if (known === undefined) entries.set(key, source_sha256);
      else {
        entries.set(key, null);
        affected.add(short_code);
        for (const slot of window_codec(this.inventory.profile).layout(
          short_code,
        ).slots)
          if (slot) affected.add(slot.short_code);
      }
    }
    if (entries.size) {
      const events = [{ type: "sources", entries: [...entries] }];
      for (const code of affected) {
        const row = this.inventory.get(code);
        if (
          row?.namespace === ns &&
          row.window_sha256 &&
          row.status !== "invalid"
        )
          events.push({
            type: "observe",
            short_code: code,
            record: { ...row, status: "invalid" },
          });
      }
      await this.journal.append_many(events);
    }
    if (affected.size)
      throw Object.assign(Error("mesh_source_changed"), {
        code: "mesh_source_changed",
        status: 409,
      });
  }
  sources_match(metadata) {
    if (this.v3)
      return (
        metadata.namespace === this.inventory.namespace &&
        metadata.source_generation === this.source_identity.source_generation
      );
    return [metadata, ...metadata.slots.filter(Boolean)].every(
      ({ short_code, source_sha256 }) => {
        const known = this.journal.sources.get(
          metadata.namespace + "/" + short_code,
        );
        return known === undefined || known === source_sha256;
      },
    );
  }
  assert_window(code, record) {
    if (
      this.inventory.windowed &&
      (!current_window(this.window_index, code, record) ||
        (this.v3 &&
          ((record.short_code !== undefined && record.short_code !== code) ||
            (record.profile !== undefined &&
              resolve_terrain_profile(record.profile) !==
                this.inventory.profile) ||
            (record.namespace !== undefined &&
              record.namespace !== this.inventory.namespace) ||
            (record.source_generation !== undefined &&
              record.source_generation !==
                this.source_identity.source_generation))))
    )
      throw Object.assign(Error("mesh_window_mismatch"), {
        code: "mesh_window_mismatch",
        status: 409,
      });
  }
  intent(short_code, record, local = false) {
    this.assert_window(short_code, record);
    const intent = {
      type: "begin",
      short_code,
      ...window_fields(record ?? {}, this.inventory.profile),
    };
    if (this.inventory.windowed) {
      const prior = this.inventory.get(short_code);
      if (record.sha256 !== undefined) {
        if (
          typeof record.sha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(record.sha256)
        )
          throw Error("Invalid publication digest");
        intent.target_sha256 = record.sha256;
        if (this.v3 && local) intent.local = true;
      }
      // A crash before rename can leave the stale original in place. Preserve
      // its eligibility for repair without trusting arbitrary replacement bytes.
      if (
        prior?.status === "stale" &&
        prior.namespace === this.inventory.namespace &&
        prior.window_sha256
      )
        intent.previous_sha256 = prior.sha256;
    }
    return intent;
  }
  begin(short_code, record) {
    mesh_relative_path(short_code, this.layout);
    return this.enqueue(async () => {
      const intent = this.intent(short_code, record);
      if (!this.journal.pending.has(short_code))
        await this.journal.append(intent);
      else {
        const active = this.journal.intents.get(short_code);
        if (
          !same_window(active, intent) ||
          active?.target_sha256 !== intent.target_sha256
        )
          throw Error("Conflicting publication intent");
      }
    });
  }
  observe(
    short_code,
    { complete = false, force = false, validated_sha256 = null } = {},
  ) {
    mesh_relative_path(short_code, this.layout);
    if (this.paged_sync_owner && !force && !complete && !validated_sha256)
      return Promise.resolve();
    return this.enqueue(async () => {
      if (this.paged_sync_owner && !force && !complete && !validated_sha256)
        return;
      await this.observe_file(short_code, complete, force);
      if (validated_sha256)
        await this.confirm_validation_file(short_code, validated_sha256);
    });
  }
  async observe_file(short_code, complete = false, force = true) {
    const event = await this.observation_event(short_code, complete, force);
    if (event) await this.journal.append(event);
  }
  /** Read stable on-disk state without publishing it; caller holds owner queue.
   * Used to commit a bounded publication group after all file writes settle.
   */
  async observation_event(
    short_code,
    complete = false,
    force = true,
    installed,
  ) {
    if (
      this.inventory.windowed &&
      !complete &&
      this.journal.pending.has(short_code)
    )
      return;
    const filename = path.join(
      this.root,
      mesh_relative_path(short_code, this.layout),
    );
    let record = null,
      stamp = null;
    try {
      // Atomic replacement can race retrieval observations; accept only a stable read.
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = await fs.lstat(filename, { bigint: true });
        if (!before.isFile())
          throw Object.assign(new Error("Mesh path is not a regular file"), {
            code: "EISDIR",
          });
        stamp = signature(before);
        if (
          !force &&
          stamp === this.journal.signatures.get(short_code) &&
          !(complete && this.journal.pending.has(short_code))
        )
          return;
        // A validated v3 file was just atomically renamed by this owner.
        // Reuse the verified buffer only for the exact file we flushed.
        // A different or unavailable stamp takes the usual recovery path.
        if (
          installed &&
          complete &&
          this.v3 &&
          before.ino !== 0n &&
          installed.stat?.ino === before.ino &&
          installed.stat.dev === before.dev &&
          installed.stat.size === before.size &&
          installed.stat.mtimeNs === before.mtimeNs &&
          before.size === BigInt(installed.bytes) &&
          this.journal.intents.get(short_code)?.target_sha256 ===
            installed.sha256
        ) {
          const { metadata, sha256, bytes } = installed;
          this.assert_window(short_code, metadata);
          record = {
            short_code,
            sha256,
            compressed_bytes: bytes,
            namespace: this.inventory.namespace,
            status: "ready",
            ...window_fields(metadata),
            dependency_current: true,
          };
          break;
        }
        const compressed = await fs.readFile(filename);
        const after = await fs.lstat(filename, { bigint: true });
        if (stamp !== signature(after)) {
          stamp = null;
          continue;
        }
        record = {
          short_code,
          namespace: null,
          compressed_bytes: compressed.length,
          sha256: createHash("sha256").update(compressed).digest("hex"),
          status: "invalid",
        };
        try {
          let metadata;
          if (this.inventory.windowed) {
            try {
              ({ metadata } = await window_codec(
                this.inventory.profile,
              ).inflate(compressed));
            } catch (error) {
              if (
                error.code !== "MESH_STALE" ||
                this.v3 ||
                this.migration_retired
              )
                throw error;
              // Keep structurally valid older files as stale observations.
              ({ metadata } = decode_terrain_mesh(compressed, false));
              if (metadata.namespace === this.inventory.namespace)
                throw Error("Invalid legacy namespace");
            }
          } else ({ metadata } = decode_terrain_mesh(compressed, false));
          if (
            this.inventory.windowed &&
            metadata.profile.version === this.inventory.profile.version &&
            !this.sources_match(metadata)
          )
            throw Error("Contradictory mesh source");
          if (
            metadata.short_code === short_code &&
            /^[a-f0-9]{32}$/.test(metadata.namespace || "")
          )
            record = {
              ...record,
              namespace: metadata.namespace,
              status: "ready",
              ...(this.inventory.windowed &&
              metadata.profile.version === this.inventory.profile.version
                ? {
                    ...window_fields(metadata),
                    dependency_current: current_window(
                      this.window_index,
                      short_code,
                      metadata,
                    ),
                  }
                : {}),
            };
        } catch {
          /* Corrupt/incompatible bytes stay invalid and cannot paint as ready. */
        }
        break;
      }
      if (!stamp) throw new Error("Mesh changed during inventory read");
    } catch (error) {
      if (error.code === "ENOENT") {
        record = null;
        stamp = null;
      } else if (["EACCES", "EPERM", "EISDIR"].includes(error.code)) {
        record = {
          short_code,
          namespace: null,
          compressed_bytes: 0,
          sha256: null,
          status: "invalid",
        };
        stamp = null;
      } else throw error;
    }
    const intent = this.journal.intents.get(short_code);
    if (
      complete &&
      intent &&
      record &&
      !(intent.previous_sha256 && record.sha256 === intent.previous_sha256) &&
      (!same_window(record, intent) ||
        (intent.target_sha256 && record.sha256 !== intent.target_sha256))
    )
      record.status = "invalid";
    const current = this.inventory.get(short_code);
    // A rescan must not promote externally replaced v3 bytes solely on a
    // self-consistent header. Only a matching write intent can replace a digest.
    if (
      this.v3 &&
      current?.sha256 &&
      record?.sha256 &&
      current.sha256 !== record.sha256 &&
      intent?.target_sha256 !== record.sha256
    )
      record.status = "invalid";
    // A structural rescan cannot reverse a failed numerical comparison.
    // A pending intent also marks the old file invalid during replacement.
    if (
      this.inventory.windowed &&
      current?.status === "invalid" &&
      record?.sha256 &&
      current.sha256 === record.sha256 &&
      !this.journal.pending.has(short_code)
    )
      record.status = "invalid";
    const existing = current && {
      short_code,
      namespace: current.namespace,
      compressed_bytes: current.compressed_bytes,
      sha256: current.sha256,
      status: current.status === "invalid" ? "invalid" : "ready",
      ...dependency_fields(current, this.inventory.profile),
    };
    if (
      JSON.stringify(existing || null) === JSON.stringify(record) &&
      stamp === (this.journal.signatures.get(short_code) || null) &&
      !(complete && this.journal.pending.has(short_code))
    )
      return;
    return {
      type: "observe",
      short_code,
      record,
      signature: stamp,
      complete,
    };
  }
  recover_pending() {
    return this.enqueue(async () => {
      for (const code of this.journal.pending) {
        const intent = this.journal.intents.get(code);
        if (!this.v3 || !intent?.local) {
          await this.observe_file(code, true);
          continue;
        }
        const event = await this.observation_event(code, true, true);
        const record = event?.record;
        const events = event ? [event] : [];
        if (
          record?.status === "ready" &&
          record.dependency_current &&
          record.sha256 === intent.target_sha256
        )
          events.push({
            type: "validated",
            short_code: code,
            version: 3,
            ...window_fields(record, this.inventory.profile),
            namespace: this.inventory.namespace,
            sha256: record.sha256,
            recovered: true,
          });
        await this.journal.append_many(events);
      }
      await this.journal.checkpoint();
    });
  }
  // Enumerate without reconciling. Migration must retain missing inventory rows.
  async *disk_codes(directory = this.root) {
    for await (const item of await fs.opendir(directory)) {
      if (item.isSymbolicLink()) continue;
      const filename = path.join(directory, item.name);
      if (item.isDirectory()) {
        if (
          /^[0-3]{4}$/.test(item.name) ||
          (directory === this.root && /^L\d{2}$/.test(item.name))
        )
          yield* this.disk_codes(filename);
      } else if (item.isFile() && /^[0-3]{2,34}\.gz$/.test(item.name)) {
        const code = item.name.slice(0, -3);
        if (
          filename ===
          path.join(this.root, mesh_relative_path(code, this.layout))
        )
          yield code;
      }
    }
  }
  reconcile({ force = false, on_progress = () => {} } = {}) {
    if (this.paged_sync_owner)
      throw Object.assign(Error("Mesh sync owns the inventory"), {
        status: 409,
        code: "mesh_jobs_active",
      });
    return this.enqueue(async () => {
      if (this.paged_sync_owner)
        throw Object.assign(Error("Mesh sync owns the inventory"), {
          status: 409,
          code: "mesh_jobs_active",
        });
      const seen = this.journal.begin_scan ? null : new Set();
      this.journal.begin_scan?.();
      let checked = 0;
      for await (const code of this.disk_codes()) {
        seen?.add(code);
        if (++checked % 64 === 0) on_progress({ files_checked: checked });
        if (!this.journal.pending.has(code))
          await this.observe_file(code, false, force);
        this.journal.mark_seen?.(code);
      }
      on_progress({ files_checked: checked });
      const missing = this.journal.unseen_codes
        ? this.journal.unseen_codes()
        : (function* (inventory) {
            for (const row of inventory.entries())
              if (!seen.has(row.short_code)) yield row.short_code;
          })(this.inventory);
      for (const code of missing) {
        if (!this.journal.pending.has(code)) await this.observe_file(code);
      }
      this.journal.end_scan?.();
      await this.journal.checkpoint();
      return {
        ...this.inventory.summary(),
        pending: this.journal.pending.size,
      };
    });
  }
}
