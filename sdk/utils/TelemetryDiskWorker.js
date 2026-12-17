import { workerData, parentPort } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { Session } from "node:inspector";
const { filename, maxBytes = 256 * 1024 ** 2, collector = false } = workerData;
fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
fs.closeSync(fs.openSync(filename, "a", 0o600));
fs.chmodSync(filename, 0o600);
const db = new DatabaseSync(filename);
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
// their rollback mode. Collector transactions and retention are unchanged.
let filesystemType = 0;
try {
  filesystemType = fs.statfsSync(path.dirname(filename)).type;
} catch {}
const localFilesystem =
  process.platform === "linux" &&
  [0xef53, 0x58465342, 0x9123683e, 0x794c7630].includes(filesystemType);
const walEligible =
  knownSpoolLayout &&
  localFilesystem &&
  !collector &&
  walPatched &&
  initialPageSize === 4096 &&
  maxBytes >= 32 * 1024 ** 2 &&
  existingBytes <= maxBytes - 8 * 1024 ** 2;
const useWal =
  (workerData.journalMode === undefined || workerData.journalMode === "WAL") &&
  walEligible;
const walReserve = useWal ? 8 * 1024 ** 2 : 0;
const journalReserve =
  workerData.journalMode === "PERSIST" &&
  maxBytes >= 8 * 1024 ** 2 &&
  existingBytes <= maxBytes - 1024 ** 2
    ? 1024 ** 2
    : 0;
db.exec(`PRAGMA journal_mode=${useWal ? "WAL" : journalReserve ? "PERSIST" : "DELETE"}; PRAGMA journal_size_limit=${useWal ? 2 * 1024 ** 2 : journalReserve}; PRAGMA synchronous=FULL; PRAGMA auto_vacuum=INCREMENTAL;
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
  "CREATE TABLE IF NOT EXISTS interrupted(node TEXT PRIMARY KEY,time INTEGER);",
);
const pageSize = Number(statement("PRAGMA page_size").get().page_size);
const journalMode = statement("PRAGMA journal_mode").get().journal_mode;
const synchronous = statement("PRAGMA synchronous").get().synchronous;
if (useWal) db.exec("PRAGMA wal_autocheckpoint=512");
db.exec(
  `PRAGMA max_page_count=${Math.max(64, Math.floor((maxBytes - journalReserve - walReserve) / pageSize))}`,
);
let lastPrune = 0;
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
  if (useWal && fileBytes(filename + "-wal") >= 2 * 1024 ** 2) {
    const checkpoint = statement("PRAGMA wal_checkpoint(TRUNCATE)").get();
    if (checkpoint.busy || fileBytes(filename + "-wal") >= 2 * 1024 ** 2)
      throw Error("telemetry_checkpoint_busy");
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (e) {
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
function prune() {
  const now = Date.now();
  if (now - lastPrune < 60000) return;
  lastPrune = now;
  if (useWal) {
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
  if ((allocated - free) * pageSize < maxBytes * 0.85) return;
  const candidates = db
    .prepare(
      "SELECT trace,failed,last FROM traces ORDER BY failed,last LIMIT 100",
    )
    .all();
  transaction(() => {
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
    return transaction(() => {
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
  },
  append({ batch }) {
    return operations.append_many({ batches: [batch] });
  },
  pending() {
    return (
      db
        .prepare(
          "SELECT body FROM batches WHERE created>=? ORDER BY created,rowid LIMIT 1",
        )
        .get(Date.now() - 86400000)?.body || null
    );
  },
  pending_many() {
    // Keep serialized bodies in the worker: the emitter does not parse/rebuild
    // every event just to combine durable batches into one transport request.
    const rows = statement(
      "SELECT id,body FROM batches WHERE created>=? ORDER BY created,rowid LIMIT 4",
    ).all(Date.now() - 86400000);
    const selected = [];
    let bytes = 0;
    for (const row of rows) {
      const size = Buffer.byteLength(row.body);
      if (bytes + size > 245760) break;
      selected.push(row);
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
    if (useWal) throw Error("telemetry_producer_only");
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
    if (useWal) throw Error("telemetry_producer_only");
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
  trace({ traceId, after = 0, limit = 100 }) {
    const rows = db
      .prepare(
        "SELECT rowid AS cursor,body FROM events WHERE trace=? AND rowid>? ORDER BY rowid LIMIT ?",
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
        "SELECT span,MIN(json_extract(body,'$.parentSpanId')) AS parent,MAX(json_extract(body,'$.root')=1) AS root,MAX(json_extract(body,'$.terminal')=1) AS ended,MIN(json_extract(body,'$.spanSequence')) AS first,MAX(json_extract(body,'$.spanSequence')) AS last,COUNT(DISTINCT json_extract(body,'$.spanSequence')) AS n FROM events WHERE trace=? AND COALESCE(json_extract(body,'$.phase'),'')!='child_registered' GROUP BY span LIMIT 10001",
      )
      .all(traceId);
    const links = db
      .prepare(
        "SELECT body FROM events WHERE trace=? AND type='span_link' LIMIT 10001",
      )
      .all(traceId)
      .map((r) => JSON.parse(r.body));
    const errorCount = db
      .prepare(
        "SELECT count(*) AS n FROM events WHERE trace=? AND type='error'",
      )
      .get(traceId).n;
    const gap = db
      .prepare(
        "SELECT count(*) AS n FROM events WHERE type='gap' AND instance IN (SELECT instance FROM events WHERE trace=?)",
      )
      .get(traceId).n;
    const interrupted = db
      .prepare(
        "SELECT count(*) AS n FROM events e JOIN interrupted i ON json_extract(e.body,'$.nodeId')=i.node WHERE trace=? AND e.time<=i.time AND NOT EXISTS(SELECT 1 FROM events t WHERE t.trace=e.trace AND t.span=e.span AND json_extract(t.body,'$.terminal')=1)",
      )
      .get(traceId).n;
    const missingReceivers = db
      .prepare(
        "SELECT DISTINCT e.span FROM events e WHERE trace=? AND json_extract(e.body,'$.stageId')='http.client' AND json_extract(e.body,'$.phase')='response_headers_received' AND json_extract(e.body,'$.target') NOT LIKE 'external/%' AND NOT EXISTS (SELECT 1 FROM events r WHERE r.trace=e.trace AND json_extract(r.body,'$.parentSpanId')=e.span AND json_extract(r.body,'$.stageId')='http.server' AND json_extract(r.body,'$.phase')='request_received') LIMIT 10001",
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
    if (useWal) throw Error("telemetry_producer_only");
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
        "SELECT rowid AS cursor,body FROM events WHERE type='error' AND time<? AND rowid<? ORDER BY rowid DESC LIMIT ?",
      )
      .all(before, cursor, limit)
      .map((r) => ({ ...JSON.parse(r.body), cursor: r.cursor }));
  },
  lookup({ errorId, actionId }) {
    return errorId
      ? db
          .prepare(
            "SELECT body FROM events WHERE type='error' AND json_extract(body,'$.errorId')=? LIMIT 1",
          )
          .get(errorId)?.body || null
      : db
          .prepare(
            "SELECT DISTINCT trace FROM events WHERE json_extract(body,'$.actionId')=? LIMIT 256",
          )
          .all(actionId)
          .map((row) => row.trace);
  },
  stats() {
    if (useWal) prune();
    return {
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
    parentPort.postMessage({ id, result: await operations[operation](data) });
  } catch {
    parentPort.postMessage({ id, error: "telemetry_storage_failure" });
  }
});
