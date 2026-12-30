import {
  listenerOnly,
  pinsAt,
  readApplication,
  verifyTicket,
  verifyArtifact,
  routineTarget,
  installed,
  current,
  maintenanceOpen,
} from "./listener.mjs";
import { ListenerFleet } from "./listener-fleet.mjs";
import { spawnSync } from "node:child_process";
import { Reboots, signPermit, verifyReboot } from "./reboot.mjs";
import { createInterface } from "node:readline/promises";
import {
  ReleaseJournal,
  uiAsset, uiOperations, uiLimit, uiTicket, bundleLimit,
  eventFor,
  isNodePhase,
  activeApplication,
  maintenanceWindow,
  releaseTrust,
  signRelease,
} from "./release.mjs";
import https from "node:https";
import { isIPv4 } from "node:net";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { bounded, digest, localPath, marker } from "./common.mjs";
import { isDeepStrictEqual as same } from "node:util";
import { flight } from "./common.mjs";
import { cleanReadiness } from "./inspect.mjs";
import {
  automatic, candidate, preparedApplication, managedMesh, cleanGate, cleanPlan, cleanOperations, meshApproval, pausedStartup,
  authorize, fingerprint, maintenance, stages, populatedFiles,
} from "./workflow.mjs";
import path from "node:path";
import { randomUUID, createPublicKey } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { check, hash, jsonFile, operations, policy, tls, uuid, workflows } from "./common.mjs";
import { Journal } from "./jobs.mjs";
import {
  trust,
  verifiedEvent,
  manifestId,
  dispatchPermit,
  seal,
  validateApproval,
} from "./runtime.mjs";

