import { telemetry_fetch as fetch } from "@fracto/sdk/utils/TelemetryFetch.js";
import { start_service_telemetry } from "@fracto/sdk/utils/TelemetryRuntime.js";
import { telemetry_middleware } from "@fracto/sdk/utils/TelemetryHttp.js";
import { create_telemetry_collector } from "./handlers/telemetry.js";
import { configuration_store, deployment_environment, configuration_boot_id } from "./scripts/load_server_configuration.js";
import "./scripts/configure_environment.js";
import { ServerConfiguration } from "./handlers/server_configuration.js";
import { inference_policy, monitor_inference } from "./scripts/inference_policy.js";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

import chalk from "chalk";
import express from "express";

import {
  ALL_SERVICES,
  ASSETS_DIRECTORY,
  FRACTO_SERVER_PORT,
  LOGS_DIRECTORY,
  SERVICE_NAME_ADMIN,
  SERVICE_NAME_ASSET,
  SERVICE_NAME_DATA,
  SERVICE_NAME_TILES,
  SERVICE_NAME_UI,
  SERVICE_NAME_AI,
} from "./constants.js";
import {
  TILE_DATA_DIRECTORY,
  TILE_INDEX_ROOT,
} from "@fracto/sdk/FractoTilePaths.js";
import { handle_tile } from "./handlers/main.js";
import { handle_main_status } from "./handlers/status.js";
import { handle_logs } from "./handlers/logs.js";
import {
  handle_auth_callback,
  handle_auth_login,
  handle_auth_logout,
  handle_auth_session,
  require_enabled_user_if_configured,
} from "./handlers/auth.js";
import { create_health_handler } from "./handlers/health.js";
import { create_service_cors } from "@fracto/sdk/utils/Cors.js";
import { handle_clients } from "./handlers/clients.js";
import { validate_startup } from "./scripts/startup_preflight.js";
import { root_log } from "@fracto/sdk/utils/Logging.js";
import { ansi_segments } from "@fracto/sdk/utils/AnsiColors.js";
import { validate_auth_config } from "./utils/auth_config.js";
import { start_windows_startup_benchmark } from "./utils/startup_benchmark.js";

const policy = inference_policy(process.env);
process.env.FRACTO_AI_INFERENCE_POLICY = policy;
const inference = {policy, state: policy === "disabled" ? "disabled" : "checking"};
const STARTUP_TIMEOUT_MS = Number(
  process.env.FRACTO_STARTUP_TIMEOUT_MS || 300000,
);
const HEALTH_POLL_MS = 500;
const LOG_RETENTION_DAYS = Number(process.env.FRACTO_LOG_RETENTION_DAYS || 30);
const ANSI_ESCAPE_PATTERN =
  /\u001B(?:\][^\u0007]*(?:\u0007|\u001B\\)|\[[0-?]*[ -/]*[@-~])/g;
const STRUCTURED_LOG_PREFIX = "@@FRACTO_LOG@@";
const child_processes = new Map();
const degraded_monitors = new Map();
const service_states = new Map(
  ALL_SERVICES.map((service) => [service.name, "pending"]),
);
const build_info_path = path.join(import.meta.dirname, "build-info.json");
const build_info = fs.existsSync(build_info_path)
  ? JSON.parse(fs.readFileSync(build_info_path, "utf8"))
  : null;
let shutting_down = false;
let server;

