import "./configure_environment.js";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { configure_mesh_launch } from "./mesh_m3_launch.js";
import { configure_tiles_io_threads } from "./tiles_io_threads.js";

import {
  ALL_SERVICES,
  SERVICE_NAME_UI,
  SERVICE_NAME_AI,
} from "../constants.js";

const service_name = process.argv[2];
const service = ALL_SERVICES.find(
  (candidate) => candidate.name === service_name,
);

if (!service) {
  console.error(`Unknown service: ${service_name || "<missing>"}`);
  process.exit(1);
}

const service_folder = path.join(
  import.meta.dirname,
  "..",
  "servers",
  service.name,
);
const package_file = path.join(service_folder, "package.json");
const modules_folder = path.join(service_folder, "node_modules");
const static_ui =
  service.name === SERVICE_NAME_UI && process.env.FRACTO_UI_MODE === "static";

if (!fs.existsSync(package_file)) {
  console.error(
    `Missing ${package_file}. Check out the service before starting Fracto.`,
  );
  process.exit(1);
}
if (!static_ui && !fs.existsSync(modules_folder)) {
  console.error(
    `Missing dependencies for ${service.name}. Run npm install in ${service_folder}.`,
  );
  process.exit(1);
}

const command = process.execPath;
const watch_args = process.env.FRACTO_WATCH === "true" ? ["--watch"] : [];
// Installation-local AI selection; inherited deployment settings take precedence.
const environment_args =
  service.name === SERVICE_NAME_AI ? ["--env-file-if-exists=.env"] : [];
const args = static_ui
  ? [path.join("scripts", "serve_ui.js")]
  : service.name === SERVICE_NAME_UI
    ? [
        path.join("node_modules", "vite", "bin", "vite.js"),
        ...(process.env.FRACTO_WATCH === "true" ? ["--force"] : []),
      ]
    : [
        ...environment_args,
        ...watch_args,
        "--max-old-space-size=16384",
        "index.js",
      ];

// Private runtime credentials belong to one supervisor-selected service.
// Standalone launches must not reuse a parent service's adapter credentials.
const managed_configuration = !!process.env.FRACTO_CONFIG_RUNTIME_TOKEN &&
  process.env.FRACTO_CONFIG_SERVICE_ID === service.name;
const child_environment = { ...process.env };
configure_mesh_launch(service.name, child_environment, args);
configure_tiles_io_threads(service.name, child_environment);
if (!managed_configuration) {
  delete child_environment.FRACTO_CONFIG_RUNTIME_TOKEN;
  delete child_environment.FRACTO_CONFIG_SERVICE_ID;
}
const configuration_args = managed_configuration
  ? ["--import", "@fracto/sdk/utils/ConfigurationRuntime.js"] : [];
const child = spawn(command, [...configuration_args, ...args], {
  cwd: service_folder,
  env: child_environment,
  stdio: "inherit",
  shell: false,
});

child.once("error", (error) => {
  console.error(`Unable to start ${service.name}:`, error.message);
  process.exit(1);
});
child.once("exit", (code, signal) => {
  if (code !== 0 || signal) {
    console.error(
      `${service.name}: child exited (code=${code}, signal=${signal || "none"}).`,
    );
  }
  process.exitCode = code ?? (signal ? 1 : 0);
});

const shutdown = (signal) => {
  if (child.killed) return;
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      shell: false,
    });
  } else {
    child.kill(signal);
  }
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
