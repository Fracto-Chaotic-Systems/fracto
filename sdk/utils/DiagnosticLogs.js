import path from "node:path";
import { mkdirSync } from "node:fs";

// Keep diagnostics separate from the supervisor's dated service logs.
export function diagnostic_path(category, filename) {
  const workspace =
    process.env.FRACTO_WORKSPACE_DIR ||
    path.resolve(import.meta.dirname, "../..");
  const logs = path.resolve(workspace, "logs");
  if (!/^[a-z0-9_-]+$/i.test(category)) throw new Error("Invalid log category");
  const directory = path.join(logs, category);
  // Accept bare names and the previous logs/name form from existing commands.
  if (
    !filename ||
    filename.split(/[\\/]/).some((part) => part === "..") ||
    !path.basename(filename) ||
    path.basename(filename) === "."
  )
    throw new Error("Invalid diagnostic filename");
  const requested = path.resolve(workspace, filename);
  const parent = path.dirname(requested);
  const target =
    parent === logs || parent === path.resolve(workspace)
      ? path.join(directory, path.basename(requested))
      : requested;
  const relative = path.relative(directory, target);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(`Diagnostic output must be under ${directory}`);
  }
  mkdirSync(path.dirname(target), { recursive: true });
  return target;
}