// Child services share a per-process secret for authenticated internal API calls.
if (!process.env.FRACTO_INTERNAL_SERVICE_TOKEN) {
  process.env.FRACTO_INTERNAL_SERVICE_TOKEN = randomBytes(32).toString("hex");
}
// Telemetry credentials never enter browser configuration or public topology.
let telemetry_collector = null;
if (process.env.FRACTO_TELEMETRY_ENABLED === "true") {
  process.env.FRACTO_TELEMETRY_DIRECTORY ||= path.join(import.meta.dirname, "logs", "telemetry");
  process.env.FRACTO_TELEMETRY_CONTEXT_TOKEN ||= randomBytes(32).toString("hex");
  process.env.FRACTO_TELEMETRY_TOKEN = randomBytes(32).toString("hex");
  if (/^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$/.test(process.env.FRACTO_TELEMETRY_DEPLOYMENT_ID || "")) {
    telemetry_collector = create_telemetry_collector({ availability: () => Object.fromEntries(service_states), authorize: async req => {
      if (process.env.FRACTO_ADMIN_SYNC_LAB_BYPASS === "true" && process.env.FRACTO_AUTH_MODE === "none" && process.env.FRACTO_AUTH_REQUIRED !== "true") return true;
      try {
        const response = await fetch(`http://127.0.0.1:${process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT}/auth/session`, { headers: { cookie: req.headers.cookie || "" }, signal: AbortSignal.timeout(5000) });
        if (!response.ok) return false;
        const session = await response.json();
        return session.authenticated && session.auth_state === "authenticated" && (session.user?.enabled === true || Number(session.user?.enabled) === 1) && session.user?.role === "admin";
      } catch { return false; }
    } });
    telemetry_collector.register("fracto-root", process.env.FRACTO_TELEMETRY_TOKEN);
  } else console.error("Telemetry disabled: stable FRACTO_TELEMETRY_DEPLOYMENT_ID required");
}
const root_telemetry = start_service_telemetry("fracto-root");
const server_configuration = new ServerConfiguration({
  store: configuration_store, deployment: deployment_environment, boot_id: configuration_boot_id,
  administrator: async (req) => {
    const response = await fetch(`http://127.0.0.1:${process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT}/auth/session`, {
      headers: { cookie: req.headers.cookie || "" }, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const session = await response.json();
    return session.authenticated && session.auth_state === "authenticated" &&
      (session.user?.enabled === true || Number(session.user?.enabled) === 1) && session.user?.role === "admin";
  },
});

if (!Number.isFinite(STARTUP_TIMEOUT_MS) || STARTUP_TIMEOUT_MS <= 0) {
  throw new Error("FRACTO_STARTUP_TIMEOUT_MS must be a positive number");
}
if (!Number.isFinite(LOG_RETENTION_DAYS) || LOG_RETENTION_DAYS <= 0) {
  throw new Error("FRACTO_LOG_RETENTION_DAYS must be a positive number");
}

const ensure_runtime_directories = () => {
  const runtime_directories = [
    TILE_INDEX_ROOT,
    path.join(import.meta.dirname, ASSETS_DIRECTORY),
    path.join(import.meta.dirname, LOGS_DIRECTORY),
  ];
  // Local-source mode reads authoritative tiles directly and must not create
  // or write into the persistent demand-cache directory.
  if (process.env.FRACTO_TILE_SOURCE_MODE !== "local") {
    runtime_directories.push(TILE_DATA_DIRECTORY);
  }
  runtime_directories.forEach((directory) => {
    fs.mkdirSync(directory, { recursive: true });
  });
};

const shutdown = (signal) => {
  if (shutting_down) return;
  shutting_down = true;
  const message = `Received ${signal}; stopping services.`;
  root_log(message);
  console.log(chalk.yellow(message));
  child_processes.forEach(({ child, log_stream }) => {
    if (!child.killed) {
      if (process.platform === "win32") {
        spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
          stdio: "ignore",
          shell: false,
        });
      } else {
        child.kill(signal);
      }
    }
  });
  degraded_monitors.forEach((timer) => clearInterval(timer));
  degraded_monitors.clear();
};

const exit_after_shutdown = (exit_code) => {
  telemetry_collector?.stop_stream();
  const finish = async () => {
    await Promise.race([root_telemetry.close().then(() => telemetry_collector?.close()), new Promise(resolve=>setTimeout(resolve,250))]);
    process.exit(exit_code);
  };
  if (server) {
    server.close(() => {void finish();});
  } else {
    void finish();
  }
};

const wait_for_health = async (service, child) => {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  const health_url = `http://127.0.0.1:${service.port}${service.health_path || "/"}`;
  let last_error = "no response";
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode) {
      throw new Error(
        `${service.name} exited during startup (code=${child.exitCode}, signal=${child.signalCode || "none"}). See ${path.join(LOGS_DIRECTORY, service.logfile)} for its output.`,
      );
    }
    try {
      const response = await fetch(health_url, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return;
      if (
        response.status === 503 &&
        service.degraded_health_env === "FRACTO_ALLOW_DEGRADED_DB" &&
        process.env.FRACTO_ALLOW_DEGRADED_DB === "true"
      ) {
        const message = `${service.name} is degraded; continuing without its database dependency.`;
        root_log(message);
        console.log(chalk.yellow(message));
        return "degraded";
      }
      last_error = `HTTP ${response.status}`;
    } catch (error) {
      last_error = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS));
  }
  throw new Error(
    `${service.name} was not healthy after ${STARTUP_TIMEOUT_MS}ms (${last_error})`,
  );
};

