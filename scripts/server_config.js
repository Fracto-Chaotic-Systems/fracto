/** Host-only pairing/restart helper. No Docker privileges are exposed to HTTP. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assert_registered_container, managed_docker, with_managed_recovery_lock } from "./managed_recovery.js";

export function configuration_host_arguments(action, { root, dev = false, run = spawnSync } = {}) {
  if (!["pair", "restart"].includes(action)) throw Error("Usage: node scripts/server_config.js pair|restart [--dev]");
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
  return action === "restart" ? ["container", "restart", "--time", "30", id] : ["container", "exec", id, "node", "scripts/server_config.js", "pair", "--inside"];
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
const [action] = process.argv.slice(2).filter(arg => !arg.startsWith("--"));
const dev = process.argv.includes("--dev");
if (process.argv.includes("--inside")) {
  if (action !== "pair") throw Error("Unsupported internal configuration operation");
  const directory = process.env.FRACTO_CONFIGURATION_DIR || path.resolve(import.meta.dirname, "../runtime/configuration");
  const token = fs.readFileSync(path.join(directory, "host-token"), "utf8");
  const response = await fetch(`http://127.0.0.1:${process.env.FRACTO_SERVER_PORT || 3001}/internal/server-config/pair-code`, {
    method: "POST", headers: { "X-Fracto-Service-Token": token }, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Pairing unavailable. Sign in as an enabled administrator when authentication is configured.");
  const { code } = await response.json();
  console.log(`Config pairing code (one use, expires in 10 minutes):\n${code}`);
} else {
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
}
