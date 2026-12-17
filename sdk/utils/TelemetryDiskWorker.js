import { workerData, parentPort } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { Session } from "node:inspector";
import { gunzipSync } from "node:zlib";
const {
  filename,
  maxBytes = 256 * 1024 ** 2,
  collector = false,
  memory = false,
  retentionSeconds = 60,
} = workerData;
const retentionMs = memory ? retentionSeconds * 1000 : 86400000;
const failureRetentionMs = memory ? retentionMs : 7 * 86400000;
const receiptRetentionMs = memory
  ? Math.max(120000, retentionMs)
  : 2 * 86400000;
if (!memory) {
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  fs.closeSync(fs.openSync(filename, "a", 0o600));
  fs.chmodSync(filename, 0o600);
}
const db = new DatabaseSync(memory ? ":memory:" : filename);
if (memory) db.exec("PRAGMA temp_store=MEMORY; PRAGMA cache_size=-8192");
const statements = new Map();
function statement(sql) {
  let prepared = statements.get(sql);
  if (!prepared) {
    prepared = db.prepare(sql);
    if (statements.size < 64) statements.set(sql, prepared);
  }
  return prepared;
}
const sqliteVersion = statement("SELECT sqlite_version() AS version").get()
  .version;
const version = sqliteVersion.split(".").map(Number);
// Never introduce WAL on engines affected by SQLite's WAL-reset race.
const walPatched =
  version[0] > 3 ||
  (version[0] === 3 &&
    (version[1] > 51 ||
      (version[1] === 51 && version[2] >= 3) ||
      (version[1] === 50 && version[2] >= 7) ||
      (version[1] === 44 && version[2] >= 6)));
const initialPageSize = Number(statement("PRAGMA page_size").get().page_size);
let existingBytes =
  Number(statement("PRAGMA page_count").get().page_count) * initialPageSize;
const knownSpoolLayout =
  existingBytes === 0 ||
  !!statement(
    "SELECT 1 FROM sqlite_schema WHERE type='index' AND name='pending_batches'",
  ).get();
let compactedBytes = 0;
// Reclaim only free pages of an empty, acknowledged producer spool, once at
// startup. Incremental vacuum avoids a full database rebuild and preserves rows.
if (
  !memory &&
  !collector &&
  knownSpoolLayout &&
  existingBytes >= 32 * 1024 ** 2 &&
  existingBytes <= maxBytes - 8 * 1024 ** 2
) {
  const freeBytes =
    Number(statement("PRAGMA freelist_count").get().freelist_count) *
    initialPageSize;
  if (
    freeBytes >= existingBytes * 0.9 &&
    statement("PRAGMA auto_vacuum").get().auto_vacuum === 2 &&
    !statement("SELECT 1 FROM batches LIMIT 1").get()
  ) {
    try {
      db.exec(
        "PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; PRAGMA incremental_vacuum",
      );
      const bytes =
        Number(statement("PRAGMA page_count").get().page_count) *
        initialPageSize;
      compactedBytes = existingBytes - bytes;
      existingBytes = bytes;
    } catch (error) {
      if (error.code !== "ERR_SQLITE_ERROR") throw error;
    }
  }
}
// Producer transactions are at most four 64 KiB batches and four acknowledgments.
// Reserve room for WAL/SHM inside the existing cap. Older/full/small stores retain
// their rollback mode. Collectors reserve more space for bounded indexed writes.
let filesystemType = 0;
try {
  if (!memory) filesystemType = fs.statfsSync(path.dirname(filename)).type;
} catch {}
const localFilesystem =
  process.platform === "linux" &&
  [0xef53, 0x58465342, 0x9123683e, 0x794c7630].includes(filesystemType);
const walReservation = (collector ? 256 : 8) * 1024 ** 2;
// Upgrade old journals only after their existing trace-index migration is done.
const collectorIndexReady =
  !collector ||
  existingBytes === 0 ||
  (statement(
    "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='metadata'",
  ).get() &&
    statement("SELECT 1 FROM metadata WHERE key='trace_index_v1'").get() &&
    statement(
      "SELECT 1 FROM sqlite_schema WHERE type='index' AND name='tombstone_expiry'",
    ).get());