const start_service = async (service, show_output = false) => {
  service_states.set(service.name, "starting");
  const message = `Starting ${service.name}...`;
  root_log(message);
  console.log(chalk.cyan(message));
  const log_path = path.join(
    import.meta.dirname,
    LOGS_DIRECTORY,
    service.logfile,
  );
  const log_stream = fs.createWriteStream(log_path, { flags: "a" });
  const service_env = { ...process.env };
  if (telemetry_collector) {
    service_env.FRACTO_TELEMETRY_TOKEN = randomBytes(32).toString("hex");
    service_env.FRACTO_TELEMETRY_COLLECTOR_URL = `http://127.0.0.1:${process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT}`;
    telemetry_collector.register(service.name, service_env.FRACTO_TELEMETRY_TOKEN);
  }
  service_env.FRACTO_CONFIG_RUNTIME_TOKEN = randomBytes(32).toString("hex");
  service_env.FRACTO_CONFIG_SERVICE_ID = service.name;
  server_configuration.register_runtime(service.name, service_env.FRACTO_CONFIG_RUNTIME_TOKEN);
  if (service.name === SERVICE_NAME_UI)
    delete service_env.FRACTO_INTERNAL_SERVICE_TOKEN;
  const child = spawn(
    process.execPath,
    ["scripts/launch_service.js", service.name],
    {
      cwd: import.meta.dirname,
      env: service_env,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    },
  );
  const forward_output = (source, terminal, level) => {
    let pending = "";
    const write_record = (raw_message) => {
      if (!raw_message) return;
      const message = raw_message.replace(ANSI_ESCAPE_PATTERN, "");
      if (server_configuration.announce(service.name, message)) return;
      let structured_data = {};
      if (message.startsWith(STRUCTURED_LOG_PREFIX)) {
        try {
          structured_data = JSON.parse(
            message.slice(STRUCTURED_LOG_PREFIX.length),
          );
        } catch {
          structured_data = {};
        }
      }
      const record_message = structured_data.statement || message;
      log_stream.write(
        `${JSON.stringify({
          timestamp: new Date().toISOString(),
          service: service.name,
          level,
          message: record_message,
          segments: structured_data.segments || ansi_segments(raw_message),
          ...(structured_data.kind
            ? {
                kind: structured_data.kind,
                statement: structured_data.statement,
              }
            : {}),
        })}\n`,
      );
    };
    source.on("data", (chunk) => {
      // Preserve ANSI colors in the terminal, but persist structured records.
      const text = chunk.toString();
      // Failures must remain visible even for services with quiet normal output.
      if (show_output || level === "error") terminal.write(text);
      const lines = `${pending}${text}`.split(/\r?\n/);
      pending = lines.pop() || "";
      lines.forEach(write_record);
    });
    source.on("end", () => write_record(pending));
  };
  forward_output(child.stdout, process.stdout, "info");
  forward_output(child.stderr, process.stderr, "error");
  child.once("close", () => log_stream.end());
  child_processes.set(service.name, { child, log_stream });
  child.once("error", (error) => {
    const message = `${service.name}: ${error.message}`;
    root_log(message, "error");
    console.error(message);
  });
  const health_state = await wait_for_health(service, child);
  child.once("exit", (code, signal) => {
    void telemetry_collector?.interrupt(service.name);
    service_states.set(service.name, code === 0 ? "stopped" : "failed");
    if (!shutting_down) {
      const message = `${service.name} stopped unexpectedly (code=${code}, signal=${signal})`;
      root_log(message, "error");
      console.error(chalk.red(message));
      shutdown("SIGTERM");
      exit_after_shutdown(1);
    }
  });
  service_states.set(service.name, health_state || "healthy");
  if (health_state === "degraded") {
    const timer = setInterval(async () => {
      try {
        const response = await fetch(
          `http://127.0.0.1:${service.port}${service.health_path || "/"}`,
          {
            signal: AbortSignal.timeout(2000),
          },
        );
        if (response.ok) {
          service_states.set(service.name, "healthy");
          clearInterval(timer);
          degraded_monitors.delete(service.name);
          const message = `${service.name} recovered and is healthy.`;
          root_log(message);
          console.log(chalk.green(message));
        }
      } catch {
        // The dependency is still unavailable.
      }
    }, 5000);
    degraded_monitors.set(service.name, timer);
  }
  const status_message = `${service.name} is ${health_state || "healthy"} on port ${service.port}`;
  root_log(status_message);
  console.log(
    chalk[health_state === "degraded" ? "yellow" : "green"](status_message),
  );
};

