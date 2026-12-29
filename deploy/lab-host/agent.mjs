import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import {
  report as listenerReport,
  localAction,
  listenerUpdateCheck,
  liveCheck,
} from "./listener-fleet.mjs";
import { pinsAt, listenerOnly } from "./listener.mjs";
import { runtimeClient } from "./runtime-agent.mjs";
import { isNodePhase, activeApplication, uiTicket, uiFailures, chunkSize } from "./release.mjs";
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
import { empty, managedContainer } from "./inspect.mjs";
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
export function agent(home, send = client(home, "agent"), execute = worker, preview = runUI) {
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
  let lastUI;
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
      ui,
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
    if (ui) {
      check(scoped && listenerOnly(home, release));
      const plan = uiTicket(ui, pinsAt(home).approver, release);
      check(plan.host === id && plan.session === session);
      if (lastUI?.id !== plan.id) {
        check(!lastUI || plan.issued > lastUI.issued, "ui-stale-request");
        busy = true;
        try {
          const result = fs.existsSync(path.join(home, "LISTENER-HOLD"))
            ? { current: null, backup: null, issue: "ui-unavailable" }
            : await preview(plan, plan.archive ? await receiveUI(plan,send) : ui.content, jsonFile(home, "identity").ip, (request) =>
                dockerUI(home, request),
              );
          lastUI = { id: plan.id, issued: plan.issued, result };
        } finally {
          busy = false;
        }
      }
      await send("uiresult", { id: plan.id, session, ...lastUI.result });
      return;
    }
    if (listener) {
      try {
        await listenerUpdateCheck(home, activeApplication(home, catalog));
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

export async function receiveUI(plan,send) {
  const parts = [];
  for (let offset=0;offset<plan.size;offset+=chunkSize) {
    const {part} = await send("uichunk",{id:plan.id,session:plan.session,offset});
    const bytes = Buffer.from(part,"base64");
    check(bytes.length === Math.min(chunkSize,plan.size-offset),"ui-invalid-asset");
    parts.push(bytes);
  }
  const bytes = Buffer.concat(parts);
  check(hash(bytes) === plan.archive && Date.now() < plan.issued+90000,"ui-invalid-asset");
  return bytes.toString("base64");
}
// This function also runs inside the container. Only the fixed function is
// code. All job data, including browser JS, travels separately on stdin.
export function overlayUI(root, request, require) {
  const fs = require("node:fs"),
    crypto = require("node:crypto");
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const { file, operation, expected, target, content } = request;
  const path = require("node:path");
  const bundle = file === "index.html";
  const dist = path.join(root,"dist");
  const asset = bundle ? path.join(dist,file) : path.join(dist,"assets",file);
  const save = path.join(root, ".fracto-undo-" + file);
  function read(name, max) {
    const stat = fs.lstatSync(name);
    if (!stat.isFile() || stat.size > max || fs.realpathSync(name) !== name)
      throw Error("ui-invalid-asset");
    return fs.readFileSync(name);
  }
  function atomic(name, bytes, mode) {
    const tmp = name + "." + crypto.randomUUID();
    fs.writeFileSync(tmp, bytes, { flag: "wx", mode });
    try {
      fs.renameSync(tmp, name);
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }
  if (!bundle && !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,119}-[A-Za-z0-9_-]{8}\.(js|css)$/.test(file))
    throw Error("ui-invalid-asset");
  const old = read(asset, 4 * 1024 * 1024);
  const current = sha(old);
  const record = fs.existsSync(save) ? JSON.parse(read(save, 6 * 1024 * 1024)) : null;
  const backup = record?.target === current ? record.previous : null;
  if (expected && current !== expected) throw Error("ui-base-mismatch");
  const manifest = id => path.join(root,".fracto-ui-"+id+".json");
  function validateFiles(files, install, previous) {
    const seen = new Set(), pending = [];
    let index;
    if (!Array.isArray(files) || files.length > 4096) throw Error("ui-invalid-asset");
    for (const item of files) {
      const {file,sha:sum,data} = item;
      if (typeof file !== "string" || seen.has(file) ||
          !file.split("/").every(p=>/^[a-z0-9_][a-z0-9_. -]*$/i.test(p)) ||
          !/^[a-f0-9]{64}$/.test(sum)) throw Error("ui-invalid-asset");
      seen.add(file);
      const name = path.join(dist,file);
      if (file === "index.html") {
        index = install ? Buffer.from(data,"base64") : previous ?? read(name,1048576);
        if (sha(index)!==sum) throw Error("ui-invalid-asset");
      } else if (install && data !== null) {
        if (!/^assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/.test(file) ||
            fs.realpathSync(path.dirname(name))!==path.dirname(name))
          throw Error("ui-invalid-asset");
        const bytes = Buffer.from(data,"base64");
        if (sha(bytes)!==sum) throw Error("ui-invalid-asset");
        if (fs.existsSync(name)) {
          if (sha(read(name,67108864))!==sum) throw Error("ui-base-mismatch");
        } else pending.push([name,bytes]);
      } else if (!fs.existsSync(name) || sha(read(name,67108864))!==sum)
        throw Error("ui-base-mismatch");
    }
    if (!index || (install && sha(index)!==target)) throw Error("ui-invalid-asset");
    for (const [name,bytes] of pending) atomic(name,bytes,0o644);
    return index;
  }
  if (operation === "ui.verify") {
    if (bundle && fs.existsSync(manifest(current)))
      validateFiles(JSON.parse(read(manifest(current),4194304)),false);
    return { current, backup };
  }
  let bytes;
  if (operation === "ui.undo") {
    if (!backup) throw Error("ui-no-backup");
    bytes = Buffer.from(record.content, "base64");
    if (sha(bytes) !== backup) throw Error("ui-no-backup");
    if (bundle && fs.existsSync(manifest(backup)))
      validateFiles(JSON.parse(read(manifest(backup),4194304)),false,bytes);
  } else {
    bytes = Buffer.from(content, "base64");
    if (bundle) {
      if (operation!=="ui.apply" || sha(bytes)!==request.archive) throw Error("ui-invalid-asset");
      const packet = JSON.parse(require("node:zlib").gunzipSync(bytes,{maxOutputLength:100*1024*1024}));
      if (packet.version!==1) throw Error("ui-invalid-asset");
      bytes = validateFiles(packet.files,true);
      atomic(manifest(target),JSON.stringify(packet.files.map(({file,sha})=>({file,sha}))),0o600);
    }
    if (operation !== "ui.apply" || sha(bytes) !== target)
      throw Error("ui-invalid-asset");
    atomic(
      save,
      JSON.stringify({ target, previous: current, content: old.toString("base64") }),
      0o600,
    );
  }
  atomic(asset, bytes, 0o644);
  return { current: sha(bytes), backup: operation === "ui.apply" ? current : null };
}

export function dockerUI(home, request, execute = execFileSync) {
  const { root, context } = jsonFile(home, "machine");
  const docker = (args, input) =>
    execute("docker", args, {
      input,
      cwd: root,
      env: workerEnvironment(),
      encoding: "utf8",
      windowsHide: true,
      timeout: request.archive ? 45000 : 12000,
      maxBuffer: 8192,
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  check(
    docker(["context", "show"]) === context &&
      /^(npipe|unix):/.test(
        docker([
          "context",
          "inspect",
          "--format",
          "{{.Endpoints.docker.Host}}",
          context,
        ]),
      ),
  );
  const c = fs.existsSync(path.join(root,".fracto-production.json")) ? managedContainer(root) : {
    container_id:docker(["compose","-f","compose.yaml","ps","-q","--no-trunc","fracto"]),
    image_id:JSON.parse(fs.readFileSync(path.join(root,".git","fracto-build.json"))).image,
  };
  check(/^[a-f0-9]{64}$/.test(c.container_id) && /^sha256:[a-f0-9]{64}$/.test(c.image_id));
  check(
    docker([
      "container",
      "inspect",
      "--format",
      "{{.Image}} {{.State.Running}}",
      c.container_id,
    ]) ===
      c.image_id + " true",
  );
  const code =
    "try {console.log(JSON.stringify((" +
    overlayUI.toString() +
    ')("/app/servers/fracto-ui",JSON.parse(require("node:fs").readFileSync(0)),require)))}' +
    "catch(e){console.log(JSON.stringify({issue:e.message}))}";
  const result = JSON.parse(
    docker(
      ["exec", "-i", c.container_id, "node", "--input-type=commonjs", "-e", code],
      JSON.stringify(request),
    ),
  );
  if (result.issue) throw Error(result.issue);
  return result;
}

export async function runUI(plan, content, ip, execute, get = fetch) {
  let current = null,
    backup = null;
  try {
    ({ current, backup } = execute({ ...plan, content }));
    const res = await get("http://" + ip + ":3000/" + (plan.file==="index.html" ? "" : "assets/"+plan.file), {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    check(res.status === 200, "ui-verification-failed");
    const h = createHash("sha256");
    let total = 0;
    for await (const part of res.body) {
      total += part.length;
      check(total <= 4194304, "ui-verification-failed");
      h.update(part);
    }
    check(h.digest("hex") === current, "ui-verification-failed");
    return { current, backup, issue: null };
  } catch (e) {
    return {
      current,
      backup,
      issue: uiFailures.includes(e.message)
        ? e.message
        : current
          ? "ui-verification-failed"
          : "ui-unavailable",
    };
  }
}
