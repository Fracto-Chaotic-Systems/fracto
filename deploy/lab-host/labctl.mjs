import path from "node:path";
import fs from "node:fs";
import { hash } from "./common.mjs";
import { pinsAt, listenerOnly } from "./listener.mjs";
import { check, policy, read, write } from "./common.mjs";
import { coordinator, cli, listenerConsole } from "./network.mjs";
import { serveAgent, worker } from "./agent.mjs";
import { admin } from "./enroll.mjs";
import {
  cleanReadiness,
  readinessSummary,
  inspectionSummary,
  checkedManagementOnly,
} from "./inspect.mjs";
import { drift } from "./jobs.mjs";
import { cleanTools } from "./workflow.mjs";
import { activeApplication } from "./release.mjs";

async function main() {
  const [home, mode, ...args] = process.argv.slice(2);
  check(home && path.isAbsolute(home), "absolute-install-path-required");
  if (mode === "admin") return admin(home, args);
  if (mode === "agent") return serveAgent(home);
  if (mode === "coordinator") {
    process.title = "Fracto listener - coordinator";
    const { endpoint } = policy(home);
    const log = listenerConsole();
    const server = coordinator(home, log);
    server.on("error", () => {
      log.error("Coordinator bind failed");
      process.exitCode = 1;
    });
    server.listen(endpoint.port, endpoint.ip, () =>
      console.log("Listening on " + endpoint.ip + ":" + endpoint.port),
    );
    return;
  }
  if (mode === "doctor") {
    const result = await worker(home, "host.inspect");
    const issues = drift(
      result,
      activeApplication(home, policy(home).catalog),
      "host.inspect",
    );
    const report = {
      time: new Date().toISOString(),
      ok: !issues.length,
      result,
      issues,
    };
    write(path.join(home, "doctor.json"), report);
    return report;
  }
  if (mode === "probe-tls") {
    const { client } = await import("./network.mjs");
    const { id } = read(path.join(home, "identity.json"));
    const { version, release } = policy(home).catalog;
    const result = await client(home, "agent")("probe", { version, release });
    check(result.id === id && result.authenticated === true);
    if (
      fs.existsSync(path.join(home, "listener-keys.json")) &&
      listenerOnly(home, release)
    )
      check(
        result.listenerPins === hash(JSON.stringify(pinsAt(home))),
        "wrong-listener-authority",
      );
    return result;
  }
  if (mode === "run" && args[0] === "mesh.clean-check") {
    check(
      args.filter((a) => a !== "--json").join(" ") ===
        "mesh.clean-check --group flight --wait",
    );
    const tools = cleanTools(home);
    const raw = await cli(home, ["run", "mesh.check", ...args.slice(1)]);
    return cleanReadiness(raw, policy(home).catalog, tools);
  }
  // This flag never crosses the network or grants permission to operate.
  const index = args.indexOf("--checkout");
  const readiness = mode === "run" && args[0] === "mesh.readiness";
  if (readiness) {
    check(
      index > 0 &&
        !args.includes("--id") &&
        args[1] === "--group" &&
        args[2] === "flight",
      "paired-inspection-required",
    );
    args[0] = "mesh.check";
  }
  if (index !== -1) {
    check(
      (mode === "results" ||
        (mode === "run" &&
          ["host.inspect", "mesh.check"].includes(args[0]) &&
          args.includes("--wait"))) &&
        !args.includes("--host") &&
        index === args.length - 2 &&
        path.isAbsolute(args[index + 1]),
      "inspection-checkout-required",
    );
    const root = args[index + 1];
    const report = await cli(home, [mode, ...args.slice(0, index)]);
    const catalog = activeApplication(home, policy(home).catalog);
    return (readiness ? readinessSummary : inspectionSummary)(
      report,
      catalog,
      (...sets) => checkedManagementOnly(root, ...sets),
    );
  }
  return cli(home, [mode, ...args]);
}
try {
  const data = await main();
  if (data) {
    console.log(JSON.stringify(data, null, 2));
    if (
      data.ok === false &&
      (data.done !== false ||
        !["run", "auto", "v3"].includes(process.argv[3]) ||
        process.argv.includes("--wait"))
    )
      process.exitCode = 2;
  }
} catch (e) {
  console.error(
    "Lab operation failed: " +
      (/^[a-z-]{2,60}$/.test(e.message)
        ? e.message
        : (e.code ?? "check-configuration")),
  );
  process.exitCode = 1;
}
