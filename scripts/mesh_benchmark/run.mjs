// Keep the project CLI stable while the tiles service owns its implementation.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../servers/fracto-tiles-server/scripts/run_mesh_benchmark.mjs", import.meta.url));
const result = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], {
  stdio: "inherit",
  windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