const walEligible =
  !memory &&
  knownSpoolLayout &&
  localFilesystem &&
  collectorIndexReady &&
  walPatched &&
  initialPageSize === 4096 &&
  maxBytes >= (collector ? 512 : 32) * 1024 ** 2 &&
  existingBytes <= maxBytes - walReservation;
const useWal =
  (workerData.journalMode === undefined || workerData.journalMode === "WAL") &&
  walEligible;
const walReserve = useWal ? walReservation : 0;
// Keep the emergency growth guard above the 512-frame automatic checkpoint.
// A normal checkpoint leaves a reusable ~2 MiB WAL; truncating at that same
// physical size defeats reuse and performs a second checkpoint. Half the fixed
// reservation remains available for the bounded transaction and SHM overhead.
const walCheckpointGuardBytes = collector
  ? 64 * 1024 ** 2
  : workerData.walCheckpointGuardBytes === 2 * 1024 ** 2
    ? 2 * 1024 ** 2 // Explicit offline comparison of the previous guard.
    : 4 * 1024 ** 2;
const journalReserve =
  workerData.journalMode === "PERSIST" &&
  maxBytes >= 8 * 1024 ** 2 &&
  existingBytes <= maxBytes - 1024 ** 2
    ? 1024 ** 2
    : 0;
db.exec(`PRAGMA journal_mode=${useWal ? "WAL" : journalReserve ? "PERSIST" : "DELETE"}; PRAGMA journal_size_limit=${useWal ? (collector ? 16 : 2) * 1024 ** 2 : journalReserve}; PRAGMA synchronous=${memory ? "OFF" : "FULL"}; PRAGMA auto_vacuum=INCREMENTAL;
CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY,created INTEGER,body TEXT);
CREATE INDEX IF NOT EXISTS pending_batches ON batches(created);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,trace TEXT,span TEXT,instance TEXT,seq INTEGER,time INTEGER,type TEXT,body TEXT);
CREATE INDEX IF NOT EXISTS trace_events ON events(trace,time);
CREATE INDEX IF NOT EXISTS errors ON events(type,time);
CREATE INDEX IF NOT EXISTS action_lookup ON events(json_extract(body,'$.actionId'));
CREATE INDEX IF NOT EXISTS error_lookup ON events(json_extract(body,'$.errorId')) WHERE type='error';
CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY,created INTEGER);
CREATE INDEX IF NOT EXISTS receipt_expiry ON receipts(created);
CREATE TABLE IF NOT EXISTS tombstones(trace TEXT PRIMARY KEY,reason TEXT,time INTEGER);
CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value INTEGER);`);
db.exec(
  `CREATE TEMP VIEW read_events AS SELECT rowid,* FROM events${memory ? " WHERE time>=unixepoch('subsec')*1000-" + retentionMs : ""}`,
);
let retentionIndexDeferred = false;
if (collector) {
  try {
    db.exec("CREATE INDEX IF NOT EXISTS tombstone_expiry ON tombstones(time)");
  } catch (error) {
    if (useWal) throw error;
    retentionIndexDeferred = true;
  }
}
db.exec(
  "CREATE TABLE IF NOT EXISTS interrupted(node TEXT PRIMARY KEY,time INTEGER);",
);
const pageSize = Number(statement("PRAGMA page_size").get().page_size);
const journalMode = statement("PRAGMA journal_mode").get().journal_mode;
const synchronous = statement("PRAGMA synchronous").get().synchronous;
if (useWal) db.exec(`PRAGMA wal_autocheckpoint=${collector ? 2048 : 512}`);
db.exec(
  `PRAGMA max_page_count=${Math.max(64, Math.floor((maxBytes - journalReserve - walReserve) / pageSize))}`,
);
let lastPrune = 0,
  transactions = 0,
  appendTransactions = 0,
  reclamationTransactions = 0,
  forcedCheckpoints = 0,
  commitElapsedMs = 0,
  checkpointElapsedMs = 0,
  retentionRowsDeleted = 0;
