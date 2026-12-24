import fs from "node:fs";
import { randomUUID } from "node:crypto";
import {
  report as listenerReport,
  localAction,
  liveCheck,
} from "./listener-fleet.mjs";
import { pinsAt } from "./listener.mjs";
import { runtimeClient } from "./runtime-agent.mjs";
import { isNodePhase, activeApplication } from "./release.mjs";
import { verifiedStep } from "./cutover.mjs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import {
  check,
  exact,
  flight,
  directory,
  hash,
  jsonFile,
  operations,
  policy,
  uuid,
  version,
  write,
} from "./common.mjs";
import { empty } from "./inspect.mjs";
import { validate, drift } from "./jobs.mjs";
import { rebootBootId, rebootAgent } from "./reboot.mjs";
import { client, listenerConsole } from "./network.mjs";
import { checkTicket } from "./mesh-worker.mjs";
import {
  meshHeartbeat,
  cleanOperations,
  managedMesh,
  persistentProduction,
  validateStep,
  planSteps,
} from "./workflow.mjs";

export function workerEnvironment(env = process.env) {
  const out = {};
  for (const k of [
    "SystemRoot",
    "SystemDrive",
    "ProgramFiles",
    "ProgramData",
    "USERPROFILE",
    "HOME",
    "LOCALAPPDATA",
    "APPDATA",
    "TEMP",
    "TMP",
    "COMSPEC",
    "PATHEXT",
    "USERNAME",
    "USERDOMAIN",
  ])
    if (env[k]) out[k] = env[k];
  const bins = [path.dirname(process.execPath)];
  if (process.platform === "win32") {
    bins.push(
      path.join(env.ProgramFiles, "Git", "cmd"),
      path.join(env.ProgramFiles, "Docker", "Docker", "resources", "bin"),
      path.join(
        env.LOCALAPPDATA,
        "Programs",
        "DockerDesktop",
        "resources",
        "bin",
      ),
      path.join(env.SystemRoot, "System32"),
      env.SystemRoot,
    );
  } else bins.push("/usr/bin", "/bin");
  return {
    ...out,
    PATH: bins.join(path.delimiter),
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    GCM_INTERACTIVE: "Never",
    NODE_NO_WARNINGS: "1",
  };
}
// A worker is disposable. Its watchdog never changes the signed run.
export function workerWatchdog(child, plan, onTimeout, schedule = setTimeout) {
  const continuous = plan && persistentProduction(plan);
  const ms = !plan ? 150000 : continuous ? 86400000 : Math.max(1, plan.expires - Date.now());
  const timer = schedule(onTimeout, ms);
  if (continuous) child.on("message", (msg) => {
    if (msg === "progress") timer.refresh();
  });
  return timer;
}

