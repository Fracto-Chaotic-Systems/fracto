import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export function inference_policy(env) {
  const value = env.FRACTO_AI_INFERENCE_POLICY;
  if (value) {
    if (!["required", "optional", "disabled"].includes(value))
      throw Error(
        "FRACTO_AI_INFERENCE_POLICY must be required, optional or disabled",
      );
    return value;
  }
  return env.FRACTO_AUTH_MODE === "none" &&
    env.FRACTO_AUTH_REQUIRED !== "true" &&
    env.FRACTO_ADMIN_SYNC_LAB_BYPASS === "true"
    ? "optional"
    : "required";
}

export function managed_policy(root, host = process.env) {
  const file = path.join(root, ".env");
  const declared = fs.existsSync(file)
    ? parseEnv(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
    : {};
  return inference_policy({ ...declared, ...host });
}

// Probe only public engine metadata. Never wait for a model on the health path.
export function monitor_inference(
  status,
  port,
  request = fetch,
  warn = console.warn,
) {
  if (status.policy === "disabled") return;
  const check = async () => {
    let next = "unavailable";
    try {
      const response = await request(
        "http://127.0.0.1:" + port + "/engine/status",
        {
          signal: AbortSignal.timeout(5000),
          redirect: "error",
        },
      );
      if (response.ok) {
        const { state } = await response.json();
        if (
          [
            "ready",
            "model_missing",
            "busy",
            "warming",
            "configuration_error",
          ].includes(state)
        )
          next = state;
      }
    } catch {
      /* Engine availability is independent of HTTP readiness. */
    }
    if (next !== status.state && !["ready", "busy", "warming"].includes(next))
      warn("AI inference: " + next + " (" + status.policy + ")");
    status.state = next;
  };
  void check();
  return setInterval(check, 30000).unref();
}
