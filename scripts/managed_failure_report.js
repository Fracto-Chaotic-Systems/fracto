import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

const LIMIT = 1024 * 1024;
const ACTIONS = new Set(["upgrade", "start", "stop", "rollback"]);

// Never print commands, environment dumps, or a raw tail of the protected log.
const redact = (text) =>
  stripVTControlCharacters(text)
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [redacted]")
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[redacted]@")
    .replace(
      /(["']?[\w.-]*(?:password|passwd|secret|token|api[_-]?key|authorization|cookie)[\w.-]*["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}]+)/gi,
      "$1[redacted]",
    )
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");

function logs(root) {
  const registry = JSON.parse(
    fs.readFileSync(path.join(root, ".fracto-production.json"), "utf8"),
  );
  const captures = path.resolve(
    root,
    registry.capture_directory || ".fracto-managed/captures",
  );
  return fs.readdirSync(captures, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory() || !/^managed-upgrade-[\w-]+$/.test(entry.name))
      return [];
    const file = path.join(captures, entry.name, "operation.log");
    try {
      const stat = fs.lstatSync(file);
      return stat.isFile()
        ? [{ file, size: stat.size, mtime: stat.mtimeMs }]
        : [];
    } catch {
      return [];
    }
  });
}

export function managed_log_snapshot(root, action) {
  if (!ACTIONS.has(action)) return null;
  try {
    return new Map(logs(root).map((entry) => [entry.file, entry]));
  } catch {
    return new Map();
  }
}

function error_lines(file, offset, size) {
  const start = Math.max(offset, size - LIMIT);
  const buffer = Buffer.alloc(size - start);
  const fd = fs.openSync(file, "r");
  let count;
  try {
    count = fs.readSync(fd, buffer, 0, buffer.length, start);
  } finally {
    fs.closeSync(fd);
  }
  const lines = buffer.subarray(0, count).toString("utf8").split(/\r?\n/);
  if (start > offset) lines.shift(); // Ignore a partial first line.
  const candidates = lines.filter(
    (line) =>
      /error response from daemon|OCI runtime.*failed|(?:^|\s|["'])error(?:[:"']|\s)|ECONN\w+|ETIMEDOUT|fetch failed|container .* is not running/i.test(
        line,
      ) &&
      !/command failed:|\bdocker(?:\.exe)?\s+(?:exec|run|create|compose|container|inspect|login|build)\b/i.test(
        line,
      ) &&
      !/Docker CLI operation failed.*protected management log/i.test(line),
  );
  return [
    ...new Set(candidates.map((line) => redact(line).slice(0, 1200))),
  ].slice(-8);
}

/** Best-effort diagnostics must never replace the controller's exit status. */
export function report_managed_failure(root, before, log = console.error) {
  if (before === null) return;
  try {
    const changed = logs(root)
      .filter((entry) => {
        const old = before.get(entry.file);
        return !old || old.size !== entry.size || old.mtime !== entry.mtime;
      })
      .sort((a, b) => b.mtime - a.mtime);
    const current = changed[0];
    if (!current) return;
    const previous = before.get(current.file);
    const offset = previous && current.size > previous.size ? previous.size : 0;
    const errors = error_lines(current.file, offset, current.size);
    log(`Managed operation log: ${current.file}`);
    if (errors.length) {
      log("Error details from this operation (credential patterns redacted):");
      for (const error of errors) log(error);
    } else {
      log(
        "No recognizable error in the bounded log excerpt; inspect the protected operation log above.",
      );
    }
  } catch {
    log(
      "Could not read managed failure details; consult the controller's protected management log.",
    );
  }
}
