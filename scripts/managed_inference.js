import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  assert_registered_container,
  managed_docker,
} from "./managed_recovery.js";

/** Invoke the service-owned host preparation command with retained, non-secret settings. */
export function prepare_managed_inference({
  root,
  policy = "required",
  platform = process.platform,
  run = spawnSync,
  inspect_current = () =>
    assert_registered_container(
      JSON.parse(
        fs.readFileSync(path.join(root, ".fracto-production.json"), "utf8"),
      ),
      managed_docker(root),
    ),
} = {}) {
  if (policy === "disabled" || platform !== "win32") return 0;
  const directory = path.join(root, "servers/fracto-ai-server");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "package.json"), "utf8"),
  );
  const command = manifest.fracto?.commands?.prepare_managed_inference;
  if (typeof command !== "string")
    throw Error(
      "AI service is missing prepare_managed_inference; update the service checkout before retrying",
    );
  const entry = path.resolve(directory, command);
  const relative = path.relative(directory, entry);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    throw Error("Invalid AI preparation executable");
  const environment = { FRACTO_AI_INFERENCE_POLICY: policy };
  const allowed = new Set([
    "FRACTO_AI_ENGINE",
    "FRACTO_AI_MODEL",
    "FRACTO_OLLAMA_URL",
    "FRACTO_OLLAMA_ALLOW_HOST_GATEWAY",
  ]);
  for (const item of inspect_current().Config.Env || []) {
    const separator = item.indexOf("=");
    const key = item.slice(0, separator);
    if (separator > 0 && allowed.has(key))
      environment[key] = item.slice(separator + 1);
  }
  const result = run(process.execPath, [entry], {
    cwd: directory,
    input: JSON.stringify(environment),
    stdio: ["pipe", "inherit", "inherit"],
    encoding: "utf8",
    timeout: policy === "optional" ? 10000 : 210000,
    windowsHide: true,
    shell: false,
  });
  if (result.error)
    throw Error("Managed inference preparation could not complete");
  return result.status ?? 1;
}