async function body(req) {
  const size = Number(req.headers["content-length"]);
  check(Number.isInteger(size) && size > 0 && size <= 65536);
  const parts = [];
  let total = 0;
  for await (const part of req) {
    total += part.length;
    check(total <= size);
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}
export function principal(registry, endpoint, ip, cert) {
  if (ip === endpoint.ip) {
    for (const id of ["observer", "operator"])
      if (cert === registry.clients[id]) return id;
  }
  for (const [id, a] of Object.entries(registry.agents)) {
    if (a.enabled && a.ip === ip && a.cert === cert) return id;
  }
  throw Error("denied");
}
// One short line per listener exchange. Never print raw paths, request
// bodies, ticket contents, credentials, worker output or error messages.
const routes = new Set([
  "uistart", "uistatus", "uiresult", "uichunk",
  "hosts", "status", "events", "results", "probe", "poll", "finish", "run",
  "plan", "cancel", "listenerplan", "listenerstart", "listenerfailure",
  "record", "workflow", "submit", "runtime", "runtimeplan", "runtimestart",
  "releaseplan", "releasestart", "deploymentresult", "rebootplan",
  "rebootstart", "rebootresult", "reconcile",
]);
const names = new Set([automatic,candidate, ...operations, ...workflows, ...uiOperations, "listener.update",
  "release.prepare", "release.update", "runtime.update", "host.reboot"]);
const phases = new Set(["preflight","stage","switch","verify","ack","prepare",
  "commit","rollback","restart","reboot","confirm","apply","check"]);

const colors = {
  request: "94",
  ok: "92",
  warning: "38;5;208",
  error: "91",
  polling: "97",
};

// One sequence per visible terminal, shared across the coordinator's peers.
// Keep ANSI and display suppression out of CLI JSON and the operation journal.
export function listenerConsole({
  write = console.log,
  error = console.error,
  color = process.stdout.isTTY && !process.env.NO_COLOR,
} = {}) {
  let polls = 0;
  const paint = (kind, text) =>
    color ? "\x1b[" + colors[kind] + "m" + text + "\x1b[0m" : text;
  return {
    exchange(request, response, kind, routinePoll) {
      if (!routinePoll) polls = 0;
      else if (polls === 2) return;
      else if (++polls === 2) {
        write(paint("polling", "polling in progress"));
        return;
      }
      write(paint("request", request) + " " + paint(kind, response));
    },
    error(message) {
      polls = 0;
      error(paint("error", message));
    },
  };
}

function outcome(action, reply, failure) {
  if (failure) return ["error", failure];
  if (action === "listenerfailure") return ["error", "failed"];
  const state = reply?.state;
  if (["failed", "uncertain"].includes(state)) return ["error", state];
  if (["blocked", "cancelled", "expired"].includes(state)) return ["warning", state];
  if (reply?.accepted === false) return ["warning", "not accepted"];
  if (reply?.warnings?.length || reply?.issues?.length) return ["warning", "warning"];
  if (state === "running") return ["ok", state];
  if (reply?.ok === false) return ["warning", "blocked"];
  return ["ok", state === "succeeded" ? state : reply?.accepted ? "accepted" : "ok"];
}

function trace(log, start, direction, peer, ip, action, data, reply, failure) {
  if (!log) return;
  try {
    const request = [
      new Date().toISOString().slice(11, 23) + "Z",
      direction,
      /^[a-z][a-z0-9-]{0,31}$/.test(peer) ? peer : "unknown",
      isIPv4(ip) ? ip : "",
      routes.has(action) ? action : "request",
    ];
    const response = [];
    if (!failure) {
      const work = reply?.job ?? reply?.workflow?.plan ?? reply?.plan ?? reply;
      const op = work?.operation ?? data?.operation ?? data?.plan?.operation;
      const details = action === "poll" ? response : request;
      if (action === "poll") {
        const kind = ["listener","deployment","reboot","runtime"].find(k => reply?.[k]);
        if (kind) {
          const phase = reply[kind].action ?? reply[kind].phase;
          details.push("->", kind, phases.has(phase) ? phase : "");
        } else if (names.has(op)) details.push("->", op);
        else details.push(data?.busy ? "busy" : "idle");
      } else if (names.has(op)) details.push(op);
      const id = work?.id ?? data?.id;
      if (typeof id === "string" && uuid(id)) details.push("#" + id.slice(0,8));
    }
    const [kind, status] = outcome(action, reply, failure);
    response.push(status, Math.round(performance.now() - start) + "ms");
    const left = request.filter(Boolean).join(" ");
    const right = response.filter(Boolean).join(" ");
    if (typeof log === "function") return log(left + " " + right);
    // A successful empty reply is a heartbeat. Never suppress a dispatch
    // or an error just because it arrived on the poll route.
    const heartbeat =
      action === "poll" && !failure && reply && Object.keys(reply).length === 0;
    log.exchange(left, right, kind, heartbeat);
  } catch { /* Console output must never affect an operation. */ }
}

export function coordinator(home, log) {
  const { endpoint, catalog } = policy(home);
  const journal = new Journal(
    path.join(home, "jobs.sqlite"),
    catalog,
    Date.now,
    () => maintenance(home, catalog.release, Date.now()),
    () => {
      const gate = trust(
        home,
        activeApplication(home, catalog).release,
        Date.now(),
      );
      const pub = createPublicKey(
        fs.readFileSync(path.join(home, "dispatch.key")),
      ).export({ format: "jwk" });
      check(
        pub.n === gate.dispatch.n &&
          pub.n !== gate.approver.n &&
          pub.n !== gate.publisher.n,
      );
      return gate;
    },
  );
  const scoped =
    fs.existsSync(path.join(home, "listener-keys.json")) &&
    listenerOnly(home, catalog.release);
  if (scoped) {
    journal.uiKey = pinsAt(home).approver;
    journal.uiChunk = (p,offset,length) => {
      const fd = fs.openSync(localPath(home,"ui-"+p.id+".gz"),"r");
      try {
        const bytes = Buffer.alloc(length);
        check(fs.readSync(fd,bytes,0,length,offset) === length);
        return bytes.toString("base64");
      } finally {fs.closeSync(fd)}
    };
    journal.work.clean = () => cleanGate(home).clean;
    journal.work.gate = () => cleanGate(home);
  }
  if (fs.existsSync(path.join(home, "listener-keys.json"))) {
    journal.listener = new ListenerFleet(home, catalog);
    journal.listener.attach(journal.db);
    if (scoped || fs.existsSync(path.join(home, "deployment.json")))
      journal.deploy = new ReleaseJournal(journal.db, home, catalog);
    if (!scoped && journal.deploy) journal.reboot = new Reboots(journal.deploy);
  }
  const server = https.createServer(
    {
      ...tls(home, "server"),
      requestCert: true,
      requestTimeout: 10000,
      headersTimeout: 5000,
      maxHeaderSize: 4096,
    },
    async (req, res) => {
      const start = performance.now(),
        ip = req.socket.remoteAddress;
      let actor = "unknown",
        data,
        reply;
      res.once("close", () =>
        trace(
          log,
          start,
          "IN",
          actor,
          ip,
          req.url.slice(4),
          data,
          reply,
          !res.writableFinished
            ? "disconnected"
            : res.statusCode === 200
              ? null
              : "denied",
        ),
      );
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      try {
        check(
          req.socket.authorized &&
            req.method === "POST" &&
            req.headers["content-type"] === "application/json" &&
            !req.headers.origin &&
            !req.headers["x-forwarded-for"] &&
            !req.headers["transfer-encoding"] &&
            /^\/v1\/[a-z]+$/.test(req.url),
        );
        data = await body(req);
        const registry = jsonFile(home, "registry");
        const peer = req.socket.getPeerCertificate();
        actor = principal(
          registry,
          endpoint,
          req.socket.remoteAddress,
          hash(peer.raw),
        );
        if (journal.deploy)
          journal.runtime.catalog = activeApplication(home, catalog);
        if (scoped) {
          check(
            [
              "hosts",
              "status",
              "events",
              "results",
              "probe",
              "poll",
              "finish",
              "run",
              "plan",
              "cancel",
              ...(fs.existsSync(path.join(home, "freeze-deployment.json"))
                ? ["releaseplan", "releasestart", "deploymentresult"]
                : []),
              "listenerplan",
              "listenerstart",
              "listenerfailure",
              "uistart", "uistatus", "uiresult", "uichunk",
              "record",
              "workflow",
              "submit",
            ].includes(req.url.slice(4)),
            "listener-only",
          );
          if (req.url === "/v1/submit") checkScopedSubmission(data.plan);
        }
        let observed;
        if (scoped && actor === "operator" &&
            ["/v1/listenerplan", "/v1/listenerstart"].includes(req.url)) {
          const head = journal.work.head();
          if (head?.plan.operation === "mesh.activate" && head.state === "uncertain") {
            observed = await pausedStartup(head);
            check(fingerprint(registry) === fingerprint(jsonFile(home, "registry")));
          }
        }
        if (scoped && actor === "operator" && req.url === "/v1/workflow" &&
            data.operation === candidate && data.control === "resume") {
          const head = journal.work.head();
          if (head?.context.paused && !head.context.deferredReplica && head.stage === 2 &&
              head.issue === "lab182-v3-select-expected-empty-paused-v3" &&
              head.plan.context.scope.run === data.run) {
            const { observePausedReplica } = await import("./mesh-worker.mjs");
            observed = await observePausedReplica(head.plan);
            check(fingerprint(registry) === fingerprint(jsonFile(home, "registry")));
          }
        }
        reply = journal.dispatch(actor, registry, req.url.slice(4), data, observed);
        if (scoped && req.url === "/v1/probe")
          reply.listenerPins = hash(JSON.stringify(pinsAt(home)));
        if (req.url === "/v1/rebootresult" && reply.permit)
          reply.permit = signPermit(home, reply.permit);
        if (
          req.url === "/v1/poll" &&
          reply.deployment &&
          isNodePhase(reply.deployment.phase)
        ) {
          const { ticket, phase } = reply.deployment;
          reply.deployment.permit = dispatchPermit(
            { ticket: { approval: ticket.nodeApproval }, action: phase },
            actor,
            data.session,
            fs.readFileSync(path.join(home, "dispatch.key")),
          );
        }
        if (req.url === "/v1/poll" && reply.runtime) {
          reply.runtime.permit = dispatchPermit(
            reply.runtime,
            actor,
            data.session,
            fs.readFileSync(path.join(home, "dispatch.key")),
          );
        }
        if (req.url === "/v1/hosts") {
          if (
            journal.deploy &&
            (!scoped ||
              fs.existsSync(path.join(home, "freeze-deployment.json")))
          ) {
            try {
              const keys = bounded(
                path.join(
                  home,
                  scoped ? "freeze-deployment.json" : "deployment.json",
                ),
              );
              const notice = scoped
                ? { release: keys.release }
                : bounded(path.join(home, "releases", "latest.json"));
              const packet = journal.deploy.packet(notice.release),
                event = eventFor(packet, keys);
              check(
                event.release === notice.release &&
                  (scoped || manifestId(packet) === notice.manifest),
              );
              reply.availableRelease = {
                release: event.release,
                manifest: manifestId(packet),
                commits: event.commits,
                node: event.spec.node,
                issued: event.issued,
              };
            } catch {
              reply.availableRelease = { issue: "missing-or-unverified-event" };
            }
          }
          const active = journal.runtime.catalog;
          reply.applicationRelease = active.release;
          const file = path.join(home, "releases", active.release + ".json");
          if (fs.existsSync(file)) {
            try {
              const packet = bounded(file);
              const event = verifiedEvent(
                packet,
                bounded(
                  path.join(
                    home,
                    scoped ? "freeze-deployment.json" : "runtime-trust.json",
                  ),
                ).publisher,
                active.commits,
              );
              reply.runtimeEvent = {
                release: event.release,
                digest: manifestId(packet),
                issued: event.issued,
                node: event.spec.node,
              };
            } catch {
              reply.runtimeEvent = { issue: "unverified-event" };
            }
          }
        }
        res.end(JSON.stringify(reply));
      } catch {
        res.writeHead(403);
        res.end('{"error":"denied"}');
      }
    },
  );
  server.maxConnections = 64;
  server.maxRequestsPerSocket = 1;
  server.setTimeout(12000, (s) => s.destroy());
  server.once("close", () => journal.close());
  return server;
}
export function client(home, role = "operator", log) {
  const { endpoint } = policy(home);
  check(["agent", "operator", "observer"].includes(role));
  const opts = {
    ...tls(home, role),
    host: endpoint.ip,
    port: endpoint.port,
    agent: false,
    method: "POST",
    localAddress: role === "agent" ? jsonFile(home, "identity").ip : endpoint.ip,
  };
  const request = (action, payload = {}) =>
    new Promise((resolve, reject) => {
      const data = Buffer.from(JSON.stringify(payload));
      const req = https.request(
        {
          ...opts,
          path: "/v1/" + action,
          signal: AbortSignal.timeout(15000),
          headers: {
            "Content-Type": "application/json",
            "Content-Length": data.length,
          },
        },
        (res) => {
          let total = 0;
          const chunks = [];
          res.on("error", reject);
          res.on("data", (part) => {
            total += part.length;
            if (total > 4 * 1024 * 1024) res.destroy(Error("oversize"));
            else chunks.push(part);
          });
          res.on("end", () => {
            try {
              check(res.statusCode === 200, "request-denied");
              resolve(JSON.parse(Buffer.concat(chunks).toString()));
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on("error", reject);
      req.end(data);
    });
  if (!log) return request;
  return async (action, payload) => {
    const start = performance.now();
    let reply, failure;
    try {
      reply = await request(action, payload);
      return reply;
    } catch (error) {
      failure =
        error.message === "request-denied"
          ? "denied"
          : ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ABORT_ERR"].includes(error.code)
            ? error.code
            : "failed";
      throw error;
    } finally {
      trace(
        log,
        start,
        "OUT",
        "coordinator",
        endpoint.ip,
        action,
        payload,
        reply,
        failure,
      );
    }
  };
}
// Local CLI only. No HTTP route can request a signature or supply a key path.
export async function routineDeployment(
  home,
  catalog,
  release,
  send,
  pause = wait,
) {
  check(digest(release));
  const gate = () => {
    const t = releaseTrust(home, catalog);
    const w = maintenanceWindow(t, "automatic", t.automation?.hosts);
    check(w.start <= Date.now(), "automatic-window-closed");
    const latest = bounded(localPath(home, "releases", "latest.json"));
    check(
      latest.release === release && digest(latest.manifest),
      "release-superseded",
    );
    return { t, w, latest };
  };
  const { latest } = gate();
  const status = await send("hosts");
  check(
    status.availableRelease?.release === release &&
      status.availableRelease.manifest === latest.manifest,
    "unverified-release",
  );
  if (status.applicationRelease === release)
    return { ok: true, state: "unchanged", release };
  async function finish(result, id, expires) {
    while (!result.done) {
      check(Date.now() < expires + 30000, "deployment-timeout");
      await pause(3000);
      result = await send("status", { id });
    }
    check(result.id === id);
    return result;
  }
  const spec = { operation: "host.inspect", group: "lab" };
  const inspection = await send("plan", spec);
  check(inspection.ok, "offline-member");
  const id = randomUUID();
  const report = await finish(
    await send("run", { ...spec, id, release: inspection.release }),
    id,
    Date.now() + 300000,
  );
  // A new origin/main is expected. Require exactly the published target there.
  check(
    report.hosts.length > 0 &&
      report.hosts.every(
        (h) =>
          h.deployment &&
          h.result.backup === "ok" &&
          h.result.marker === "ok" &&
          marker(h.result.remote) === release &&
          marker(h.deployment.commits) === status.applicationRelease &&
          h.issues.every((issue) => issue.kind === "remote"),
      ),
    "inspection-failed",
  );
  let preparation = null;
  for (const operation of ["release.prepare", "release.update"]) {
    const draft = await send("releaseplan", {
      release,
      preparation,
      upgradeNode: false,
      scheduled: false,
    });
    const { t, w, latest: current } = gate();
    const { plan, event } = draft;
    if (
      operation === "release.update" &&
      plan.hosts.some((h) => h.prepared.db.pending.length)
    )
      throw Error("independent-review-required");
    check(
      plan.operation === operation &&
        plan.preparation === preparation &&
        plan.release === release &&
        marker(plan.previous) === status.applicationRelease &&
        manifestId(event) === latest.manifest &&
        current.manifest === latest.manifest &&
        plan.hosts.length === report.hosts.length &&
        plan.hosts.every((h) => report.hosts.some((x) => x.id === h.id)),
      "stale-plan",
    );
    const ticket = signRelease(
      { event, plan: { ...plan, expires: Math.min(plan.expires, w.end) } },
      t,
      fs.readFileSync(localPath(home, "routine.key")),
      undefined,
      true,
    );
    console.error(operation + " run ID " + plan.id);
    const result = await finish(
      await send("releasestart", { ticket }),
      plan.id,
      Math.min(plan.expires, w.end),
    );
    check(
      result.ok && result.state === (preparation ? "succeeded" : "prepared"),
      "deployment-blocked",
    );
    if (preparation) return result;
    preparation = plan.id;
  }
}

export async function confirmOperation(
  home,
  operation,
  draft,
  confirm,
  catalog = policy(home).catalog,
) {
  const patch = operation === "runtime.update";
  check(patch || operation === "host.reboot");
  const plan = patch ? draft.plan : draft;
  check(plan.operation === operation && uuid(plan.id));
  const review = hash(JSON.stringify(plan));
  const target = patch
    ? verifiedEvent(
        draft.event,
        bounded(localPath(home, "runtime-trust.json")).publisher,
        activeApplication(home, catalog).commits,
      ).spec.node
    : undefined;
  check(
    (await confirm({ plan, target, review })) === review,
    "confirmation-required",
  );
  const key = fs.readFileSync(
    localPath(home, patch ? "patch.key" : "reboot.key"),
  );
  const approval = seal(plan, key);
  if (!patch) {
    verifyReboot(approval, releaseTrust(home, catalog));
    return approval;
  }
  const ticket = { event: draft.event, approval, patch: true };
  const active = activeApplication(home, catalog);
  validateApproval(
    ticket,
    trust(home, active.release, Date.now()),
    active.commits,
    Date.now(),
  );
  return ticket;
}
async function promptOperator(details) {
  check(
    process.stdin.isTTY && process.stderr.isTTY,
    "interactive-console-required",
  );
  console.error(JSON.stringify(details, null, 2));
  const prompt = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    return await prompt.question(
      "Enter the reviewed digest to authorize this operation > ",
    );
  } finally {
    prompt.close();
  }
}
// Sign only an explicitly reviewed, short-lived listener plan. Never
// expose this local key through an RPC or reuse an application signing key.
export function authorizeListener(home, plan, review) {
  const { catalog } = policy(home);
  check(
    plan.scope === "listener-only" &&
      plan.operation === "listener.update" &&
      listenerOnly(home, catalog.release) &&
      digest(review) &&
      review === hash(JSON.stringify(plan)) &&
      digest(plan.target) &&
      plan.policy === hash(JSON.stringify(catalog)) &&
      plan.expires <= maintenanceOpen(home, catalog.release).until,
    "confirmation-required",
  );
  const keys = pinsAt(home);
  const target = verifyArtifact(
    bounded(localPath(home, "available", plan.target + ".json"), 2 ** 21),
    keys.publisher,
  );
  check(
    target.digest === plan.target && plan.hosts[0].before === current(home),
  );
  routineTarget(installed(home, current(home)), target);
  const ticket = seal(
    plan,
    fs.readFileSync(localPath(home, "listener-operator.key")),
  );
  verifyTicket(ticket, keys);
  return ticket;
}

// Only the local coordinator CLI can approve a single reviewed plan.
// The signed message contains a domain tag and digest, never arbitrary data.
export async function confirmMeshOnly(
  home,
  operation,
  plan,
  confirm = promptOperator,
) {
  const gate = cleanGate(home);
  check(
    plan.operation === operation &&
      fs.existsSync(path.join(home, "registry.json")),
    "coordinator-required",
  );
  cleanPlan(plan, gate.clean, gate.publisher);
  const registry = jsonFile(home, "registry").agents;
  for (const [id, ip] of Object.entries(flight)) {
    const agent = registry[id];
    check(
      agent?.enabled && agent.ip === ip && agent.cert === plan.members[id],
      "member-changed",
    );
  }
  const reviewed = fingerprint(plan);
  const decision =
    typeof confirm === "function"
      ? await confirm({ operation, plan, digest: reviewed })
      : confirm;
  check(
    decision === reviewed && reviewed === fingerprint(plan),
    "confirmation-required",
  );
  if (operation === "mesh.prepare")
    check(Date.now() < plan.context.validUntil, "stale-inspection");
  const { signature } = seal(
    meshApproval(plan),
    fs.readFileSync(localPath(home, "listener-operator.key")),
  );
  authorize(plan, signature, () => cleanGate(home), Date.now());
  return { plan, signature };
}
// Collect two sequential live checks on demand. The journal independently
// validates both runs and their enrolled members on plan and submission.
export async function pairedMeshInspection(home, inspect) {
  const { catalog } = policy(home);
  const { clean } = cleanGate(home);
  const first = cleanReadiness(await inspect(), catalog, clean.tools);
  const second = cleanReadiness(
    await inspect(),
    catalog,
    cleanGate(home).clean.tools,
  );
  check(
    first.id !== second.id &&
      first.binding === second.binding &&
      Date.now() < first.expires,
    "repeat-paired-readiness",
  );
  return second.id;
}
// A scoped request must also pass signature, roster and stage validation in the journal.
export function checkScopedSubmission(plan) {
  check(
    plan?.operation === "mesh.report" ||
    ((managedMesh(plan?.operation) || cleanOperations.includes(plan?.operation)) &&
      plan?.context?.authority),
    "listener-only",
  );
}

export function automaticCeiling(flags) {
  if (!flags.length) return 34; // Full range supported by the current tile SDK.
  check(flags.length === 1 && /^(?:[4-9]|[12][0-9]|3[0-4])$/.test(flags[0]),
    "expected-optional-ceiling-4-to-34");
  return Number(flags[0]);
}

// Vite's manifest supplies the import graph. Hash the complete output, including
// worker chunks not listed by Vite. Stable public files must match the container.
export function packageUI(input) {
  const root = fs.realpathSync.native(input);
  const read = (file,limit) => {
    const f = localPath(root,...file.split("/"));
    const stat = fs.lstatSync(f);
    check(stat.isFile() && stat.size <= limit,"ui-invalid-asset");
    return fs.readFileSync(f);
  };
  const graph = JSON.parse(read(".vite/manifest.json",2**22));
  const index = read("index.html",2**20);
  const entry = graph["index.html"];
  check(entry?.isEntry && index.includes('"/'+entry.file+'"'),"ui-invalid-asset");
  const files = [];
  let size = 0;
  for (const name of fs.readdirSync(root,{recursive:true})) {
    const file = name.replaceAll("\\","/");
    const stat = fs.lstatSync(path.join(root,name));
    check(!stat.isSymbolicLink(),"ui-invalid-asset");
    if (stat.isDirectory() || file === ".vite/manifest.json") continue;
    const asset = file.startsWith("assets/") || file === "index.html";
    if (asset) size += stat.size;
    check(size <= 64*1024*1024 && files.length < 4096,"ui-invalid-asset");
    const bytes = read(file,64*1024*1024);
    files.push({file,sha:hash(bytes),data:asset ? bytes.toString("base64") : null});
  }
  const paths = new Set(files.map(f=>f.file));
  // Vite emits module workers outside the manifest's imports graph.
  for (const item of files) {
    if (!item.data || !item.file.endsWith(".js")) continue;
    for (const [,worker] of Buffer.from(item.data,"base64").toString().matchAll(/\/(assets\/[\w.-]+\.worker-[\w-]{8}\.js)\b/g))
      check(paths.has(worker),"ui-invalid-asset");
  }
  for (const item of Object.values(graph)) {
    for (const id of [...(item.imports||[]),...(item.dynamicImports||[])])
      check(Object.hasOwn(graph,id),"ui-invalid-asset");
    for (const f of [item.file,...(item.css||[]),...(item.assets||[])])
      check(paths.has(f),"ui-invalid-asset");
  }
  for (const [,f] of index.toString().matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g))
    check(paths.has(f),"ui-invalid-asset");
  const data = gzipSync(JSON.stringify({version:1,files}),{level:2});
  check(data.length <= bundleLimit,"ui-invalid-asset");
  return {target:hash(index),data};
}

export async function uiCommand(home, send, operation, host, flags) {
  const [file, expected = null, input] = flags;
  check(
    uiOperations.includes(operation) &&
      (operation === "ui.apply"
        ? flags.length === 3
        : operation === "ui.undo"
          ? flags.length === 2
          : [1, 2].includes(flags.length)),
    "expected-host-asset-hash-and-optional-file",
  );
  uiAsset(file);
  const { catalog } = policy(home);
  check(
    listenerOnly(home, catalog.release) &&
      !fs.existsSync(path.join(home, "LISTENER-HOLD")),
    "managed-listener-required",
  );
  const peer = (await send("hosts")).hosts.find((h) => h.id === host);
  check(peer?.online && !peer.busy && uuid(peer.session), "ui-unavailable");
  let bytes, bundle;
  if (input && file === "index.html") {
    bundle = packageUI(input);
  } else if (input) {
    check(
      path.extname(input) === path.extname(file) &&
        fs.lstatSync(input).isFile() &&
        fs.statSync(input).size <= uiLimit,
      "ui-invalid-asset",
    );
    bytes = fs.readFileSync(input);
    if (file.endsWith(".js")) {
      const syntax = spawnSync(process.execPath, ["--input-type=module", "--check"], {
        input: bytes,
        timeout: 5000,
        windowsHide: true,
      });
      check(syntax.status === 0, "ui-invalid-asset");
    }
  }
  const plan = {
    kind: "fracto.ui.v1",
    id: randomUUID(),
    operation,
    host,
    file,
    expected,
    ...(bundle ? {archive:hash(bundle.data),size:bundle.data.length} : {}),
    target: bundle ? bundle.target : bytes ? hash(bytes) : null,
    session: peer.session,
    release: catalog.release,
    issued: Date.now(),
  };
  const message = {
    ticket: seal(plan, fs.readFileSync(localPath(home, "listener-operator.key"))),
    content: bytes?.toString("base64") ?? null,
  };
  uiTicket(message, pinsAt(home).approver, catalog.release);
  const spool = path.join(home,"ui-"+plan.id+".gz");
  if (bundle) fs.writeFileSync(spool,bundle.data,{flag:"wx",mode:0o600});
  try {
    await send("uistart", message);
    for (;;) {
      const result = await send("uistatus", { id: plan.id });
      if (result.state !== "queued")
        return { ...result, ok: result.state === "succeeded" };
      await wait(1000);
    }
  } finally {if (bundle) fs.unlinkSync(spool)}
}
export async function cli(home, args) {
  const observer = args.includes("--observer");
  const [action, value, ...flags] = args.filter(
    (a) => !["--observer", "--json"].includes(a),
  );
  const send = client(home, observer ? "observer" : "operator");
  if (uiOperations.includes(action)) {
    check(!observer);
    return uiCommand(home, send, action, value, flags);
  }
  if (action === "v3") {
    check(!observer || value === "status");
    check(
      [
        "deploy",
        "check",
        "prepare",
        "activate",
        "rollback",
        "status",
        "pause",
        "resume",
        "stop-after-level",
      ].includes(value),
      "unknown-v3-action",
    );
    const operation = candidate;
    const status = () => send("workflow", { operation, control: "status" });
    const active = await status();
    if (value === "status") {
      check(!flags.length);
      return active;
    }
    if (["pause", "resume", "stop-after-level"].includes(value)) {
      check(flags.length === 1 && uuid(flags[0]), "expected-v3-run-id");
      return send("workflow", { operation, control: value, run: flags[0] });
    }
    const prior = active.context?.scope;
    if (["activate", "rollback"].includes(value))
      check(
        flags.length === 1 && uuid(flags[0]) && flags[0] === prior?.run,
        "expected-v3-run-id",
      );
    else check(!flags.length);
    if (active.state === "running" && value === prior?.action) return active;
    const target = value === "deploy" ? readApplication(home, pinsAt(home).publisher) : null;
    if (
      (["prepare", "activate", "rollback"].includes(value) ||
        (value === "deploy" &&
          prior?.application === target.application)) &&
      prior?.action === value &&
      active.ok
    )
      return active;
    if (value === "activate") {
      check(
        active.ok &&
          active.context.outcome === "paused-v3-siblings" &&
          prior.action === "prepare",
        "expected-confirmed-preparation",
      );
      const scope = { ...prior, action: value };
      const { plan } = await send("workflow", { operation, scope });
      check(
        same(plan.context.scope, scope) &&
          plan.context.prepared.plan === active.id &&
          same(
            plan.context.prepared.members,
            active.context.prepared.members,
          ) &&
          plan.context.prepared.namespace ===
            active.context.prepared.namespace &&
          plan.context.prepared.proof === active.context.baseline.proof &&
          plan.context.prepared.binding === active.context.baseline.binding,
        "unexpected-v3-activation",
      );
      return send(
        "submit",
        await confirmMeshOnly(home, operation, plan, fingerprint(plan)),
      );
    }
    const { hosts } = await send("hosts", {});
    const origin = "http://" + flight.lab98 + ":3000";
    const response = await fetch(origin + "/api/tiles/mesh-production", {
      headers: { Origin: origin },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    check(response.ok, "owner-unavailable");
    const baseline = await response.json(),
      gate = cleanGate(home);
    const currentApplication = hosts.find((h) => h.id === "lab98").meshTrust?.application;
    const populated = value === "deploy" && baseline.fresh?.schema === 3;
    check(
      (value === "deploy" || baseline.v3_preparation === 1) &&
        (populated ? baseline.fresh.last>=3 && baseline.fresh.last<=34 : baseline.fresh?.last===5),
      "deploy-compatible-v2-first",
    );
    const receiver = {};
    if (populated && baseline.v3_operator === true) {
      const replica = "http://" + flight.lab182 + ":3000";
      const response = await fetch(replica + "/api/tiles/mesh-production", {
        headers: { Origin: replica }, redirect: "error", signal: AbortSignal.timeout(10000),
      });
      check(response.ok, "replica-unavailable");
      const peer = await response.json();
      if (peer.v3_operator === true) {
        check(typeof peer.queue?.paused === "boolean", "unexpected-operator-mode");
        receiver.replicaPaused = peer.queue.paused;
        // Each outbox may deliver while the other host builds or restarts.
        receiver.readyFloor = {lab98: baseline.ready, lab182: peer.ready};
        receiver.indexes = {lab98: Object.keys(baseline.fresh.counts).map(Number),
          lab182: Object.keys(peer.fresh.counts).map(Number)};
        receiver.replicaFiles = await populatedFiles(flight.lab182, peer.fresh, fetch, true, peer,
          receiver.readyFloor.lab182, receiver.indexes);
      }
    }
    const scope = {
      action: value,
      run: populated ? baseline.fresh.run :
        value === "deploy" ? randomUUID() : (prior?.run ?? randomUUID()),
      ...(populated ? { populated: {
        replica: hosts.find(h => h.id === "lab182").meshTrust?.application,
        proof: baseline.fresh.proof,
        ...receiver,
        ...(baseline.v3_operator === true && {operatorPaused: baseline.queue.paused}),
        files: await populatedFiles(flight.lab98, baseline.fresh, fetch, baseline.v3_operator === true,
          receiver.replicaFiles ? baseline : undefined, receiver.readyFloor?.lab98, receiver.indexes),
      }} : {}),
      namespace: baseline.fresh.namespace,
      owner: "lab98",
      first: 3,
      ceiling: 5,
      ...(value === "deploy"
        ? {
            ...target, previous: currentApplication,
          }
        : currentApplication === gate.clean.tools.tools || currentApplication === preparedApplication
          ? { application: currentApplication }
          : gate.applicationRecord(currentApplication)),
      profile: gate.clean.policy.candidate.profile,
    };
    const { plan } = await send("workflow", { operation, scope });
    check(same(plan.context.scope, scope), "unexpected-v3-plan");
    return send(
      "submit",
      await confirmMeshOnly(home, operation, plan, fingerprint(plan)),
    );
  }
  if (action === "auto") {
    check(!observer || value === "status");
    const control = (control) =>
      send("workflow", { operation: automatic, control });
    if (value !== "start") {
      check(
        !flags.length &&
          ["status", "pause", "resume", "stop-after-level"].includes(value),
      );
      return control(value);
    }
    const ceiling = automaticCeiling(flags);
    const active = await control("status");
    if (active.state === "running") {
      check(active.level === ceiling, "different-ceiling-running");
      return active;
    }
    const { hosts } = await send("hosts", {});
    const origin = "http://" + flight.lab98 + ":3000";
    const res = await fetch(origin + "/api/tiles/mesh-production", {
      headers: { Origin: origin },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    check(res.ok, "owner-unavailable");
    const { fresh, v3_automatic } = await res.json();
    if (fresh.schema === 3) {
      const replica = "http://" + flight.lab182 + ":3000";
      const peer = await fetch(replica + "/api/tiles/mesh-production", {
        headers: { Origin: replica },
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      });
      check(peer.ok, "replica-unavailable");
      const other = await peer.json();
      check(
        v3_automatic >= ceiling && other.v3_automatic >= ceiling,
        "deploy-v3-automation-on-both-hosts",
      );
      check(
        ["schema", "run", "proof", "release", "namespace"].every(
          (key) => other.fresh?.[key] === fresh[key],
        ),
        "different-v3-stores",
      );
    }
    const scope = {
      namespace: fresh.namespace,
      ...(fresh.schema === 3 && {
        v3: { run: fresh.run, proof: fresh.proof, release: fresh.release },
      }),
      application: hosts.find((h) => h.id === "lab98").meshTrust?.application,
      owner: "lab98",
      ceiling,
    };
    const { plan } = await send("workflow", { operation: automatic, scope });
    check(
      same(plan.context.scope, scope) && plan.level === scope.ceiling,
      "unexpected-production-plan",
    );
    return send(
      "submit",
      await confirmMeshOnly(home, automatic, plan, fingerprint(plan)),
    );
  }
  if (action === "routine") {
    check(!observer && !flags.length);
    return routineDeployment(home, policy(home).catalog, value, send);
  }
  const operatorTicket = async () => {
    if (flags[2] === "--approval") return bounded(flags[3]);
    check(!observer && flags[2] === "--confirm" && path.isAbsolute(flags[3]));
    return confirmOperation(home, value, bounded(flags[3]), promptOperator);
  };
  if (action === "events") {
    check(
      uuid(value) &&
        (!flags.length ||
          (flags.length === 2 &&
            flags[0] === "--after" &&
            /^(0|[1-9]\d{0,15})$/.test(flags[1]))),
    );
    return send("events", { id: value, after: Number(flags[1] ?? 0) });
  }
  if (action === "hosts") {
    check(!value);
    return send("hosts");
  }
  if (action === "reconcile") {
    check(uuid(value) && flags.length === 0);
    return send("reconcile", { id: value });
  }
  if (["status", "results", "cancel"].includes(action)) {
    check(
      uuid(value) &&
        (!flags.length ||
          (action === "results" &&
            flags.length === 2 &&
            flags[0] === "--host")),
    );
    const result = await send(action, { id: value });
    if (flags.length) {
      if (result.steps) {
        result.steps = result.steps.flat().filter((s) => s.host === flags[1]);
        check(result.steps.length, "unknown-host");
        return result;
      }
      result.hosts = result.hosts.filter((h) => (h.id ?? h.host) === flags[1]);
      check(result.hosts.length === 1, "unknown-host");
    }
    return result;
  }
  check(["plan", "run"].includes(action) && flags[0] === "--group" && flags[1]);
  const spec = { operation: value, group: flags[1] };
  if (value === "host.reboot") {
    check(spec.group === "lab");
    if (action === "plan") {
      check(flags.length === 4 && flags[2] === "--out");
      const result = await send("rebootplan");
      fs.writeFileSync(flags[3], JSON.stringify(result.plan, null, 2), {
        flag: "wx",
        mode: 0o600,
      });
      return result;
    }
    check(
      ["--approval", "--confirm"].includes(flags[2]) &&
        (flags.length === 4 || (flags.length === 5 && flags[4] === "--wait")),
    );
    const ticket = await operatorTicket();
    const { operation, id, expires } = JSON.parse(
      Buffer.from(ticket.body, "base64"),
    );
    check(operation === value && uuid(id));
    console.error("Run ID " + id);
    let result = await send("rebootstart", { ticket });
    while (flags.includes("--wait") && !result.done) {
      await wait(3000);
      check(Date.now() < expires + 30000, "reboot-timeout");
      result = await send("status", { id });
    }
    return result;
  }
  if (["release.prepare", "release.update"].includes(value)) {
    check(spec.group === "lab");
    check(spec.group === "lab");
    if (action === "plan") {
      const prepare = value === "release.prepare";
      const scheduled = !prepare && flags.at(-1) === "--scheduled";
      if (scheduled) flags.pop();
      check(
        flags[2] === "--release" &&
          flags[4] === "--out" &&
          flags[5] &&
          (prepare
            ? flags.length === 6
            : flags[6] === "--prepared" &&
              uuid(flags[7]) &&
              (flags.length === 8 ||
                (flags.length === 9 && flags[8] === "--upgrade-node"))),
      );
      const result = await send("releaseplan", {
        release: flags[3],
        preparation: prepare ? null : flags[7],
        upgradeNode: flags[8] === "--upgrade-node",
        scheduled,
      });
      fs.writeFileSync(
        flags[5],
        JSON.stringify({ plan: result.plan, event: result.event }, null, 2),
        { flag: "wx", mode: 0o600 },
      );
      return result;
    }
    check(
      flags[2] === "--approval" &&
        (flags.length === 4 || (flags.length === 5 && flags[4] === "--wait")),
    );
    const ticket = bounded(flags[3]);
    const { id, operation, expires } = JSON.parse(
      Buffer.from(ticket.approval.body, "base64"),
    );
    check(uuid(id) && value === operation);
    console.error("Run ID " + id);
    let result = await send("releasestart", { ticket });
    while (flags.includes("--wait") && !result.done) {
      await wait(3000);
      check(Date.now() < expires + 30000, "deployment-timeout");
      result = await send("status", { id });
    }
    return result;
  }
  if (value === "listener.update") {
    check(spec.group === "lab");
    if (action === "plan") {
      check(
        flags[2] === "--bundle" &&
          (flags.length === 4 || (flags.length === 6 && flags[4] === "--out")),
      );
      const result = await send("listenerplan", { digest: flags[3] });
      if (flags.length === 6)
        fs.writeFileSync(flags[5], JSON.stringify(result.plan, null, 2), {
          flag: "wx",
          mode: 0o600,
        });
      return result;
    }
    const central = flags[2] === "--confirm";
    const count = central ? 6 : 4;
    check(
      !observer &&
        (central
          ? flags[4] === "--digest" && path.isAbsolute(flags[3])
          : flags[2] === "--approval") &&
        (flags.length === count ||
          (flags.length === count + 1 && flags[count] === "--wait")),
    );
    const ticket = central
      ? authorizeListener(home, bounded(flags[3]), flags[5])
      : bounded(flags[3]);
    const { id, expires } = JSON.parse(Buffer.from(ticket.body, "base64"));
    check(uuid(id));
    console.error("Run ID " + id);
    let result = await send("listenerstart", { ticket });
    while (flags.includes("--wait") && !result.done) {
      await wait(3000);
      try {
        result = await send("status", { id });
      } catch (e) {
        if (
          Date.now() > expires ||
          !["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ABORT_ERR"].includes(
            e.code,
          )
        )
          throw e;
      }
    }
    return result;
  }
  if (value === "runtime.update") {
    check(spec.group === "lab");
    if (action === "plan") {
      check(
        flags.length === 8 &&
          flags[2] === "--inspection" &&
          uuid(flags[3]) &&
          flags[4] === "--event" &&
          flags[6] === "--out",
      );
      const event = bounded(flags[5]);
      const r = await send("runtimeplan", { inspection: flags[3], event });
      if (r.ok)
        fs.writeFileSync(
          flags[7],
          JSON.stringify({ event, plan: r.plan }, null, 2),
          { flag: "wx", mode: 0o600 },
        );
      return r;
    }
    check(
      ["--approval", "--confirm"].includes(flags[2]) &&
        (flags.length === 4 || (flags.length === 5 && flags[4] === "--wait")),
    );
    const ticket = await operatorTicket();
    const { id, inspection } = JSON.parse(
      Buffer.from(ticket.approval.body, "base64"),
    );
    check(uuid(id) && uuid(inspection));
    console.error("Run ID " + id);
    let r = await send("runtimestart", { ticket, inspection });
    while (flags.includes("--wait") && !r.done) {
      await wait(3000);
      r = await send("status", { id });
    }
    return r;
  }
  if (Object.hasOwn(stages, value)) {
    check(spec.group === "flight");
    const extra = flags.slice(2).filter((f) => f !== "--wait");
    if (action === "plan") {
      const input = {};
      if (value === "mesh.activate" && extra[0] === "--reverify") {
        check(!observer && uuid(extra[1]));
        input.reverify = extra[1];
        extra.splice(0, 2);
      }
      if (value === "mesh.prepare") {
        if (extra[0] === "--inspect") {
          check(
            !observer &&
              (extra.length === 1 ||
                (extra.length === 3 && extra[1] === "--out")),
          );
          const { meshAuthority } = await send("hosts", {});
          check(
            meshAuthority?.state === "approval-required",
            "mesh-authority-unavailable",
          );
          input.inspection = await pairedMeshInspection(home, () =>
            cli(home, ["run", "mesh.check", "--group", "flight", "--wait"]),
          );
          extra.shift();
        } else {
          check(
            extra[0] === "--inspection" && uuid(extra[1]),
            "inspection-required",
          );
          input.inspection = extra[1];
          extra.splice(0, 2);
        }
      }
      check(!extra.length || (extra.length === 2 && extra[0] === "--out"));
      const result = await send("workflow", { operation: value, ...input });
      if (extra.length)
        fs.writeFileSync(extra[1], JSON.stringify(result.plan, null, 2), {
          flag: "wx",
          mode: 0o600,
        });
      return result;
    }
    let ticket;
    if (value === "mesh.report") {
      check(!extra.length);
      ticket = {
        plan: (await send("workflow", { operation: value })).plan,
        signature: null,
      };
    } else {
      check(!observer);
      if (extra[0] === "--confirm") {
        check(
          path.isAbsolute(extra[1]) &&
            (extra.length === 2 ||
              (extra.length === 4 &&
                extra[2] === "--digest" &&
                digest(extra[3]))),
        );
        ticket = await confirmMeshOnly(
          home,
          value,
          bounded(extra[1]),
          extra[3],
        );
      } else {
        check(extra.length === 2 && extra[0] === "--approval");
        ticket = bounded(extra[1]);
        check(!ticket.plan.context?.authority, "confirmation-required");
      }
      check(ticket.plan.operation === value);
    }
    console.error("Run ID " + ticket.plan.id);
    let result = await send("submit", ticket);
    while (flags.includes("--wait") && !result.done) {
      await wait(2000);
      result = await send("status", { id: ticket.plan.id });
    }
    return result;
  }
  const plan = await send("plan", spec);
  if (action === "plan") {
    check(flags.length === 2);
    return plan;
  }
  const rest = flags.slice(2).filter((x) => x !== "--wait");
  check(
    !rest.length || (rest.length === 2 && rest[0] === "--id" && uuid(rest[1])),
  );
  const id = rest[1] ?? randomUUID();
  console.error("Run ID " + id);
  let result = await send("run", { ...spec, id, release: plan.release });
  while (flags.includes("--wait") && !result.done) {
    await wait(2000);
    result = await send("status", { id });
  }
  return result;
}
