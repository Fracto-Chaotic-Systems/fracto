// Evaluated before startup constants/authentication and inherited by child services.
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ServerConfigurationStore, apply_startup_configuration } from "../utils/server_configuration_store.js";

export const configuration_store = new ServerConfigurationStore(
  process.env.FRACTO_CONFIGURATION_DIR || path.resolve(import.meta.dirname, "../runtime/configuration"),
);
export const deployment_environment = apply_startup_configuration(configuration_store, process.env);
export const configuration_boot_id = randomUUID();
