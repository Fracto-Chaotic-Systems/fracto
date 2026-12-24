import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  assert_registered_container, managed_docker, valid_id,
} from "./managed_recovery.js";

const root = path.resolve(import.meta.dirname, "..");
const registration = path.join(root, ".fracto-production.json");
function current(managed) {
  const docker = managed_docker(root);
  if (managed)
    return assert_registered_container(JSON.parse(fs.readFileSync(registration, "utf8")), docker);
  const id = execFileSync("docker", ["compose", "ps", "--no-trunc", "-q", "fracto"],
    { cwd: root, windowsHide: true, timeout: 10000, encoding: "utf8" }).trim();
  return valid_id(id) ? docker.inspect(id) : null;
}

function stream(id, since, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["logs", "--follow", "--since", since, id],
      { cwd: root, signal, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
    child.once("error", reject);
    child.once("close", resolve);
  });
}

// Follow only the production container. A planned stop must never start
// another instance or trigger a rollback. Re-read the registration after EOF.
export async function followProduction(signal, {
  managed = fs.existsSync(registration), lookup = current, follow = stream,
  sleep = wait, log = console.log,
} = {}) {
  let previous, disconnectedAt, message;
  while (!signal.aborted) {
    let status = "Waiting for the production container";
    try {
      const app = lookup(managed);
      if (app?.State?.Running && valid_id(app.Id)) {
        const start = app.State.StartedAt;
        const key = app.Id + "/" + start;
        const since = previous === key ? disconnectedAt : start;
        log("Following Fracto " + app.Id.slice(0, 12) + " from " + since);
        await follow(app.Id, since, signal);
        disconnectedAt = new Date().toISOString();
        previous = key;
        message = null;
      }
    } catch (err) {
      if (signal.aborted) break;
      status = "Waiting for production logs (" + err.message.split("\n")[0] + ")";
    }
    if (signal.aborted) break;
    if (message !== status) log(status);
    message = status;
    await sleep(2000, undefined, {signal}).catch(err => {
      if (!signal.aborted) throw err;
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  console.log("Following production across restarts. Ctrl+C closes this viewer only.");
  await followProduction(controller.signal);
}