if (collector) {
  db.exec(`CREATE TABLE IF NOT EXISTS traces(trace TEXT PRIMARY KEY,last INTEGER,failed INTEGER);
    CREATE INDEX IF NOT EXISTS trace_retention ON traces(failed,last);`);
  if (!statement("SELECT 1 FROM metadata WHERE key='trace_index_v1'").get()) {
    transaction(() => {
      db.exec(
        "INSERT OR REPLACE INTO traces SELECT trace,MAX(time),MAX(type='error') FROM events WHERE trace!='' GROUP BY trace",
      );
      db.exec("INSERT OR REPLACE INTO metadata VALUES('trace_index_v1',1)");
    });
  }
}
function transaction(fn) {
  if (useWal && fileBytes(filename + "-wal") >= walCheckpointGuardBytes) {
    const started = performance.now();
    const checkpoint = statement("PRAGMA wal_checkpoint(TRUNCATE)").get();
    checkpointElapsedMs += performance.now() - started;
    if (
      checkpoint.busy ||
      fileBytes(filename + "-wal") >= walCheckpointGuardBytes
    )
      throw Error("telemetry_checkpoint_busy");
    forcedCheckpoints++;
  }
  db.exec("BEGIN IMMEDIATE");
  const deletedBefore = retentionRowsDeleted;
  try {
    const value = fn();
    const started = performance.now();
    db.exec("COMMIT");
    commitElapsedMs += performance.now() - started;
    transactions++;
    return value;
  } catch (e) {
    retentionRowsDeleted = deletedBefore;
    db.exec("ROLLBACK");
    throw e;
  }
}
function fileBytes(file) {
  try {
    return fs.statSync(file).size;
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
}
function spoolBody(body) {
  // Read compatibility for the isolated compression experiment. New writes
  // remain plain text; no captured experimental record needs to be discarded.
  return typeof body === "string"
    ? body
    : gunzipSync(body, { maxOutputLength: 65536 }).toString("utf8");
}
// Never let one large expired trace turn maintenance into an unbounded WAL
// transaction. Tombstone first so a partly reclaimed trace cannot appear complete.
function evictTraceRows(candidates, reason, now, remaining = 512) {
  let more = false;
  for (const t of candidates) {
    statement("INSERT OR REPLACE INTO tombstones VALUES(?,?,?)").run(
      t.trace,
      reason,
      now,
    );
    const deleted = statement(
      "DELETE FROM events WHERE rowid IN (SELECT rowid FROM events WHERE trace=? LIMIT ?)",
    ).run(t.trace, remaining).changes;
    retentionRowsDeleted += deleted;
    remaining -= deleted;
    if (!statement("SELECT 1 FROM events WHERE trace=? LIMIT 1").get(t.trace))
      statement("DELETE FROM traces WHERE trace=?").run(t.trace);
    else more = true;
    if (!remaining) return true;
  }
  return more;
}
function prune() {
  const now = Date.now();
  if (now - lastPrune < (memory ? Math.min(10000, retentionMs) : 60000)) return;
  lastPrune = now;
  if (useWal && !collector) {
    const rows = statement(
      "SELECT id FROM batches WHERE created<? ORDER BY created,rowid LIMIT 8",
    ).all(now - 86400000);
    if (rows.length) {
      transaction(() => {
        for (const row of rows)
          statement("DELETE FROM batches WHERE id=?").run(row.id);
        statement(
          "INSERT INTO metadata VALUES('expired',?) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
        ).run(rows.length);
      });
    }
    if (rows.length === 8) lastPrune = 0;
    return;
  }
  if ((useWal || memory) && collector) {
    let more = false;
    transaction(() => {
      for (const [table, cutoff] of [
        ["batches", now - 86400000],
        ["receipts", now - receiptRetentionMs],
        ["tombstones", now - failureRetentionMs],
      ]) {
        const deleted = statement(
          `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${table === "tombstones" ? "time" : "created"}<? LIMIT 512)`,
        ).run(cutoff).changes;
        if (table === "batches" && deleted)
          statement(
            "INSERT INTO metadata VALUES('expired',?) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
          ).run(deleted);
        more ||= deleted === 512;
      }
      const deleted = statement(
        "DELETE FROM events WHERE rowid IN (SELECT rowid FROM events WHERE trace='' AND time<? LIMIT 512)",
      ).run(now - failureRetentionMs).changes;
      retentionRowsDeleted += deleted;
      more ||= deleted === 512;
      const traces = statement(
        "SELECT trace FROM traces WHERE failed=0 AND last<? UNION ALL SELECT trace FROM traces WHERE failed=1 AND last<? LIMIT 512",
      ).all(now - retentionMs, now - failureRetentionMs);
      more =
        evictTraceRows(traces, "expired", now) || traces.length === 512 || more;
    });
    if (more) lastPrune = 0;
    return;
  }
  transaction(() => {
    const cutoff = now - 86400000;
    const expired = db
      .prepare("DELETE FROM batches WHERE created<?")
      .run(cutoff).changes;
    if (expired)
      statement(
        "INSERT INTO metadata VALUES('expired',?) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
      ).run(expired);
    statement("DELETE FROM receipts WHERE created<?").run(now - 2 * 86400000);
    if (collector) {
      statement("DELETE FROM events WHERE trace='' AND time<?").run(
        now - 7 * 86400000,
      );
      const traces = db
        .prepare(
          `SELECT trace,last,failed FROM traces WHERE failed=0 AND last<? UNION ALL SELECT trace,last,failed FROM traces WHERE failed=1 AND last<? LIMIT 500`,
        )
        .all(cutoff, now - 7 * 86400000);
      for (const t of traces)
        if (!t.failed || t.last < now - 7 * 86400000) {
          statement("INSERT OR REPLACE INTO tombstones VALUES(?,?,?)").run(
            t.trace,
            "expired",
            now,
          );
          statement("DELETE FROM events WHERE trace=?").run(t.trace);
          statement("DELETE FROM traces WHERE trace=?").run(t.trace);
        }
      statement("DELETE FROM tombstones WHERE time<?").run(now - 7 * 86400000);
    }
  });
  db.exec("PRAGMA incremental_vacuum(64)");
}
function capacity() {
  if (!collector) return;
  const allocated = Number(statement("PRAGMA page_count").get().page_count);
  const free = Number(statement("PRAGMA freelist_count").get().freelist_count);
  if ((allocated - free) * pageSize < (maxBytes - walReserve) * 0.85) return;
  const candidates = db
    .prepare(
      "SELECT trace,failed,last FROM traces ORDER BY failed,last LIMIT ?",
    )
    .all(useWal || memory ? 512 : 100);
  transaction(() => {
    if (useWal || memory) {
      evictTraceRows(candidates, "capacity_evicted", Date.now());
      return;
    }
    for (const row of candidates) {
      statement("INSERT OR REPLACE INTO tombstones VALUES(?,?,?)").run(
        row.trace,
        "capacity_evicted",
        Date.now(),
      );
      statement("DELETE FROM events WHERE trace=?").run(row.trace);
      statement("DELETE FROM traces WHERE trace=?").run(row.trace);
    }
  });
}
let profileSession;
let profileCpu;
function boundedCollectorIngest(batches) {
  if (batches.length > 40) throw Error("telemetry_transaction_bound");
  for (const batch of batches) {
    const records = batch.records || batch.events;
    if (records.length > 100) throw Error("telemetry_batch_bound");
    for (const event of records) {
      const body = batch.records ? event.body : JSON.stringify(event);
      if (
        typeof body !== "string" ||
        Buffer.byteLength(body) > 4096 ||
        typeof event.id !== "string" ||
        event.id.length > 36 ||
        (event.traceId?.length || 0) > 32 ||
        (event.spanId?.length || 0) > 16 ||
        typeof event.instanceId !== "string" ||
        event.instanceId.length > 36
      )
        throw Error("telemetry_record_bound");
    }
  }
}
const profilePost = (method) =>
  new Promise((resolve, reject) =>
    profileSession.post(method, (error, result) =>
      error ? reject(error) : resolve(result),
    ),
  );
const operations = {
  async profile_start() {
    profileSession = new Session();
    profileSession.connect();
    await profilePost("Profiler.enable");
    await profilePost("Profiler.start");
    profileCpu = process.threadCpuUsage?.();
    return true;
  },
  async profile_stop({ filename }) {
    if (!profileSession) return false;
    const { profile } = await profilePost("Profiler.stop");
    if (profileCpu) profile.threadCpuUsage = process.threadCpuUsage(profileCpu);
    profileSession.disconnect();
    profileSession = null;
    fs.writeFileSync(filename, JSON.stringify(profile));
    return true;
  },
  append_many({ batches, acknowledged = [] }) {
    if (useWal && (batches.length > 4 || acknowledged.length > 4))
      throw Error("telemetry_transaction_bound");
    const prepared = batches.map((batch) => ({
      batchId: batch.batchId,
      body: typeof batch.body === "string" ? batch.body : JSON.stringify(batch),
    }));
    if (
      useWal &&
      [...prepared.map((b) => b.batchId), ...acknowledged].some(
        (id) =>
          typeof id !== "string" ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
            id,
          ),
      )
    )
      throw Error("telemetry_batch_identity");
    if (
      useWal &&
      prepared.some((batch) => Buffer.byteLength(batch.body) > 65536)
    )
      throw Error("telemetry_batch_bound");
    prune();
    const result = transaction(() => {
      for (const id of acknowledged)
        statement("DELETE FROM batches WHERE id=?").run(id);
      for (const batch of prepared)
        statement("INSERT OR IGNORE INTO batches VALUES(?,?,?)").run(
          batch.batchId,
          Date.now(),
          batch.body,
        );
      return true;
    });
    if (batches.length) appendTransactions++;
    else reclamationTransactions++;
    return result;
  },
  append({ batch }) {
    return operations.append_many({ batches: [batch] });
  },
  pending() {
    const body = db
      .prepare(
        "SELECT body FROM batches WHERE created>=? ORDER BY created,rowid LIMIT 1",
      )
      .get(Date.now() - 86400000)?.body;
    return body == null ? null : spoolBody(body);
  },
  pending_many({ acknowledged = [] } = {}) {
    if (
      acknowledged.length > 32 ||
      acknowledged.some((id) => typeof id !== "string")
    )
      throw Error("telemetry_acknowledgement_bound");
    // Keep serialized bodies in the worker: the emitter does not parse/rebuild
    // every event just to combine durable batches into one transport request.
    const cutoff = Date.now() - 86400000;
    const rows = acknowledged.length
      ? statement(
          "SELECT id,body FROM batches WHERE created>=? AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY created,rowid LIMIT 4",
        ).all(cutoff, JSON.stringify(acknowledged))
      : statement(
          "SELECT id,body FROM batches WHERE created>=? ORDER BY created,rowid LIMIT 4",
        ).all(cutoff);
    const selected = [];
    let bytes = 0;
    for (const row of rows) {
      const body = spoolBody(row.body);
      const size = Buffer.byteLength(body);
      if (bytes + size > 245760) break;
      selected.push({ id: row.id, body });
      bytes += size;
    }
    return selected.length
      ? {
          batchIds: selected.map((r) => r.id),
          batchesJson: "[" + selected.map((r) => r.body).join(",") + "]",
        }
      : null;
  },
  ack({ batchId }) {
    return operations.append_many({ batches: [], acknowledged: [batchId] });
  },
  ingest_many({ batches }) {
    if (useWal && !collector) throw Error("telemetry_producer_only");
    if (useWal || memory) boundedCollectorIngest(batches);
    prune();
    capacity();
    return transaction(() =>
      batches.map((batch) => ({
        batchId: batch.batchId,
        ...operations.ingest({ batch, transactionOpen: true }),
      })),
    );
  },
  ingest({ batch, transactionOpen = false }) {
    if (useWal && !collector) throw Error("telemetry_producer_only");
    if ((useWal || memory) && !transactionOpen) boundedCollectorIngest([batch]);
    if (!transactionOpen) {
      prune();
      capacity();
    }
    const run = () => {
      if (statement("SELECT 1 FROM receipts WHERE id=?").get(batch.batchId))
        return { duplicate: true, events: [] };
      const accepted = [];
      const traces = new Map();
      const insert = statement(
        "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?)",
      );
      for (const event of batch.records || batch.events)
        if (
          insert.run(
            event.id,
            event.traceId || "",
            event.spanId || "",
            event.instanceId,
            event.sequence,
            event.timestamp,
            event.type,
            batch.records ? event.body : JSON.stringify(event),
          ).changes
        ) {
          accepted.push({ id: event.id });
          if (collector && event.traceId) {
            const trace = traces.get(event.traceId) || { last: 0, failed: 0 };
            trace.last = Math.max(trace.last, event.timestamp);
            trace.failed = Math.max(
              trace.failed,
              event.type === "error" ? 1 : 0,
            );
            traces.set(event.traceId, trace);
          }
        }
      if (collector) {
        const updateTrace = statement(
          "INSERT INTO traces VALUES(?,?,?) ON CONFLICT(trace) DO UPDATE SET last=MAX(last,excluded.last),failed=MAX(failed,excluded.failed)",
        );
        for (const [trace, summary] of traces)
          updateTrace.run(trace, summary.last, summary.failed);
      }
      statement("INSERT INTO receipts VALUES(?,?)").run(
        batch.batchId,
        Date.now(),
      );
      return { duplicate: false, events: accepted };
    };
    return transactionOpen ? run() : transaction(run);
  },
  activities({
    cursor = Number.MAX_SAFE_INTEGER,
    nodeId,
    stages = [],
    target,
    errorsOnly = false,
  }) {
    // Read-only bounded keyset scan: no new index or work on the capture path.
    // Continue scanning explicitly even when a filtered page has no matches.
    const scanLimit =
      nodeId || stages.length || target || errorsOnly ? 512 : 50;
    const rows = statement(
      "SELECT rowid AS cursor,body FROM read_events WHERE rowid<? ORDER BY rowid DESC LIMIT ?",
    ).all(cursor, scanLimit + 1);
    const events = [];
    let scanned = 0,
      last = null;
    for (const row of rows.slice(0, scanLimit)) {
      scanned++;
      last = row.cursor;
      const event = JSON.parse(row.body);
      if (
        !event.traceId ||
        (nodeId && event.nodeId !== nodeId) ||
        (stages.length && !stages.includes(event.stageId)) ||
        (target && event.target !== target) ||
        (errorsOnly && event.type !== "error")
      )
        continue;
      events.push({ ...event, cursor: row.cursor });
      if (events.length === 50) break;
    }
    return {
      events,
      scanned,
      next: scanned < rows.length ? last : null,
      basis: "retained_journal_arrival_order",
      windowComplete: false,
    };
  },
  trace_details(args) {
    // One read snapshot keeps rows, tombstones and completeness metadata in
    // agreement even while another connection performs bounded maintenance.
    db.exec("BEGIN");
    try {
      const result = {
        page: operations.trace(args),
        state: operations.state(args),
      };
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
  trace({ traceId, after = 0, limit = 100 }) {
    const rows = db
      .prepare(
        "SELECT rowid AS cursor,body FROM read_events WHERE trace=? AND rowid>? ORDER BY rowid LIMIT ?",
      )
      .all(traceId, after, limit + 1);
    const events = rows
      .slice(0, limit)
      .map((r) => ({ ...JSON.parse(r.body), cursor: r.cursor }));
    const tombstone = db
      .prepare("SELECT reason FROM tombstones WHERE trace=?")
      .get(traceId);
    return {
      events,
      next: rows.length > limit ? rows[limit - 1].cursor : null,
      tombstone: tombstone?.reason || null,
    };
  },
  state({ traceId }) {
    const rows = db
      .prepare(
        "SELECT span,MIN(json_extract(body,'$.parentSpanId')) AS parent,MAX(json_extract(body,'$.root')=1) AS root,MAX(json_extract(body,'$.terminal')=1) AS ended,MAX(json_extract(body,'$.contextDiscontinuity')=1) AS boundary,MIN(json_extract(body,'$.spanSequence')) AS first,MAX(json_extract(body,'$.spanSequence')) AS last,COUNT(DISTINCT json_extract(body,'$.spanSequence')) AS n FROM read_events WHERE trace=? AND COALESCE(json_extract(body,'$.phase'),'')!='child_registered' GROUP BY span LIMIT 10001",
      )
      .all(traceId);
    const links = db
      .prepare(
        "SELECT body FROM read_events WHERE trace=? AND type='span_link' LIMIT 10001",
      )
      .all(traceId)
      .map((r) => JSON.parse(r.body));
    const errorCount = db
      .prepare(
        "SELECT count(*) AS n FROM read_events WHERE trace=? AND type='error'",
      )
      .get(traceId).n;
    const gap = db
      .prepare(
        "SELECT count(*) AS n FROM read_events WHERE type='gap' AND instance IN (SELECT instance FROM read_events WHERE trace=?)",
      )
      .get(traceId).n;
    const interrupted = db
      .prepare(
        "SELECT count(*) AS n FROM read_events e JOIN interrupted i ON json_extract(e.body,'$.nodeId')=i.node WHERE trace=? AND e.time<=i.time AND NOT EXISTS(SELECT 1 FROM read_events t WHERE t.trace=e.trace AND t.span=e.span AND json_extract(t.body,'$.terminal')=1)",
      )
      .get(traceId).n;
    const missingReceivers = db
      .prepare(
        "SELECT DISTINCT e.span FROM read_events e WHERE trace=? AND json_extract(e.body,'$.stageId')='http.client' AND json_extract(e.body,'$.phase')='response_headers_received' AND json_extract(e.body,'$.target') NOT LIKE 'external/%' AND NOT EXISTS (SELECT 1 FROM read_events r WHERE r.trace=e.trace AND json_extract(r.body,'$.parentSpanId')=e.span AND json_extract(r.body,'$.stageId')='http.server' AND json_extract(r.body,'$.phase')='request_received') LIMIT 10001",
      )
      .all(traceId)
      .map((row) => row.span);
    return {
      spans: rows,
      links,
      errorCount,
      gap,
      interrupted,
      missingReceivers,
    };
  },
  interrupt({ nodeId }) {
    if (useWal && !collector) throw Error("telemetry_producer_only");
    statement("INSERT OR REPLACE INTO interrupted VALUES(?,?)").run(
      nodeId,
      Date.now(),
    );
    return true;
  },
  errors({
    before = Date.now() + 1,
    cursor = Number.MAX_SAFE_INTEGER,
    limit = 100,
  }) {
    return db
      .prepare(
        "SELECT rowid AS cursor,body FROM read_events WHERE type='error' AND time<? AND rowid<? ORDER BY rowid DESC LIMIT ?",
      )
      .all(before, cursor, limit)
      .map((r) => ({ ...JSON.parse(r.body), cursor: r.cursor }));
  },
  lookup({ errorId, actionId }) {
    return errorId
      ? db
          .prepare(
            "SELECT body FROM read_events WHERE type='error' AND json_extract(body,'$.errorId')=? LIMIT 1",
          )
          .get(errorId)?.body || null
      : db
          .prepare(
            "SELECT DISTINCT trace FROM read_events WHERE json_extract(body,'$.actionId')=? LIMIT 256",
          )
          .all(actionId)
          .map((row) => row.trace);
  },
  stats() {
    if (useWal || memory) prune();
    return {
      recording: memory ? "memory" : "durable",
      sqliteVersion,
      compactedBytes,
      filesystemType,
      walEligible,
      walReserve,
      walBytes: useWal ? fileBytes(filename + "-wal") : 0,
      shmBytes: useWal ? fileBytes(filename + "-shm") : 0,
      journalMode,
      synchronous,
      journalReserve,
      transactions,
      appendTransactions,
      reclamationTransactions,
      forcedCheckpoints,
      commitElapsedMs,
      checkpointElapsedMs,
      retentionRowsDeleted,
      retentionIndexDeferred,
      walCheckpointGuardBytes: useWal ? walCheckpointGuardBytes : 0,
      batches: statement("SELECT count(*) AS n FROM batches").get().n,
      events: statement("SELECT count(*) AS n FROM events").get().n,
      expiredBatches:
        statement("SELECT value FROM metadata WHERE key='expired'").get()
          ?.value || 0,
      bytes: Number(statement("PRAGMA page_count").get().page_count) * pageSize,
    };
  },
  close() {
    db.close();
    return true;
  },
};
parentPort.on("message", async ({ id, operation, data }) => {
  try {
    if (memory && operation !== "close") prune();
    parentPort.postMessage({ id, result: await operations[operation](data) });
  } catch {
    parentPort.postMessage({ id, error: "telemetry_storage_failure" });
  }
});
