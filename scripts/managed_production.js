import { randomUUID } from "node:crypto";
import { managed_policy } from "./inference_policy.js";
import {
  adapt_inference_controller,
  adapt_managed_controller,
} from "./managed_controller_adapter.js";
import { pathToFileURL } from "node:url";
import { verify_tag } from "./production_release.js";
import { MOUNT_CONTRACT } from "./managed_mounts.js";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { prepare_managed_inference } from "./managed_inference.js";
import {
  managed_log_snapshot,
  report_managed_failure,
} from "./managed_failure_report.js";
import {
  assert_registered_container,
  managed_docker,
} from "./managed_recovery.js";
const ROOT = path.resolve(import.meta.dirname, "..");
export function managed_production_plan({
  root = ROOT,
  action = "status",
} = {}) {
  if (
    ![
      "upgrade",
      "start",
      "stop",
      "status",
      "is-running",
      "logs",
      "rollback",
    ].includes(action)
  )
    throw Error("Unknown managed production action");
  const registry = JSON.parse(
    fs.readFileSync(path.join(root, ".fracto-production.json"), "utf8"),
  );
  if (registry.schema_version !== 1)
    throw Error("Unsupported managed production registration");
  const controller = path.join(
    root,
    ".fracto-managed",
    "manage-production.mjs",
  );
  if (!fs.statSync(controller).isFile())
    throw Error("Managed controller is missing");
  return {
    args: [controller, action],
    options: { cwd: root, stdio: "inherit", shell: false, windowsHide: true },
  };
}
export function run_managed_production({
  prepared,
  verify = verify_tag,
  root = ROOT,
  action = "status",
  run = spawnSync,
  inspect_current = () =>
    assert_registered_container(
      JSON.parse(
        fs.readFileSync(path.join(root, ".fracto-production.json"), "utf8"),
      ),
      managed_docker(root),
    ),
  log = console.log,
  error_log = console.error,
  prepare_engine = (policy) => prepare_managed_inference({ root, policy }),
} = {}) {
  const plan = managed_production_plan({ root, action });
  const controlled = ["upgrade", "rollback"].includes(action);
  const policy =
    controlled || action === "start" ? managed_policy(root) : "required";
  const source = controlled ? fs.readFileSync(plan.args[0], "utf8") : null;
  let environment = {};
  // A rollback restores captured configuration, rather than applying a newer
  // policy contract to the retained container.
  const contract_file = path.join(root, MOUNT_CONTRACT);
  if (action === "upgrade" && fs.existsSync(contract_file)) {
    const contract = JSON.parse(fs.readFileSync(contract_file, "utf8"));
    if (contract.schema_version !== 1)
      throw Error("Unsupported managed mount contract");
    if (Object.hasOwn(contract, "authentication_environment"))
      environment = contract.authentication_environment;
  }
  let adapted = controlled
    ? adapt_inference_controller(source, policy, environment)
    : null;
  if (prepared !== undefined) {
    const actual = verify(root);
    if (
      action !== "upgrade" ||
      !/^sha256:[a-f0-9]{64}$/.test(actual) ||
      (prepared !== true && prepared !== actual)
    )
      throw Error("Prepared production image changed");
    prepared = actual;
    adapted = adapt_managed_controller(adapted);
    plan.options.env = { ...process.env, FRACTO_HANDOFF_IMAGE: prepared };
  }
  if (["start", "upgrade"].includes(action)) {
    log("Managed inference policy: " + policy);
    if (policy === "required") {
      const code = prepare_engine(policy);
      if (code !== 0) return code;
    } else if (policy === "optional") {
      try {
        if (prepare_engine(policy) !== 0) throw Error();
      } catch {
        error_log(
          "Optional inference preparation failed. Continuing without model readiness.",
        );
      }
    }
    if (policy !== "required")
      log(
        "Skipping generation probes. AI HTTP readiness and schema checks remain enabled during upgrade.",
      );
  }
  if (action === "stop" && !inspect_current().State.Running) {
    log(
      "Managed production is already stopped; all containers and volumes retained.",
    );
    return 0;
  }
  const before = managed_log_snapshot(root, action);
  const invoke = (controller) =>
    run(
      process.execPath,
      [
        ...(prepared
          ? [
              "--import",
              pathToFileURL(path.join(root, "scripts", "managed_handoff.js"))
                .href,
            ]
          : []),
        controller,
        action,
      ],
      plan.options,
    );
  let result;
  if (adapted === source) result = invoke(plan.args[0]);
  else {
    const temporary = plan.args[0] + "." + randomUUID() + ".mjs";
    fs.writeFileSync(temporary, adapted, { flag: "wx", mode: 0o600 });
    try {
      result = invoke(temporary);
    } finally {
      fs.unlinkSync(temporary);
    }
  }
  if (result.error) throw result.error;
  if (
    action === "stop" &&
    result.status !== 0 &&
    !inspect_current().State.Running
  )
    return 0;
  const code = result.status ?? 1;
  if (code !== 0) report_managed_failure(root, before, error_log);
  return code;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    if (process.argv.length > 3)
      throw Error("Expected one managed production action");
    process.exitCode = run_managed_production({
      action: process.argv[2] || "status",
      prepared:
        process.argv[2] === "upgrade"
          ? process.env.FRACTO_PREPARED_IMAGE || true
          : undefined,
    });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