export function worker(home, op, ticket) {
  const step = ticket ? checkTicket(home, ticket) : null;
  check(step || operations.includes(op));
  const continuous = step && persistentProduction(ticket.plan);
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      step
        ? [path.join(directory, "mesh-worker.mjs"), home]
        : [path.join(directory, "inspect.mjs"), home, op],
      {
        cwd: directory,
        shell: false,
        windowsHide: true,
        env: workerEnvironment(),
        stdio: [step ? "pipe" : "ignore", "pipe", "ignore", ...(continuous ? ["ipc"] : [])],
      },
    );
    let text = "",
      failure;
    function kill(reason) {
      if (failure) return;
      failure = reason;
      if (process.platform === "win32" && child.pid) {
        try {
          execFileSync(
            path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
            ["/pid", String(child.pid), "/t", "/f"],
            { windowsHide: true, timeout: 5000, stdio: "ignore" },
          );
        } catch {}
      }
      child.kill();
    }
    if (step) {
      child.stdin.on("error", () => kill("worker-failed"));
      child.stdin.end(JSON.stringify(ticket));
    }
    const timer = workerWatchdog(child, ticket?.plan, () => kill("timeout"));
    child.stdout.on("data", (chunk) => {
      if (text.length + chunk.length > 32768) kill("invalid-result");
      else text += chunk;
    });
    child.on("error", () => {
      failure = "worker-failed";
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      try {
        if (step)
          return resolve(
            continuous && failure === "timeout"
              ? { issue: "worker-timeout", retry: true }
              : failure || code !== 0
              ? null
              : validateStep(ticket.plan, step, JSON.parse(text)),
          );
        resolve(
          failure || code !== 0
            ? empty(failure || "worker-failed")
            : validate(JSON.parse(text)),
        );
      } catch {
        resolve(step ? null : empty("invalid-result"));
      }
    });
  });
}
export function validateJob(job, id, release, now = Date.now()) {
  exact(job, ["host", "id", "lease", "operation", "release", "expires"]);
  check(
    job.host === id &&
      uuid(job.id) &&
      uuid(job.lease) &&
      job.release === release &&
      Number.isSafeInteger(job.expires) &&
      job.expires >= now + 150000 &&
      job.expires <= now + 330000 &&
      operations.includes(job.operation),
  );
}
export async function runStep(home, ticket, execute = worker) {
  const step = checkTicket(home, ticket);
  const { plan, stage, lease } = ticket;
  if (managedMesh(plan.operation)) {
    // Each stage reconciles the actual state on both servers. Reclaimed leases
    // retry that check, including after an agent restart or a lost reply.
    return {
      id: plan.id,
      stage,
      lease,
      result: validateStep(plan, step, await execute(home, null, ticket)),
    };
  }
  // A signed operation is not permission to skip this host's earlier checks.
  for (const [i, group] of planSteps(plan).slice(0, stage).entries()) {
    const previous = group.find((s) => s.host === ticket.host);
    if (!previous) continue;
    const prior = jsonFile(home, "step-" + plan.id + "-" + i);
    check(prior.id === plan.id && prior.stage === i && prior.result);
    validateStep(plan, previous, prior.result);
    if (step.name === "track" && previous.name === "begin")
      check(ticket.job === prior.result.job);
  }
  const file = path.join(home, "step-" + plan.id + "-" + stage + ".json");
  const receipt = { id: plan.id, stage, lease, result: null };
  // Reserve before launching. A crash leaves an uncertain receipt, never a retry.
  try {
    fs.writeFileSync(file, JSON.stringify(receipt), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    check(saved.lease === lease);
    return saved;
  }
  try {
    receipt.result = validateStep(
      plan,
      step,
      await execute(home, null, ticket),
    );
  } catch {
    receipt.result = null;
  }
  write(file, receipt);
  return receipt;
}
export function deploymentWorker(home, message, session) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [path.join(directory, "cutover.mjs"), home],
      {
        cwd: directory,
        env: workerEnvironment(),
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    let output = "";
    const timeout = setTimeout(() => {
      try {
        if (process.platform === "win32" && child.pid)
          execFileSync(
            path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
            ["/pid", String(child.pid), "/t", "/f"],
            { timeout: 5000, windowsHide: true, stdio: "ignore" },
          );
        else child.kill();
      } catch {}
      resolve(null);
    }, 6000000);
    child.on("error", () => {
      clearTimeout(timeout);
      resolve(null);
    });
    child.stdout.on("data", (chunk) => {
      if (output.length < 65536) output += chunk;
    });
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timeout);
      try {
        resolve(
          code === 0 && output.length < 65536 ? JSON.parse(output) : null,
        );
      } catch {
        resolve(null);
      }
    });
    child.stdin.end(JSON.stringify({ message, session }));
  });
}
export function agent(home, send = client(home, "agent"), execute = worker) {
  const { id } = jsonFile(home, "identity");
  const { catalog } = policy(home);
  const { release } = catalog;
  let windowsBoot;
  try {
    windowsBoot = rebootBootId(home);
  } catch {
    /* a missing boot ID disables reboot only */
  }
  const boot =
    windowsBoot ??
    hash(
      os.hostname() +
        "-" +
        Math.round((Date.now() - os.uptime() * 1000) / 10000),
    );
  const spool = path.join(home, "outbox.json");
  const session = randomUUID(),
    agentNode = process.versions.node;
  async function inspectRuntime(op) {
    const r = validate(await execute(home, op));
    r.runtime.session = session;
    r.runtime.agentNode = agentNode;
    return r;
  }
  const runtime = runtimeClient(home, send, session, () =>
    inspectRuntime("host.inspect"),
  );
  let engine = "unknown",
    busy = false;
  const heartbeat = () =>
    send("poll", {
      version,
      release,
      boot,
      engine,
      busy,
      session,
      agentNode,
      listener: listenerReport(home, session, release),
      ...(Object.hasOwn(flight, id) &&
      fs.existsSync(path.join(home, "listener-keys.json"))
        ? { meshTrust: meshHeartbeat(home) }
        : {}),
    });
  return async () => {
    if (busy) return;
    if (fs.existsSync(spool)) {
      const receipt = jsonFile(home, "outbox");
      await send(
        Object.hasOwn(receipt, "stage") ? "record" : "finish",
        receipt,
      );
      fs.unlinkSync(spool);
    }
    const {
      job,
      workflow,
      runtime: repair,
      listener,
      deployment,
      reboot,
    } = await heartbeat();
    const scoped =
      fs.existsSync(path.join(home, "listener-keys.json")) &&
      pinsAt(home).scope === "listener-only";
    if (scoped)
      check(
        !repair &&
          (!deployment || !isNodePhase(deployment.phase)) &&
          !reboot &&
          (!workflow ||
            workflow.plan?.operation === "mesh.report" ||
            ((managedMesh(workflow.plan?.operation) ||
              cleanOperations.includes(workflow.plan?.operation)) &&
              workflow.plan.context?.authority)),
        "listener-only",
      );
    if (listener) {
      try {
        await liveCheck(home, activeApplication(home, catalog));
        localAction(home, id, session, catalog, listener);
      } catch {
        const plan = JSON.parse(Buffer.from(listener.ticket.body, "base64"));
        check(uuid(plan.id));
        // Preserve handoff evidence so an unacknowledged installation rolls back.
        await send("listenerfailure", { id: plan.id });
      }
      return;
    }
    if (!job && !workflow && !repair && !deployment && !reboot) return;
    if (!workflow && !repair && !deployment && !reboot)
      validateJob(job, id, release);
    busy = true;
    const pulse = setInterval(() => heartbeat().catch(() => {}), 12000);
    try {
      if (reboot) {
        return await rebootAgent(
          home,
          reboot,
          windowsBoot,
          session,
          send,
          () => inspectRuntime("host.inspect"),
          (r, app) => !drift(r, app, "host.inspect").length,
        );
      }
      if (deployment) {
        const { ticket, phase, lease, permit } = deployment;
        const { id: run } = JSON.parse(
          Buffer.from(ticket.approval.body, "base64"),
        );
        const report = (result) =>
          send("deploymentresult", { id: run, lease, session, result });
        if (scoped && !fs.existsSync(path.join(home, "freeze-deployment.json")))
          return await report(null);
        if (!isNodePhase(phase))
          return await report(
            await deploymentWorker(home, deployment, session),
          );
        try {
          const step = verifiedStep(home, deployment, session);
          await liveCheck(
            home,
            phase === "stage" ? { commits: step.plan.previous } : step.event,
          );
          const client = runtimeClient(
            home,
            (_, b) =>
              report({
                session,
                state: b.evidence.state,
                beforeHash: b.evidence.beforeHash,
              }),
            session,
            () => inspectRuntime("host.inspect"),
          );
          return await client({
            action: phase,
            permit,
            ticket: { event: ticket.event, approval: ticket.nodeApproval },
            deployment: step,
          });
        } catch {
          return await report(null);
        }
      }
      if (repair) {
        await runtime(repair);
        return;
      }
      if (workflow) {
        const { plan, stage, lease } = workflow;
        check(
          uuid(plan.id) &&
            uuid(lease) &&
            Number.isInteger(stage) &&
            workflow.host === id,
        );
        write(spool, { id: plan.id, stage, lease, result: null });
        let receipt;
        try {
          if (
            (!managedMesh(plan.operation) && plan.context.authority) ||
            ["mesh.prepare", "mesh.activate"].includes(plan.operation)
          )
            check(
              plan.context.frozen[id].session === session,
              "inspection-session-changed",
            );
          receipt = await runStep(home, workflow, execute);
        } catch {
          receipt = { id: plan.id, stage, lease, result: null };
        }
        write(spool, receipt);
        await send("record", receipt);
        fs.unlinkSync(spool);
        return;
      }
      // Persist a failure before starting. On a crash never relaunch blindly.
      const receipt = { id: job.id, lease: job.lease, result: empty() };
      write(spool, receipt);
      receipt.result = await inspectRuntime(job.operation);
      engine = receipt.result.engine;
      write(spool, receipt);
      await send("finish", receipt);
      fs.unlinkSync(spool);
    } finally {
      clearInterval(pulse);
      busy = false;
    }
  };
}
export async function serveAgent(home) {
  const { id } = jsonFile(home, "identity");
  process.title = "Fracto listener - " + id;
  console.log("Agent " + id + " polling " + policy(home).endpoint.ip);
  const log = listenerConsole();
  const send = client(home, "agent", log);
  let reported;
  const poll = agent(home, async (...args) => {
    try {
      return await send(...args);
    } catch (error) {
      reported = error;
      throw error;
    }
  });
  let delay = 5000;
  for (;;) {
    try {
      await poll();
      delay = 5000;
    } catch (error) {
      delay = Math.min(delay * 2, 30000);
      if (error !== reported)
        log.error("Local listener operation failed. Retrying.");
    } finally {
      reported = undefined;
    }
    await wait(delay + Math.random() * 500);
  }
}
