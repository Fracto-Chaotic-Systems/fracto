/** Host-only restart helper. No Docker privileges are exposed to HTTP. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assert_registered_container, managed_docker, with_managed_recovery_lock } from "./managed_recovery.js";

export function configuration_host_arguments(action, { root, dev = false, run = spawnSync } = {}) {
  if (action !== "restart") throw Error("Usage: node scripts/server_config.js restart [--dev]");
  let id;
  const registration = path.join(root, ".fracto-production.json");
  if (!dev && fs.existsSync(registration)) {
    const registry = JSON.parse(fs.readFileSync(registration, "utf8"));
    id = assert_registered_container(registry, managed_docker(root, run)).Id;
  } else {
    const result = run("docker", ["compose", "-f", "compose.yaml", ...(dev ? ["-f", "compose.dev.yaml"] : []), "ps", "--quiet", dev ? "fracto-dev" : "fracto"], { cwd: root, encoding: "utf8", shell: false, windowsHide: true });
    if (result.error || result.status !== 0) throw Error("Could not identify the application container");
    id = result.stdout.trim();
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Expected exactly one running application container");
  }
  return ["container", "restart", "--time", "30", id];
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [action] = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
  const dev = process.argv.includes("--dev");
  const root = path.resolve(import.meta.dirname, "..");
  const execute = () => {
    const args = configuration_host_arguments(action, { root, dev });
    const result = spawnSync("docker", args, { cwd: root, stdio: "inherit", shell: false, windowsHide: true });
    if (result.error) throw Error("Docker could not be started");
    process.exitCode = result.status ?? 1;
  };
  if (!dev && fs.existsSync(path.join(root, ".fracto-production.json"))) with_managed_recovery_lock(root, execute);
  else execute();
}