const discover_runtime_ports = async (admin_service) => {
  const response = await fetch(`http://127.0.0.1:${admin_service.port}/ports`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw new Error(`Admin port discovery failed (HTTP ${response.status})`);
  const payload = await response.json();
  const discovered = payload?.ports || {};
  const service_keys = {
    [SERVICE_NAME_DATA]: "data",
    [SERVICE_NAME_ASSET]: "asset",
    [SERVICE_NAME_TILES]: "tiles",
    [SERVICE_NAME_ADMIN]: "admin",
    [SERVICE_NAME_UI]: "ui",
    [SERVICE_NAME_AI]: "ai",
  };
  const required = Object.values(service_keys);
  if (required.some((key) => !Number.isInteger(Number(discovered[key])))) {
    throw new Error("Admin returned an incomplete service-port map");
  }
  if (Number(discovered.admin) !== Number(admin_service.port)) {
    throw new Error(
      `Admin port map conflicts with its bootstrap port (${admin_service.port})`,
    );
  }
  const main_bootstrap_port = Number(
    process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT,
  );
  if (Number(discovered.main) !== main_bootstrap_port) {
    throw new Error(
      `Main port map conflicts with its bootstrap port (${main_bootstrap_port})`,
    );
  }
  ALL_SERVICES.forEach((service) => {
    const key = service_keys[service.name];
    if (key) service.port = Number(discovered[key]);
  });
  process.env.FRACTO_SERVER_PORT = `${Number(discovered.main || process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT)}`;
  process.env.FRACTO_DATA_PORT = `${discovered.data}`;
  process.env.FRACTO_ASSET_PORT = `${discovered.asset}`;
  process.env.FRACTO_TILES_PORT = `${discovered.tiles}`;
  process.env.FRACTO_ADMIN_PORT = `${discovered.admin}`;
  process.env.FRACTO_UI_PORT = `${discovered.ui}`;
  process.env.FRACTO_AI_PORT = `${discovered.ai}`;
  return discovered;
};

const create_main_server = () => {
  const app = express();
  if (telemetry_collector) app.use(telemetry_collector.router);
  app.use(telemetry_middleware);
  app.use("/server-config", server_configuration.router());
  app.use("/internal/server-config", server_configuration.internal_router(process.env.FRACTO_INTERNAL_SERVICE_TOKEN));
  app.use(create_service_cors());
  app.get("/", handle_main_status);
  app.get("/logs", require_enabled_user_if_configured, handle_logs);
  app.get("/auth/login", handle_auth_login);
  app.get("/auth/callback", handle_auth_callback);
  app.get("/auth/session", handle_auth_session);
  app.post("/auth/logout", handle_auth_logout);
  const health_response = create_health_handler(service_states, build_info, () => process.env.FRACTO_SERVER_NAME, configuration_boot_id, inference);
  app.get("/clients", handle_clients);
  app.get("/healthz", health_response);
  app.get("/readyz", health_response);
  app.get("/status", require_enabled_user_if_configured, handle_tile);
  const port = Number(process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT);
  const listener = app.listen(port, () => {
    const message = `Fracto main server is running on http://localhost:${port}`;
    root_log(message);
    console.log(chalk.green(message));
  });
  telemetry_collector?.attach(listener);
  return listener;
};

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    shutdown(signal);
    exit_after_shutdown(0);
  });
}

ensure_runtime_directories();
const auth_config = validate_auth_config();
if (auth_config.errors.length) {
  const message = `Authentication configuration warning: ${auth_config.errors.join("; ")}`;
  root_log(message, "warn");
  console.warn(chalk.yellow(message));
}
await validate_startup();

try {
  server = create_main_server();
  start_windows_startup_benchmark({
    port: Number(process.env.FRACTO_SERVER_PORT || FRACTO_SERVER_PORT),
  });
  const admin_service = ALL_SERVICES.find(
    (service) => service.name === SERVICE_NAME_ADMIN,
  );
  await start_service(admin_service, true);
  await discover_runtime_ports(admin_service);
  const tile_service = ALL_SERVICES.find(
    (service) => service.name === SERVICE_NAME_TILES,
  );
  const loading_message =
    "Loading compiled tile index before starting the remaining servers...";
  root_log(loading_message);
  console.log(chalk.cyan(loading_message));
  await start_service(tile_service, true);
  const ready_message =
    "Compiled tile index is ready. Starting Fracto servers.";
  root_log(ready_message);
  console.log(chalk.green(ready_message));

  const remaining_services = ALL_SERVICES.filter(
    (service) =>
      ![SERVICE_NAME_TILES, SERVICE_NAME_ADMIN].includes(service.name),
  );
  for (const service of remaining_services) {
    await start_service(service);
  }
  monitor_inference(inference, process.env.FRACTO_AI_PORT);
  // The tile service starts first to load its local index. Begin the remote
  // classification downloads only after every other service is healthy.
  fetch(`http://127.0.0.1:${tile_service.port}/preload_coverage`).catch(
    (error) => {
      const message = `Unable to start tile coverage preload: ${error.message}`;
      root_log(message, "error");
      console.error(chalk.yellow(message));
    },
  );
} catch (error) {
  root_log(error.message, "error");
  console.error(chalk.red(error.message));
  shutdown("SIGTERM");
  exit_after_shutdown(1);
}
