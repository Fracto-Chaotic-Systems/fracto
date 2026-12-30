import fs from "node:fs";
import path from "node:path";
import { randomUUID, verify, createPublicKey } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import {
  flight,
  jsonFile,
  marker,
  pin,
  policy,
  localPath,
  persistRun,
  check,
  exact,
  digest,
  uuid,
  hash,
  bounded,
  version,
  workflows,
} from "./common.mjs";

import {
  meshAuthority,
  installed,
  current,
  bundleVersion,
  pinsAt,
  readApplication,
  verifyApplication,
} from "./listener.mjs";
const both = Object.keys(flight),
  [owner, witness] = both;
const roots = Array.from({ length: 32 }, (_, i) =>
  i.toString(4).padStart(3, "0"),
);
const count = (n) => Number.isSafeInteger(n) && n >= 0;
export const fingerprint = (x) => hash(JSON.stringify(x));
const paired = (name) => both.map((host) => ({ host, name }));
const one = (name, host = owner) => [{ host, name }];
// Each inner array is a barrier. A failure prevents all later stages.
export const stages = {
  "mesh.report": [paired("report")],
  "mesh.freeze": [paired("ready"), paired("freeze")],
  "mesh.rehearse": [paired("confirm"), paired("stop"), paired("rehearse")],
  "mesh.initialize": [paired("restored"), paired("initialize")],
  "mesh.arm": [paired("receipts"), paired("arm")],
  "mesh.start": [paired("armed"), paired("start"), paired("verify")],
  "mesh.assign": [paired("verify"), one("assign"), paired("assigned")],
  "mesh.begin": [
    paired("assigned"),
    one("begin"),
    one("track"),
    paired("assigned"),
  ],
  "mesh.audit": [paired("assigned"), one("audit")],
  "mesh.probe": [paired("assigned"), one("probe"), one("probe", witness)],
  "mesh.admit": [
    paired("preview"),
    one("admit", witness),
    one("admit"),
    paired("verify"),
  ],
  "mesh.resume": [paired("position"), one("resume"), paired("verify")],
  "mesh.prepare": [
    paired("recheck"),
    paired("stop"),
    paired("vacant"),
    paired("initialize"),
  ],
  "mesh.activate": [
    paired("receipts"),
    paired("arm"),
    paired("armed"),
    paired("start"),
    paired("verify"),
  ],
};
check(same(Object.keys(stages), workflows));
// The same enrolled operator may verify an interrupted activation. Preserve
// the original signed plan and journal, and never replay the startup stages.
export function planSteps(plan) {
  if (plan.operation === candidate)
    return candidateSteps(plan.context.scope.action);
  if (plan.operation === "mesh.auto") return automaticSteps(plan.level);
  if (plan.operation === "mesh.activate" && plan.context.reverify) {
    check(plan.context.authority && uuid(plan.context.reverify));
    return [paired("verify")];
  }
  return stages[plan.operation];
}

// Only the audited 1.10.0 release may hand off across a change of bundle.
// Reconstruct its authority with today's enrollment, CA and publisher pins.
export function activationOrigin(clean) {
  return {
    tools: {
      ...clean.tools,
      bundle:
        "b23a82f3b5105427d78339ffe9a46343d7285b61576e433c16054d706ee90fdd",
      tools: "0a1825becc03233fe4f60e0462b4b998a0e1162a58c027b61d88a859c3b8960b",
      source: "6e2848fa67d9be9e1dd340ef39d51c692e156e14",
    },
    policy: clean.policy,
  };
}
// This release changes the listener only. Recompute the previous fingerprint
// with the current enrollment, trust pins and unchanged mesh policy.
export function preparationOrigin(clean) {
  return {
    tools: {
      ...clean.tools,
      bundle: "eb1ad596cc66b8d88d39139541a1fa0dbaf0f4eb0ccba7571b4a044d15a14722",
      tools: "63e78dcbe76c21cd38bbba7d5fe710e962d3f10b3851c932af3bb0939ad6668f",
      source: "9b303aae333ccef38f1a3b7f5f7c7826bfb580b1",
    },
    policy: clean.policy,
  };
}
function preparationRecovery(p, clean) {
  return bundleVersion === "1.19.3" && p.operation === candidate &&
    p.context.scope.action === "prepare" &&
    p.release === preparedApplication &&
    p.context.authority === fingerprint(preparationOrigin(clean));
}
// Exact application that produced the sibling manifests. No redeployment.
export const preparedApplication = "2d65b997e5ec3b32ddba01821e45f4eee051512ff23689091ce4a8131edb9236";
function candidateApplication(scope, clean, publisher) {
  if (scope.action === "deploy" || Object.hasOwn(scope, "applicationProof")) {
    verifyApplication(scope.applicationProof, publisher, scope.application);
    return true;
  }
  return scope.application === clean.tools.tools ||
    (bundleVersion === "1.19.3" &&
      scope.application === preparedApplication);
}
function recoverActivation(prev, id, registryMembers, clean, key) {
  const p = prev?.plan;
  check(
    clean &&
      uuid(id) &&
      p?.id === id &&
      p.operation === "mesh.activate" &&
      !p.context.reverify &&
      same(p.members, registryMembers) &&
      same(prev.context, p.context) &&
      prev.state === "uncertain" &&
      prev.issue === "inspect-before-retry" &&
      prev.stage === 4 &&
      prev.steps.length === 5,
    "activation-not-recoverable",
  );
  const origin =
    p.context.authority === fingerprint(clean)
      ? clean
      : activationOrigin(clean);
  // Validate the historical signature at its recorded submission time.
  // Only the newly signed verification plan will ever be dispatched.
  authorize(p, prev.signature, () => ({ clean: origin, key }), prev.created);
  for (const [i, group] of stages["mesh.activate"].entries()) {
    check(prev.steps[i].length === group.length);
    for (const [j, step] of group.entries()) {
      const s = prev.steps[i][j];
      check(s.name === step.name && s.host === step.host && count(s.finished));
      if (s.state === "succeeded") validateStep(p, step, s.result);
      else check(i === 4 && s.state === "uncertain" && s.result === null);
    }
  }
  check(prev.steps[4].some((s) => s.state === "uncertain"));
}
// This is extra read-only evidence, never a replacement for enrolled agent
// identities or the signed activation. Only contact the fixed flight pair.
export async function pausedStartup(head, request = fetch) {
  check(head.plan.operation === "mesh.activate" && head.state === "uncertain");
  await Promise.all(
    both.map(async (id) => {
      const base = "http://" + flight[id] + ":3000/api/tiles/";
      const read = async (route) => {
        const response = await request(base + route, {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          cache: "no-store",
        });
        check(response.ok);
        return response.json();
      };
      const [p, i] = await Promise.all([
        read("mesh-production"),
        read("mesh_inventory"),
      ]);
      const { server, paused, ...stamp } =
        head.plan.context.receipts[id].receipt;
      check(
        uuid(server) &&
          paused === true &&
          stamp.release === cleanRelease &&
          same(p.fresh, stamp) &&
          i.namespace === stamp.namespace &&
          uuid(i.inventory_epoch) &&
          i.total === 0 &&
          i.ready === 0 &&
          i.stale === 0 &&
          i.invalid === 0 &&
          same(i.levels, []) &&
          p.enabled === true &&
          p.job === null &&
          p.assignment_pending === false &&
          same(p.assigned_levels, []) &&
          p.workers.active === 0 &&
          p.workers.waiting === 0 &&
          p.queue.paused === true &&
          p.queue.run === null &&
          p.queue.scanning === null &&
          p.queue.counting === false &&
          same(p.queue.targets, [
            { id: "flight", first: 3, last: 3, region: null },
          ]),
        "startup-not-paused",
      );
    }),
  );
  return head.plan.id;
}
const after = {
  "mesh.rehearse": ["mesh.report", "mesh.freeze"],
  "mesh.initialize": ["mesh.rehearse"],
  "mesh.arm": ["mesh.initialize"],
  "mesh.start": ["mesh.arm"],
  "mesh.activate": ["mesh.prepare"],
  "mesh.assign": ["mesh.activate", "mesh.start", "mesh.admit", "mesh.resume"],
  "mesh.begin": ["mesh.assign", "mesh.begin"],
  "mesh.audit": ["mesh.assign", "mesh.begin"],
  "mesh.probe": ["mesh.audit"],
  "mesh.admit": ["mesh.probe"],
  "mesh.resume": ["mesh.admit", "mesh.resume"],
};

export const cleanRelease = meshAuthority.release;
export const cleanOperations = meshAuthority.operations;
export function cleanTools(home) {
  const { catalog, ca, endpoint } = policy(home),
    pins = pinsAt(home);
  // A workflow worker has an in-flight outbox. All other H1 restrictions
  // remain in force, including the independent listener emergency stop.
  exact(pins, ["scope", "release", "publisher", "approver"]);
  check(
    pins.publisher.n !== pins.approver.n &&
      pins.scope === "listener-only" &&
      pins.release === catalog.release &&
      fs.lstatSync(localPath(home, "HOLD")).isFile() &&
      ![
        "LISTENER-HOLD",
        "FREEZE-STOP",
        "CLEAN-STOP",
        "mesh-only.json",
        "mesh-only.key",
        "maintenance.json",
        "listener-window.json",
        "deployment.json",
        "runtime-trust.json",
        "applied-release.json",
        "freeze-deployment.json",
        "frozen-application.json",
      ].some((f) => fs.existsSync(path.join(home, f))),
    "mesh-only-held",
  );
  const watch = bounded(localPath(home, "watchdog.json")).at;
  check(
    Number.isSafeInteger(watch) &&
      watch <= Date.now() &&
      Date.now() - watch < 150000,
    "watchdog-offline",
  );
  const meta = installed(home, current(home));
  check(
    meta.meshAuthority &&
      same(meta.meshAuthority, meshAuthority) &&
      meta.version === bundleVersion &&
      meta.digest === path.basename(import.meta.dirname),
    "wrong-mesh-tools",
  );
  return {
    bundle: meta.digest,
    tools: meta.release,
    source: meta.source,
    enrollment: catalog.release,
    trust: fingerprint([
      pin(ca),
      endpoint,
      catalog,
      pins.publisher.n,
      pins.approver.n,
    ]),
  };
}
// The first approved plan pins stable inputs. Each operation independently checks the live
// sessions and each preparation requires two new, matching P1 snapshots.
export function cleanInputs(byHost) {
  return fingerprint(
    both.map((id) => {
      const { codes, source, windows, generator, required } = byHost[id];
      return [id, codes, source, windows, generator, required];
    }),
  );
}
// Both sides derive this identity from the verified installation. An RPC
// cannot select an approval key, application, signing policy or trust root.
export function cleanGate(home) {
  const tools = cleanTools(home);
  const { approver, publisher } = pinsAt(home);
  const key = createPublicKey({ key: approver, format: "jwk" });
  check(
    key.asymmetricKeyType === "rsa" &&
      key.asymmetricKeyDetails.modulusLength === 3072,
    "wrong-mesh-authority",
  );
  if (fs.existsSync(path.join(home, "registry.json"))) {
    const operator = createPublicKey(
      fs.readFileSync(localPath(home, "listener-operator.key")),
    );
    check(operator.equals(key), "wrong-mesh-authority");
  }
  return { key, publisher, clean: { tools, policy: meshAuthority },
    applicationRecord: (release) => readApplication(home, publisher, release) };
}

// Advertise only the verified authority and image, never a credential.
// This is advisory. Each agent verifies them again when claiming a ticket.
function applicationImage(home, automaticScope) {
  const root = jsonFile(home, "machine").root;
  const record = bounded(localPath(root, ".git", "fracto-build.json"));
  check(
    marker(record.commits) === (automaticScope?.application ?? cleanRelease) &&
      /^sha256:[a-f0-9]{64}$/.test(record.image),
    "application-changed",
  );
  return record.image;
}
export function meshHeartbeat(home) {
  try {
    const { clean } = cleanGate(home);
    const root = jsonFile(home, "machine").root;
    const application = marker(
      bounded(localPath(root, ".git", "fracto-build.json")).commits,
    );
    if (application === cleanRelease)
      return { authority: fingerprint(clean), image: applicationImage(home) };
    return {
      authority: fingerprint(clean),
      image: applicationImage(home, { application }),
      application,
    };
  } catch {
    return null;
  }
}
export function checkCleanApplication(home, id, plan) {
  if (plan.operation === candidate && plan.context.scope.action === "deploy") {
    const live = meshHeartbeat(home);
    check(
      live &&
        (live.application === plan.release ||
          (live.application === priorRelease(plan.context.scope, id) &&
            live.image === plan.context.images[id])),
      "application-changed",
    );
    return;
  }
  check(
    managedMesh(plan.operation)
      ? applicationImage(home, plan.context.scope) === plan.context.images[id]
      : applicationImage(home) === plan.context.frozen[id].image,
    "application-changed",
  );
}
function meshPeer(current, clean, frozen) {
  check(current.online, "agent-offline");
  check(
    current.listener?.info?.digest === clean.tools.bundle &&
      current.listener.info.version === bundleVersion,
    "listener-changed",
  );
  check(
    current.meshTrust?.authority === fingerprint(clean),
    "mesh-authority-unavailable",
  );
  if (frozen)
    check(current.meshTrust.image === frozen.image, "application-changed");
  check(current.listener.readiness === "approval-required", "listener-held");
}
// Domain separation prevents a listener update, enrollment or application
// ticket signed by the same operator from being replayed as a mesh command.
export function meshApproval(plan) {
  return { kind: meshAuthority.kind, digest: fingerprint(plan) };
}
export function cleanPlan(plan, g, publisher) {
  if (plan.operation === candidate) return candidatePlan(plan, g, publisher);
  if (plan.operation === automatic) return autoPlan(plan, g);
  const c = plan.context;
  check(
    cleanOperations.includes(plan.operation) &&
      plan.release === cleanRelease &&
      plan.level === 3 &&
      same(g.policy, meshAuthority) &&
      c.authority === fingerprint(g) &&
      !Object.hasOwn(c, "consent") &&
      digest(c.binding) &&
      cleanInputs(c.frozen) === c.inputs &&
      plan.members[owner] !== plan.members[witness] &&
      both.every(
        (id) =>
          /^sha256:[a-f0-9]{64}$/.test(c.frozen[id].image) &&
          c.frozen[id].audit === c.binding &&
          uuid(c.frozen[id].session),
      ) &&
      (plan.operation === "mesh.prepare"
        ? !c.receipts && uuid(c.inspection) && count(c.validUntil)
        : uuid(c.preparation) &&
          digest(plan.previous) &&
          both.every(
            (id) =>
              c.receipts[id].image === c.frozen[id].image &&
              c.receipts[id].receipt.release === cleanRelease,
          )),
    "outside-mesh-authority",
  );
}
export function maintenance(home, release, now) {
  const gate = bounded(path.join(home, "maintenance.json"), 4096);
  exact(gate, ["release", "until", "publicKey"]);
  check(
    gate.release === release &&
      count(gate.until) &&
      gate.until > now &&
      !fs.existsSync(path.join(home, "HOLD")),
    "maintenance-held",
  );
  const key = createPublicKey(gate.publicKey);
  check(key.asymmetricKeyType === "ed25519");
  return { key, until: gate.until };
}
// Only an enrolled, signed v3 production run can be open-ended. The
// ordinary scope, application, image and membership checks still apply.
export function persistentProduction(plan) {
  return plan.operation === automatic && !!plan.context?.scope?.v3 &&
    plan.expires === null;
}

export function authorize(plan, signature, gate, now) {
  exact(plan, [
    "id",
    "operation",
    "release",
    "version",
    "members",
    "previous",
    "context",
    "level",
    "expires",
  ]);
  check(
    (workflows.includes(plan.operation) || managedMesh(plan.operation)) &&
      uuid(plan.id) &&
      digest(plan.release) &&
      plan.version === version &&
      count(plan.level) &&
      plan.level >= 3 &&
      plan.level <= 34 &&
      (persistentProduction(plan) ||
        (count(plan.expires) && plan.expires > now && plan.expires <= now + 86400000)),
  );
  exact(plan.members, both);
  check(Object.values(plan.members).every(digest));
  if (plan.operation === "mesh.report") {
    check(
      signature === null &&
        plan.previous === null &&
        same(plan.context, {}) &&
        plan.level === 3,
    );
    return;
  }
  if (["mesh.prepare", "mesh.activate"].includes(plan.operation)) {
    check(
      plan.level === 3 &&
        uuid(plan.context.inspection) &&
        digest(plan.context.binding),
    );
    if (plan.operation === "mesh.activate")
      check(digest(plan.previous) && plan.context.receipts);
  }
  const { key, until, clean, publisher } = gate();
  if (Object.hasOwn(plan.context, "reverify"))
    check(
      clean &&
        plan.operation === "mesh.activate" &&
        uuid(plan.context.reverify),
    );
  if (managedMesh(plan.operation)) check(clean, "automatic-authority-required");
  if (clean) cleanPlan(plan, clean, publisher);
  else
    check(
      !Object.hasOwn(plan.context, "authority") &&
        !Object.hasOwn(plan.context, "consent"),
      "wrong-mesh-authority",
    );
  check(
    (clean
      ? managedMesh(plan.operation) || plan.expires <= now + 3600000
      : plan.expires <= until) &&
      typeof signature === "string" &&
      (clean ? /^[A-Za-z0-9+/]{512}$/ : /^[A-Za-z0-9+/]{86}==$/).test(
        signature,
      ) &&
      verify(
        clean ? "sha256" : null,
        Buffer.from(JSON.stringify(clean ? meshApproval(plan) : plan)),
        key,
        Buffer.from(signature, "base64"),
      ),
    "approval-required",
  );
  return clean;
}
function receipt(x, host, plan) {
  exact(x, ["host", "image", "windows", "audit", "roots", "receipt"]);
  const f = plan.context.frozen[host],
    r = x.receipt;
  check(
    x.host === flight[host] &&
      x.image === f.image &&
      x.audit === f.audit &&
      x.windows === f.windows &&
      same(x.roots, f.codes),
  );
  exact(r, [
    "first",
    "last",
    "server",
    "paused",
    "layout",
    "release",
    "source",
    "coverage",
    "namespace",
    "counts",
    "missing_roots",
  ]);
  check(
    uuid(r.server) &&
      r.paused === true &&
      r.release === plan.release &&
      r.first === 3 &&
      r.last === 3 &&
      r.layout === "shortcode" &&
      r.source === "remote-default" &&
      r.coverage === hash(f.codes.map((code) => code + "\n").join("")) &&
      // Pinned to the SDK v2 remote-default namespace for this catalog.
      r.namespace === "a8645ea48db7bb52ba247545a98d2c35" &&
      same(r.counts, { 3: f.codes.length }) &&
      same(
        r.missing_roots,
        roots.filter((c) => !f.codes.includes(c)),
      ),
  );
}
export const handoffStages = ["reuse","inspect","save","run","start","stop","tag","create","rename","logs","exec","wait","rm","volume","compose","docker","node","other"];
const deploymentStages = new Set([
  "local-readiness","peer-readiness","source-check",
  ...handoffStages.map(name=>"child-"+name), "engine","git-fetch","git-merge-base","git-merge",
  "configuration-preflight","application-build","wrong-image-tag","managed-stop","port-startup",
  "managed-upgrade","relay-check","application-not-ready",
]);
export function validateStep(plan, { host, name, level: stepLevel }, x) {
  if (plan.operation === candidate && plan.context.scope.action === "deploy" && x?.timings) {
    const {timings,...base} = x;
    check(typeof timings === "object" && !Array.isArray(timings) &&
      Object.entries(timings).every(([key,ms])=>deploymentStages.has(key) &&
        Number.isSafeInteger(ms) && ms >= 0 && ms <= 86400000), "invalid-deployment-timing");
    validateStep(plan,{host,name,level:stepLevel},base);
    return x;
  }
  if (
    plan.operation === candidate &&
    plan.context.scope.action === "deploy" &&
    !x?.issue
  ) {
    exact(x, ["application", "image", "namespace", "paused"]);
    check(
      x.paused === deploymentPaused(plan.context.scope, host) &&
        x.namespace === plan.context.scope.namespace &&
        /^sha256:[a-f0-9]{64}$/.test(x.image) &&
        (name === "v3-preflight"
          ? x.application === priorRelease(plan.context.scope, host) &&
            x.image === plan.context.images[host]
          : ["v3-build", "v3-deploy"].includes(name) && x.application === plan.release),
      "invalid-deployment-receipt",
    );
    return x;
  }
  if (plan.operation === candidate && plan.context.scope.action === "activate" && !x?.issue) {
    const target = plan.context.prepared;
    exact(x, ["server", "namespace", "proof", "stage", "paused", "empty"]);
    check(x.server === target.members[both.indexOf(host)] && x.namespace === target.namespace &&
      x.proof === target.proof && x.stage === name && x.paused === true && x.empty === true,
      "wrong-activation-receipt");
    return x;
  }
  if (plan.operation === candidate) return candidateResult(name, x);
  if (plan.operation === automatic) return autoResult({ level: stepLevel }, x);
  const { level, context: c } = plan;
  if (name === "recheck") {
    exact(x, ["installation", "member"]);
    check(digest(x.installation) && uuid(x.member));
  } else if (["report", "freeze", "confirm"].includes(name)) {
    exact(x, [
      "installation",
      "image",
      "member",
      "audit",
      "survey",
      "sources",
      "windows",
      "codes",
      "inventory",
      "missingSources",
      "outbox",
      "qualified",
      "paused",
      "holds",
    ]);
    check(
      [x.installation, x.member, x.audit, x.survey, x.sources, x.windows].every(
        digest,
      ) &&
        typeof x.image === "string" &&
        /^sha256:[a-f0-9]{64}$/.test(x.image) &&
        x.qualified === true &&
        x.paused === true &&
        x.holds === 0 &&
        [x.inventory, x.missingSources, x.outbox].every(count) &&
        Array.isArray(x.codes) &&
        x.codes.length &&
        same(
          x.codes,
          roots.filter((k) => x.codes.includes(k)),
        ),
    );
    if (name === "confirm") check(same(x, c.frozen[host]));
  } else if (["initialize", "receipts"].includes(name)) {
    receipt(x, host, plan);
    if (c.binding)
      check(
        !both.some((id) => c.frozen[id].member === x.receipt.server),
        "legacy-identity",
      );
    if (name === "receipts") check(same(x, c.receipts[host]));
  } else if (["rehearse", "restored", "arm", "armed", "audit"].includes(name)) {
    exact(x, ["sha256"]);
    check(digest(x.sha256));
    if (name === "restored") check(x.sha256 === c.backups[host]);
    if (["arm", "armed"].includes(name))
      check(x.sha256 === fingerprint(both.map((h) => c.receipts[h].receipt)));
  } else if (["probe", "preview", "admit", "resume"].includes(name)) {
    exact(x, [
      "level",
      "count",
      "coverage",
      "windows",
      "previous",
      "namespace",
      "release",
    ]);
    check(
      x.level === level &&
        count(x.count) &&
        x.count > 0 &&
        [x.coverage, x.previous, x.windows].every(digest) &&
        x.previous === c.coverage &&
        x.namespace === c.receipts[owner].receipt.namespace &&
        x.release === plan.release,
    );
    if (name !== "probe") check(same(x, c.proof));
  } else if (["assigned", "verify", "position"].includes(name)) {
    exact(x, ["level", "ready", "total", "assigned", "coverage"]);
    if (plan.operation === "mesh.activate") check(x.ready === 0);
    const prior =
      plan.operation === "mesh.probe" ||
      (name === "position" && x.level === level - 1);
    check(
      x.level === (prior ? level - 1 : level) &&
        x.assigned ===
          (name === "assigned" || (name === "position" && prior)) &&
        count(x.ready) &&
        count(x.total) &&
        x.total > 0 &&
        x.ready <= x.total &&
        (!x.ready || host === owner || x.assigned) &&
        x.coverage ===
          (prior ? c.coverage : (c.proof?.coverage ?? c.coverage)) &&
        x.total === (prior ? c.total : (c.proof?.count ?? c.total)),
    );
    if (host === owner && ["mesh.audit", "mesh.probe"].includes(plan.operation))
      check(x.ready === x.total);
  } else if (name === "begin" || name === "track") {
    exact(x, ["job"]);
    check(uuid(x.job));
  } else {
    check(["ready", "start", "stop", "assign", "vacant"].includes(name));
    exact(x, ["ok"]);
    check(x.ok === true);
  }
  return x;
}
function advance(r) {
  const { plan: p, steps } = r,
    c = r.context;
  const stage = steps[r.stage],
    [a, b] = stage.map((s) => s.result);
  const byHost = () => Object.fromEntries(stage.map((s) => [s.host, s.result]));
  if (p.operation === candidate) return advanceCandidate(r, stage, a, b);
  if (p.operation === automatic) return advanceAuto(r, stage, a, b);
  switch (stage[0].name) {
    case "recheck":
      c.preparation = p.id;
      check(a.member !== b.member);
      for (const s of stage) Object.assign(c.frozen[s.host], s.result);
      break;
    case "report":
    case "freeze":
      check(
        same(a.codes, b.codes) &&
          a.windows === b.windows &&
          a.member !== b.member,
        "frozen-evidence-mismatch",
      );
      c.frozen = byHost();
      c.surveyId = p.operation === "mesh.freeze" ? p.id : null;
      c.missing = roots.filter((k) => !a.codes.includes(k));
      break;
    case "rehearse":
      c.backups = Object.fromEntries(
        stage.map((s) => [s.host, s.result.sha256]),
      );
      c.backupId = p.id;
      break;
    case "initialize": {
      const { server: left, ...x } = a.receipt,
        { server: right, ...y } = b.receipt;
      check(left !== right && same(x, y), "receipt-mismatch");
      if (c.binding)
        check(
          both.every((id) => ![left, right].includes(c.frozen[id].member)),
          "receipt-mismatch",
        );
      c.receipts = byHost();
      c.coverage = x.coverage;
      c.total = x.counts[3];
      break;
    }
    case "probe":
      if (stage[0].host === owner) c.proof = a;
      else check(same(c.proof, a), "probe-mismatch");
      break;
    case "position":
      check(b.level === p.level, "witness-not-admitted");
      break;
    case "verify":
      if (c.proof) {
        c.coverage = c.proof.coverage;
        c.total = c.proof.count;
        delete c.proof;
      }
      break;
    case "assigned":
      check(b.ready <= a.ready, "replica-ahead-of-owner");
      if (p.operation === "mesh.begin") {
        if (r.stage === 0)
          check(
            a.ready < a.total && a.ready === c.ready,
            "level-progress-changed",
          );
        else
          check(
            a.ready === Math.min(c.ready + 4096, a.total),
            "unexpected-batch-size",
          );
      }
      c.ready = a.ready;
      break;
    case "begin":
      c.job = a.job;
      break;
    case "track":
      check(a.job === c.job);
      break;
  }
  r.stage++;
  if (r.stage === steps.length) r.state = "succeeded";
}
export function view(r) {
  const failed = r.state !== "running" && r.state !== "succeeded";
  const recovery = failed
    ? ({
        "mesh.prepare": "inspect-both-hosts-keep-stopped-never-reinitialize",
        "mesh.activate":
          !r.plan.context.reverify && r.stage < 3
            ? "keep-both-stopped-inspect-arming"
            : "inspect-partial-start-no-grants",
        "mesh.arm": "keep-both-stopped-review-disarm",
        "mesh.begin": "confirm-discovery-paused-inspect-existing-job",
        "mesh.admit": "inspect-admission-before-resume",
        "mesh.resume": "inspect-admission-before-resume",
        "mesh.initialize": "keep-both-stopped-inspect-stores",
        "mesh.freeze": "keep-v1-paused-review-surveys",
      }[r.plan.operation] ?? "inspect-before-retry")
    : undefined;
  return {
    id: r.plan.id,
    operation: r.plan.operation,
    release: r.plan.release,
    level: r.plan.level,
    state: r.state,
    issue: r.issue,
    recovery,
    done: r.state !== "running",
    ok: r.state === "succeeded",
    created: r.created,
    expires: r.plan.expires,
    stage: r.stage,
    context: r.context,
    steps: r.steps.map((stage) => stage.map(({ lease, ...s }) => s)),
  };
}
export class Workflows {
  constructor(db, catalog, gate, clock, readiness) {
    Object.assign(this, { db, catalog, gate, clock, readiness });
    db.exec(
      "CREATE TABLE IF NOT EXISTS workflows(id TEXT PRIMARY KEY, body TEXT);CREATE TABLE IF NOT EXISTS workflow_head(slot INTEGER PRIMARY KEY, id TEXT)",
    );
  }
  get(id) {
    const row = this.db
      .prepare("SELECT body FROM workflows WHERE id=?")
      .get(id);
    if (!row) return;
    const r = JSON.parse(row.body);
    if (r.state === "running" && !persistentProduction(r.plan) && this.clock() >= r.plan.expires) {
      r.state = "uncertain";
      r.issue = "deadline";
      this.save(r);
    }
    return r;
  }
  head() {
    return this.get(
      this.db.prepare("SELECT id FROM workflow_head WHERE slot=1").get()?.id ??
        "",
    );
  }
  save(r) {
    persistRun(this.db, "workflows", r);
  }
  members(registry) {
    return Object.fromEntries(
      both.map((id) => {
        const a = registry.agents[id];
        check(a?.enabled && a.ip === flight[id] && digest(a.cert));
        return [id, a.cert];
      }),
    );
  }
  // Only the supervised 1.10.2 coordinator may finish its own signed
  // listener rollout while the original failed activation remains the head.
  checkListenerRecovery(head, observed, registry, host, target) {
    const { clean, key } = this.gate();
    check(
      this.clean &&
        clean &&
        bundleVersion === "1.10.2" &&
        clean.tools.bundle === target &&
        uuid(observed) &&
        same(
          Object.keys(registry.agents)
            .filter((id) => registry.agents[id].enabled)
            .sort(),
          [...both].sort(),
        ),
      "mesh-maintenance",
    );
    recoverActivation(head, observed, this.members(registry), clean, key);
    const previous = activationOrigin(clean);
    check(head.plan.context.authority === fingerprint(previous));
    for (const id of both) {
      const h = host(id);
      check(
        h.online &&
          !h.busy &&
          h.listener?.info?.version === "1.10.0" &&
          h.listener.info.digest === previous.tools.bundle &&
          h.meshTrust?.authority === head.plan.context.authority &&
          h.meshTrust.image === head.plan.context.frozen[id].image,
        "recovery-agent-mismatch",
      );
    }
    return true;
  }
  checkPreparationUpdate(head, registry, host, target) {
    const p = head.plan, { clean } = this.gate();
    check(clean && clean.tools.bundle === target && preparationRecovery(p, clean) &&
      this.current()?.plan.id === p.id && head.state === "running" &&
      head.context.paused === true && head.stage === 1 &&
      same(head.context.scope, p.context.scope) &&
      same(this.members(registry), p.members) &&
      head.steps[0].every((s,i) => s.state === "succeeded" &&
        s.result.proof === head.context.baseline.proof &&
        s.result.binding === head.context.baseline.binding &&
        s.result.local === head.context.locals[i]) &&
      head.steps[1].some(s => s.state === "queued" &&
        head.issue === s.host + "-v3-initialize-service-unavailable") &&
      !head.steps.flat().some(s => s.state === "running"),
      "mesh-maintenance");
    authorize(p, head.signature, this.gate, this.clock());
    for (const id of both) {
      const h = host(id), info = h.listener?.info;
      const prior = info?.digest === preparationOrigin(clean).tools.bundle &&
        info.version === "1.14.0";
      check(h.online && !h.busy &&
        (prior || (info?.digest === target && info.version === bundleVersion)) &&
        h.meshTrust?.authority === (prior ? p.context.authority : fingerprint(clean)) &&
        h.meshTrust.application === p.release &&
        h.meshTrust.image === p.context.images[id], "recovery-agent-mismatch");
    }
    return true;
  }
  authorityStatus(registry, host) {
    const reason = (e) =>
      /^[a-z-]{2,60}$/.test(e.message) ? e.message : "unverified-enrollment";
    try {
      const clean = this.clean();
      this.members(registry);
      const hosts = both.map((id) => {
        try {
          meshPeer(host(id), clean);
          return { id, state: "verified" };
        } catch (e) {
          return { id, state: "blocked", reason: reason(e) };
        }
      });
      const application = host(owner).meshTrust?.application;
      check(
        application === host(witness).meshTrust?.application,
        "application-mismatch",
      );
      return {
        state: hosts.every((h) => h.state === "verified")
          ? "approval-required"
          : "blocked",
        hosts,
        level: application ? (this.head()?.plan.context.scope?.populated || this.head()?.plan.context.scope?.v3 ? 34 : 5) : 3,
        operations: application
          ? candidateApplication({ application, action: "check" }, clean) ||
            this.head()?.plan.context.scope?.application === application
            ? [automatic, candidate]
            : [automatic]
          : cleanOperations,
        bundle: clean.tools.bundle,
        application: application ?? cleanRelease,
      };
    } catch (error) {
      return { state: "blocked", reason: reason(error) };
    }
  }
  automaticPlan(registry, host, scope, operation = automatic) {
    const v3 = operation === candidate;
    if (v3) candidateScope(scope);
    else checkScope(scope, scope.ceiling);
    const gate = v3 ? this.gate() : undefined;
    const clean = v3 ? gate.clean : this.clean();
    const images = {};
    for (const id of both) {
      const h = host(id);
      meshPeer(h, clean);
      check(
        h.meshTrust.application === priorRelease(scope, id),
        "application-mismatch",
      );
      images[id] = h.meshTrust.image;
    }
    const prev = this.head();
    check(
      !prev ||
        (["mesh.audit", "mesh.report"].includes(prev.plan.operation) &&
          prev.state === "succeeded") ||
        (prev.plan.operation === automatic &&
          (v3 ? prev.state === "succeeded" : prev.state !== "running")) ||
        ((v3 || scope.v3) && prev.plan.operation === candidate && prev.state === "succeeded"),
      "unresolved-operation",
    );
    if (scope.v3) {
      const prior = prev?.plan.context.scope;
      check((prev?.plan.operation === candidate && prior.action === "deploy" &&
          prior.run === scope.v3.run && prior.populated?.proof === scope.v3.proof &&
          prior.namespace === scope.namespace && prior.application === scope.application) ||
        (prev?.plan.operation === automatic && same(prior.v3, scope.v3) &&
          prior.namespace === scope.namespace && prior.application === scope.application),
        "wrong-v3-flight");
    }
    let prepared;
    if (v3) {
      const { publisher, applicationRecord } = gate;
      if (scope.action === "deploy")
        check(applicationRecord().application === scope.application, "application-release-changed");
      check(
        candidateApplication(scope, clean, publisher),
        "incompatible-application",
      );
      const prior =
        prev?.plan.operation === candidate ? prev.plan.context.scope : null;
      if (["activate", "rollback"].includes(scope.action)) {
        check(
          prior?.action === "prepare" &&
            same({ ...prior, action: scope.action }, scope) &&
            same(prev.plan.members, this.members(registry)) &&
            same(prev.plan.context.images, images),
          "wrong-preparation",
        );
        if (scope.action === "activate") {
          check(prev.context.outcome === "paused-v3-siblings", "unconfirmed-preparation");
          prepared = {
            ...prev.context.prepared, plan: prev.plan.id,
            proof: prev.context.baseline.proof, binding: prev.context.baseline.binding,
          };
        }
      } else if (scope.populated) {
        const handoff=prev?.plan.operation===automatic && prev.context.outcome==="operator-handoff" && prev.plan.context.scope;
        // After UI handoff each host may have been updated separately.
        // The live image and release of each are pinned in automaticPlan.
        check(handoff ? handoff.v3.run===scope.run && handoff.namespace===scope.namespace && handoff.v3.proof===scope.populated.proof &&
          (typeof scope.populated.operatorPaused === "boolean" ||
           (handoff.application===scope.previous && scope.previous===scope.populated.replica)) : prior && ["activate", "deploy"].includes(prior.action) &&
          prior.run === scope.run &&
          (prior.action === "activate"
            ? prev.context.prepared?.namespace === scope.namespace &&
              prev.context.prepared?.proof === scope.populated.proof
            : prior.populated?.proof === scope.populated.proof &&
              prior.namespace === scope.namespace),
          "wrong-active-v3-store");
      } else if (prior?.action === "activate" || prior?.populated) {
        throw Error("v3-already-selected");
      } else if (prior?.action === "prepare")
        check(same(prior, scope), "prepared-run-exists");
    }
    return {
      id: randomUUID(),
      operation,
      level: scope.ceiling,
      version,
      context: { scope, images, authority: fingerprint(clean), ...(prepared && { prepared }) },
      members: this.members(registry),
      release: v3 ? scope.application : cleanRelease,
      previous: prev ? fingerprint(view(prev)) : null,
      expires: operation === automatic && scope.v3
        ? null
        : this.clock() + (v3 ? 86340000 : 86400000),
    };
  }
  control(action, operation = automatic, run, observed) {
    const r = this.head();
    if (r?.plan.operation !== operation) {
      check(action === "status" || operation === automatic, "wrong-run");
      return { state: "idle" };
    }
    if (operation === candidate && action !== "status")
      check(uuid(run) && r.plan.context.scope.run === run, "wrong-run");
    if (action === "status") {
      const pending =
        r.state === "running"
          ? r.steps[r.stage].filter((s) => s.state !== "succeeded")
          : [];
      return {
        ...view(r),
        nextRetry: r.next,
        pending: pending.map((s) => ({
          host: s.host,
          level: s.level,
          step: s.name,
          retries: s.retries ?? 0,
        })),
        action:
          r.state === "succeeded"
            ? "complete"
            : r.state !== "running"
              ? "inspect-before-restart"
              : r.context.paused
                ? "check-issue-then-resume"
                : "wait",
      };
    }
    check(
      this.current()?.plan.id === r.plan.id && r.state === "running",
      "run-not-active",
    );
    if (action === "pause") r.context.paused = true;
    else if (action === "resume") {
      if (observed) {
        const clean = this.clean();
        check(operation === candidate && r.plan.context.scope.action === "activate" &&
          r.plan.release === preparedApplication && r.context.paused && r.stage === 2 &&
          r.issue === "lab182-v3-select-expected-empty-paused-v3" &&
          r.steps.slice(0,2).flat().every(s => s.state === "succeeded") &&
          r.steps.slice(2).flat().every(s => s.state === "queued") &&
          observed === fingerprint(r.plan) &&
          r.plan.context.authority === fingerprint(preparationOrigin(clean)), "wrong-startup-recovery");
        authorize(r.plan, r.signature, this.gate, this.clock());
        // Defer the replica receipt. Both original selections still have
        // to succeed before the paired final verification.
        r.context.deferredReplica = true;
        r.stage = 3;
      }
      r.context.paused = false;
      for (const s of r.steps[r.stage]) s.retries = 0;
      delete r.issue;
      delete r.next;
    } else {
      check(action === "stop-after-level");
      r.context.stopAfter =
        operation === candidate ? 3 : Math.max(4, r.steps[r.stage][0].level);
    }
    this.save(r);
    return view(r);
  }
  autoClaim(r, step, registry, online, host) {
    if (r.context.paused || this.clock() < r.next) return {};
    if (!both.every(online)) {
      r.issue = "waiting-for-peer";
      this.save(r);
      return {};
    }
    try {
      const clean = authorize(r.plan, r.signature, this.gate, this.clock());
      const authority = r.plan.operation === candidate &&
        r.plan.context.scope.action === "activate" ? r.plan.context.authority : fingerprint(clean);
      check(same(this.members(registry), r.plan.members));
      for (const id of both) {
        const h = host(id);
        check(
          h.meshTrust?.authority === authority &&
            deploymentPeerMatches(r, step, id, h.meshTrust),
        );
      }
    } catch {
      r.issue = "check-listeners-and-application";
      this.save(r);
      return {};
    }
    // A polling agent has flushed its outbox before asking for more work.
    // Reconcile an orphaned step from live state, never replay a blind POST.
    if (step.state === "running" && this.clock() - step.started < 60000)
      return {};
    step.state = "running";
    step.started = this.clock();
    step.lease = randomUUID();
    delete r.next;
    delete r.issue;
    this.save(r);
    return {
      workflow: {
        plan: r.plan,
        signature: r.signature,
        stage: r.stage,
        lease: step.lease,
        host: step.host,
        job: null,
      },
    };
  }
  plan(operation, registry, inspection, host, reverify) {
    check(workflows.includes(operation));
    const read = operation === "mesh.report";
    const prepare = operation === "mesh.prepare";
    const clean = !read && this.clean?.();
    if (clean)
      check(cleanOperations.includes(operation), "outside-mesh-authority");
    const release = clean ? cleanRelease : this.catalog.release;
    if (prepare || operation === "mesh.activate")
      check(
        clean || this.catalog.workflows?.includes(operation),
        "fresh-catalog-required",
      );
    const fresh = prepare ? this.readiness(inspection, registry, clean) : null;
    if (clean && fresh) fresh.authority = fingerprint(clean);
    const prev = read ? null : this.head();
    if (clean && operation === "mesh.begin")
      check(prev?.plan.operation === "mesh.assign", "one-job-only");
    const level = (prev?.plan.level ?? 3) + Number(operation === "mesh.probe");
    if (reverify !== undefined) {
      check(operation === "mesh.activate" && clean, "wrong-recovery");
      recoverActivation(
        prev,
        reverify,
        this.members(registry),
        clean,
        this.gate().key,
      );
    } else if (after[operation]) {
      check(
        prev &&
          after[operation].includes(prev.plan.operation) &&
          prev.plan.release === release &&
          (!clean || prev.context.authority === fingerprint(clean)) &&
          same(prev.plan.members, this.members(registry)),
        "wrong-predecessor",
      );
      if (operation === "mesh.resume") {
        check(
          prev.state !== "running" &&
            prev.state !== "succeeded" &&
            prev.context.proof &&
            !prev.steps.flat().some((s) => s.state === "running"),
        );
      } else check(prev.state === "succeeded", "predecessor-incomplete");
      if (operation === "mesh.begin")
        check(prev.context.ready < prev.context.total, "level-complete");
      if (operation === "mesh.audit")
        check(prev.context.ready === prev.context.total, "finish-level-first");
    } else if (!read)
      check(
        !prev ||
          (["mesh.report", "mesh.freeze"].includes(prev.plan.operation) &&
            prev.state !== "running"),
      );
    check(level <= 34);
    let expires = this.clock() + (read ? 300000 : 3600000);
    if (!read && !clean) {
      try {
        expires = Math.min(expires, this.gate().until);
      } catch {
        /* a held plan is available for review only */
      }
    }
    const context =
      fresh ??
      (operation === "mesh.freeze" ? {} : structuredClone(prev?.context ?? {}));
    if (clean) {
      delete context.reverify;
      if (reverify) {
        context.reverify = reverify;
        context.authority = fingerprint(clean);
      }
      for (const id of both) {
        const current = host(id);
        meshPeer(current, clean, context.frozen[id]);
        check(
          uuid(current.session) &&
            (!fresh || context.frozen[id].session === current.session),
          "inspection-session-changed",
        );
        // A new approval may bind a restarted agent between completed
        // operations. Never rewrite the prior receipt or an in-flight plan.
        if (!fresh) context.frozen[id].session = current.session;
      }
    }
    return {
      id: randomUUID(),
      operation,
      release,
      version,
      members: this.members(registry),
      previous: prev ? fingerprint(view(prev)) : null,
      context,
      level,
      expires,
    };
  }
  submit(registry, { plan, signature }, online, host) {
    const old = this.get(plan.id);
    if (old) {
      check(same(old.plan, plan) && old.signature === signature);
      return view(old);
    }
    authorize(plan, signature, this.gate, this.clock());
    const head = this.head();
    check(head?.state !== "running" && both.every(online), "incomplete-group");
    const expected = managedMesh(plan.operation)
      ? this.automaticPlan(registry, host, plan.context.scope, plan.operation)
      : this.plan(
          plan.operation,
          registry,
          plan.context.inspection,
          host,
          plan.context.reverify,
        );
    if (plan.operation === "mesh.report")
      check(plan.expires <= expected.expires, "stale-plan");
    check(
      same({ ...expected, id: plan.id, expires: plan.expires }, plan),
      "stale-plan",
    );
    const r = {
      plan,
      signature,
      context: structuredClone(plan.context),
      created: this.clock(),
      stage: 0,
      state: "running",
      steps: planSteps(plan).map((stage) =>
        stage.map((s) => ({ ...s, state: "queued" })),
      ),
    };
    this.save(r);
    // Slot 1 anchors the mutation chain. An incidental report cannot reset it.
    // Slot 2 tracks the run currently served to polling agents.
    if (
      plan.operation !== "mesh.report" ||
      !head ||
      head.plan.operation === "mesh.report"
    )
      this.db
        .prepare("INSERT OR REPLACE INTO workflow_head VALUES(1,?)")
        .run(plan.id);
    this.db
      .prepare("INSERT OR REPLACE INTO workflow_head VALUES(2,?)")
      .run(plan.id);
    return view(r);
  }
  current() {
    return this.get(
      this.db.prepare("SELECT id FROM workflow_head WHERE slot=2").get()?.id ??
        "",
    );
  }
  claim(actor, registry, online, host) {
    const r = this.current();
    if (r?.state !== "running" || !both.includes(actor)) return;
    const step = r.steps[r.stage].find((s) => s.host === actor);
    if (managedMesh(r.plan.operation) && step && step.state !== "succeeded")
      return this.autoClaim(r, step, registry, online, host);
    if (step?.state !== "queued") return {};
    try {
      authorize(r.plan, r.signature, this.gate, this.clock());
      check(same(this.members(registry), r.plan.members) && both.every(online));
      if (r.plan.context.authority)
        check(
          both.every((id) => {
            const h = host(id),
              f = r.plan.context.frozen[id];
            return (
              h.session === f.session &&
              h.meshTrust?.authority === r.plan.context.authority &&
              h.meshTrust.image === f.image
            );
          }),
          "inspection-session-changed",
        );
    } catch {
      r.issue = "hold-or-incomplete-group";
      r.state = "blocked";
      this.save(r);
      return {};
    }
    step.state = "running";
    step.lease = randomUUID();
    step.started = this.clock();
    this.save(r);
    return {
      workflow: {
        plan: r.plan,
        signature: r.signature,
        stage: r.stage,
        lease: step.lease,
        host: actor,
        job: step.name === "track" ? r.context.job : null,
      },
    };
  }
  finish(actor, agent, b) {
    exact(b, ["id", "stage", "lease", "result"]);
    const r = this.get(b.id);
    check(
      r &&
        r.plan.members[actor] === agent.cert &&
        uuid(b.lease) &&
        count(b.stage),
    );
    const s = r.steps[b.stage]?.find((x) => x.host === actor);
    check(s && s.lease === b.lease);
    if (s.finished !== undefined) {
      check(same(s.result, b.result));
      return { accepted: true };
    }
    // A response can be lost after a retry or a paired mismatch was saved.
    if (managedMesh(r.plan.operation) && s.state === "queued")
      return { accepted: true };
    check(s.state === "running");
    if (b.result !== null) validateStep(r.plan, s, b.result);
    if (
      managedMesh(r.plan.operation) &&
      r.state === "running" &&
      (!b.result || b.result.issue)
    ) {
      const failure = b.result ?? { issue: "worker-interrupted", retry: true };
      if (r.plan.operation === candidate && r.plan.context.scope.action === "deploy")
        s.attempts = [...(s.attempts || []), {issue:failure.issue, timings:failure.timings || {}, finished:this.clock()}].slice(-8);
      s.state = "queued";
      s.retries = (s.retries ?? 0) + 1;
      r.issue = actor + "-" + s.name + "-" + failure.issue;
      if (
        failure.issue === "preview-lost" &&
        s.name === "extend" &&
        s.host === witness
      ) {
        rewindWarm(r);
      }
      if (r.plan.operation === automatic && r.plan.context.scope.v3 &&
          failure.retry && failure.issue === "batch-complete" && s.name === "produce") {
        s.retries = 0;
        delete r.issue;
        delete r.next;
        this.save(r);
        return {accepted:true};
      }
      r.context.paused =
        !!r.context.paused ||
        !failure.retry ||
        (s.retries >= 8 &&
          ![
            "waiting-replication",
            "waiting-for-services",
            "service-unavailable",
          ].includes(failure.issue));
      r.next =
        this.clock() + Math.min(60000, 1000 * 2 ** Math.min(s.retries, 6));
      this.save(r);
      return { accepted: true };
    }
    s.finished = this.clock();
    s.result = b.result;
    s.state = b.result ? "succeeded" : "uncertain";
    if (r.state === "running") {
      if (!b.result) {
        r.state = "uncertain";
        r.issue = "inspect-before-retry";
      } else if (r.steps[r.stage].every((s) => s.state === "succeeded")) {
        try {
          advance(r);
        } catch (error) {
          if (managedMesh(r.plan.operation)) {
            r.issue = error.message;
            r.context.paused = true;
            if (s.name === "warm") rewindWarm(r);
            else
              for (const step of r.steps[r.stage]) {
                step.state = "queued";
                delete step.finished;
                delete step.result;
              }
            this.save(r);
            return { accepted: true };
          }
          r.state = "blocked";
          r.issue = [
            "frozen-evidence-mismatch",
            "probe-mismatch",
            "receipt-mismatch",
            "witness-not-admitted",
            "level-complete",
          ].includes(error.message)
            ? error.message
            : "evidence-mismatch";
        }
      }
    }
    this.save(r);
    return { accepted: true };
  }
}

// Separate authority for continuing an existing flight. The immutable seed
// identifies the stores. The application is the build actually serving them.
export const automatic = "mesh.auto";
export function automaticSteps(ceiling) {
  check(
    Number.isInteger(ceiling) && ceiling >= 4 && ceiling <= 34,
    "invalid-ceiling",
  );
  const stages = [];
  const add = (name, level, hosts = both) =>
    stages.push(hosts.map((host) => ({ name, level, host })));
  add("baseline", 3);
  add("accept", 3, [owner]);
  add("limit", 3, [witness]);
  add("limit", 3, [owner]);
  for (let n = 4; n <= ceiling; n++) {
    add("index", n);
    add("warm", n, [owner]);
    add("warm", n, [witness]);
    add("extend", n, [witness]);
    add("extend", n, [owner]);
    add("position-auto", n);
    add("grant", n, [owner]);
    add("granted", n);
    add("produce", n, [owner]);
    add("accept", n, [owner]);
    add("compare", n);
  }
  return stages;
}
function checkScope(scope, level) {
  exact(scope, [
    "namespace",
    "application",
    "owner",
    "ceiling",
    ...(scope.v3 ? ["v3"] : []),
  ]);
  if (scope.v3) {
    exact(scope.v3, ["run", "proof", "release"]);
    check(
      uuid(scope.v3.run) && digest(scope.v3.proof) && digest(scope.v3.release),
      "invalid-v3-flight",
    );
  }
  check(
    Number.isInteger(level) &&
      level >= 4 &&
      level <= (scope.v3 ? 34 : 5) &&
      level === scope.ceiling &&
      scope.owner === owner &&
      /^[a-f0-9]{32}$/.test(scope.namespace) &&
      digest(scope.application),
    "invalid-flight-scope",
  );
}
function autoPlan(plan, clean) {
  const c = plan.context;
  exact(c, ["authority", "scope", "images"]);
  checkScope(c.scope, plan.level);
  exact(c.images, both);
  check(
    plan.release === cleanRelease &&
      same(clean.policy, meshAuthority) &&
      clean.policy.automatic?.through === 5 &&
      (!c.scope.v3 || (persistentProduction(plan) && clean.policy.automatic.v3Through === 34)) &&
      c.authority === fingerprint(clean) &&
      both.every((id) => /^sha256:[a-f0-9]{64}$/.test(c.images[id])),
    "invalid-flight-authority",
  );
}
function autoResult(step, x) {
  if (x?.issue) {
    exact(x, ["issue", "retry"]);
    check(/^[a-z0-9-]{1,90}$/.test(x.issue) && typeof x.retry === "boolean");
  } else {
    exact(x, ["count", "digest", "job", "revision", "bytes"]);
    check(
      count(x.count) &&
        x.count <= 2 * 4 ** (step.level - 1) &&
        digest(x.digest) &&
        (x.job === null || uuid(x.job)) &&
        count(x.bytes) &&
        digest(x.revision),
    );
  }
  return x;
}
function rewindWarm(r) {
  const level = r.steps[r.stage][0].level;
  const start = r.steps.findIndex(
    ([s]) => s.level === level && s.name === "warm",
  );
  for (const [step] of r.steps.slice(start, r.stage + 1)) {
    step.state = "queued";
    delete step.finished;
    delete step.result;
  }
  r.stage = start;
  delete r.context.window;
}
function advanceAuto(r, stage, a, b) {
  const { name, level } = stage[0],
    c = r.context;
  c.current = level;
  if (b)
    check(
      a.digest === b.digest && a.count === b.count && a.bytes === b.bytes,
      "paired-" + name + "-mismatch",
    );
  if (name === "warm") {
    if (stage[0].host === owner) c.window = a.digest;
    else check(c.window === a.digest, "numerical-windows-differ");
  }
  if (name === "index") c.index = a.digest;
  if (name === "granted") c.grant = a.revision;
  if (name === "produce") c.job = a.job;
  if (name === "accept")
    c.audit = { level, digest: a.digest, revision: a.revision };
  if (name === "compare" || name === "baseline") {
    c.replica = { level, count: a.count, bytes: a.bytes, digest: a.digest };
    if (name === "compare" && c.stopAfter <= level) r.state = "succeeded";
  }
  r.stage++;
  if (r.stage === r.steps.length) r.state = "succeeded";
  delete r.issue;
}

export const candidate = "mesh.v3";
export function deploymentPaused(scope, host) {
  return (host === owner ? scope.populated?.operatorPaused : scope.populated?.replicaPaused) ?? true;
}
export const managedMesh = (op) => op === candidate || op === automatic;
export function priorRelease(scope, id) {
  return id === witness && scope.populated
    ? scope.populated.replica
    : (scope.previous ?? scope.application);
}

// Pin the original local counts. A peer's level can open here with a different
// numerical source count, even before its first mesh arrives.
export function deploymentStamp(stamp, indexes, host) {
  const local = indexes[host], peer = indexes[host === owner ? witness : owner];
  const levels = Object.keys(stamp.counts).map(Number);
  check(stamp.last === Math.max(...levels) && local.every(n => levels.includes(n)) &&
    levels.every(n => (local.includes(n) || peer.includes(n)) &&
      count(stamp.counts[n]) && stamp.counts[n] > 0), "changed-mesh-inventory");
  return { ...stamp, last: Math.max(...local),
    counts: Object.fromEntries(local.map(n => [n, stamp.counts[n]])) };
}

export async function populatedFiles(ip, stamp, request = fetch, completed = false, operator, floor, indexes) {
  const origin = "http://" + ip + ":3000";
  async function read(route) {
    const r = await request(origin + "/api/tiles/" + route, {
      headers: { Origin: origin, Connection: "close" },
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    check(r.ok, "mesh-read-failed");
    return r;
  }
  const inventory = async () => (await read("mesh_inventory")).json();
  const i = await inventory();
  // Independent operator queues can be between batches on different levels.
  if (operator) {
    // A first delivery can land between mesh-production and mesh_inventory.
    // Refresh only the counts used to validate that newer inventory. Keep
    // the original policy, job and stamp bound to the deployment snapshot.
    let counts = stamp.counts;
    if (indexes && i.levels.some(row => !Object.hasOwn(counts, row.level))) {
      const latest = (await (await read("mesh-production")).json()).fresh;
      const host = both.find(id => flight[id] === ip);
      check(same(deploymentStamp(latest, indexes, host), deploymentStamp(stamp, indexes, host)) &&
        Object.keys(counts).every(n => counts[n] === latest.counts[n]), "changed-mesh-inventory");
      counts = latest.counts;
    }
    const levels = i.levels.map(({level, ready, compressed_bytes}) =>
      [level, ready, compressed_bytes]).sort((a,b) => a[0]-b[0]);
    check(operator.v3_operator === true && stamp.schema === 3 &&
      i.namespace === stamp.namespace && i.profile?.version === 3 &&
      !i.invalid && !i.stale && i.total === i.ready &&
      (floor === undefined ? i.ready === operator.ready :
        Number.isSafeInteger(floor) && floor >= 0 && operator.ready >= floor && i.ready >= floor) &&
      levels.every(([n,count,bytes],k) => Number.isInteger(n) && n >= 3 && n <= 34 &&
        (!k || levels[k-1][0] < n) && Number.isSafeInteger(count) && count >= 0 &&
        count <= counts[n] && Number.isSafeInteger(bytes) && bytes >= 0) &&
      levels.reduce((sum,row) => sum+row[1],0) === i.ready &&
      operator.assigned_levels.every(n => Number.isInteger(n) && stamp.counts[n] > 0),
      "invalid-operator-inventory");
    // A receiving host can gain files between both reads. Bind the actual
    // local job and policy but allow the durable outbox to make progress.
    if (floor !== undefined) {
      const j = operator.job;
      const host = both.find(id => flight[id] === ip);
      const baseline = indexes ? deploymentStamp(stamp, indexes, host) : stamp;
      return fingerprint({stamp:baseline, floor, assigned:operator.assigned_levels,
        targets:operator.queue.targets, paused:operator.queue.paused,
        job:j ? [j.id,j.namespace,j.level,j.total,j.processed,j.paused] : null});
    }
    return fingerprint({stamp, levels, assigned:operator.assigned_levels,
      targets:operator.queue.targets, paused:operator.queue.paused});
  }
  // Legacy handoff requires matching completed levels.
  if(stamp.schema===3 && stamp.last>3){
   const levels=Array.from({length:stamp.last-3+Number(completed)},(_,i)=>i+3);
   const counts=levels.map(n=>stamp.counts[n]);
   check(i.namespace===stamp.namespace&&i.profile?.version===3&&
     Number.isInteger(stamp.last)&&stamp.last<=34&&stamp.counts[stamp.last]>0&&
     counts.every((n,k)=>Number.isSafeInteger(n)&&n>0&&i.levels.find(row=>row.level===levels[k])?.ready===n)&&
     i.total===counts.reduce((a,b)=>a+b,0)&&i.ready===i.total&&!i.invalid&&!i.stale,"incomplete-handoff");
   return fingerprint({stamp,bytes:i.compressed_bytes,counts});
  }
  const codes = roots.filter(c => !stamp.missing_roots.includes(c));
  check(codes.length === 20 && stamp.schema === 3 && stamp.last === 3 &&
    i.profile?.version === 3 && i.namespace === stamp.namespace &&
    i.total === 20 && i.ready === 20 && !i.invalid && !i.stale,
    "expected-complete-v3-level-three");
  const params = new URLSearchParams({profile: "3", namespace: i.namespace,
    epoch: i.inventory_epoch, revision: i.revision});
  const files = [];
  for (const code of codes) {
    const response = await read("meshes/" + code + "?" + params);
    const data = Buffer.from(await response.arrayBuffer());
    check(data.length > 0 && data.length <= 2 ** 21, "invalid-mesh-size");
    files.push([code, hash(data)]);
  }
  const end = await inventory();
  check(end.revision === i.revision && end.inventory_epoch === i.inventory_epoch,
    "inventory-changed");
  return fingerprint(files);
}
export function deploymentPeerMatches(r, step, id, live) {
  const c = r.plan.context,
    s = c.scope;
  const unchanged =
    live.image === c.images[id] &&
    live.application === priorRelease(s, id);
  if (s.action !== "deploy" || step.name === "v3-preflight") return unchanged;
  const updated = live.application === s.application;
  // Agent heartbeats reflect the locally built image before it is running.
  // Either build can finish first. Only the restart stage changes service.
  if (step.name === "v3-build") return unchanged || updated;
  return updated && live.image === r.context.built?.[id] &&
    (step.host !== owner || r.context.deployed?.[witness] === r.context.built[witness]);
}
export function candidateSteps(action) {
  if (action === "activate")
    return [
      paired("v3-arm"), paired("v3-stop"),
      one("v3-select", witness), one("v3-select", owner),
      paired("v3-verify"),
    ].map(group => group.map(s => ({ ...s, level: 3 })));
  if (action === "deploy")
    return [
      paired("v3-preflight"),
      paired("v3-build"),
      one("v3-deploy", witness),
      one("v3-deploy", owner),
    ].map((group) => group.map((s) => ({ ...s, level: 3 })));
  check(["check", "prepare", "rollback"].includes(action), "unknown-v3-action");
  return (
    action === "prepare"
      ? ["v3-probe", "v3-initialize", "v3-confirm"]
      : action === "check"
        ? ["v3-probe"]
        : ["v3-rollback"]
  ).map((name) => paired(name).map((s) => ({ ...s, level: 3 })));
}
function candidateScope(s) {
  const deploy = s.action === "deploy";
  if (s.populated) {
    const floor = s.populated.readyFloor;
    if (floor !== undefined) {
      exact(floor, [owner, witness]);
      check(digest(s.populated.replicaFiles) && [owner,witness].every(host =>
        Number.isSafeInteger(floor[host]) && floor[host] >= 0), "invalid-populated-deployment");
    }
    const indexes = s.populated.indexes;
    if (indexes !== undefined) {
      exact(indexes, both);
      check(floor && both.every(id => Array.isArray(indexes[id]) &&
        indexes[id][0] === 3 && indexes[id].every((n,i,a) =>
          Number.isInteger(n) && n <= 34 && (!i || a[i-1] < n))), "invalid-populated-deployment");
    }
    exact(s.populated, ["replica", "proof", "files", ...(indexes ? ["indexes"] : []),
      ...(floor === undefined ? [] : ["readyFloor"]),
      ...(typeof s.populated.operatorPaused === "boolean" ? ["operatorPaused",
        ...(typeof s.populated.replicaPaused === "boolean" ? ["replicaPaused",
          ...(digest(s.populated.replicaFiles) ? ["replicaFiles"] : [])] : [])] : [])]);
    check(deploy && digest(s.populated.replica) && digest(s.populated.proof) &&
      digest(s.populated.files), "invalid-populated-deployment");
  }
  if (deploy)
    check(
      meshAuthority.candidate.deploy === "replica-first" &&
        digest(s.previous) &&
        s.previous !== s.application,
      "invalid-deploy-release",
    );
  exact(s, [
    ...(deploy ? ["previous"] : []),
    ...(Object.hasOwn(s, "applicationProof") ? ["applicationProof"] : []),
    ...(s.populated ? ["populated"] : []),
    "action",
    "run",
    "namespace",
    "owner",
    "first",
    "ceiling",
    "application",
    "profile",
  ]);
  candidateSteps(s.action);
  check(
    uuid(s.run) &&
      s.profile === meshAuthority.candidate.profile &&
      s.first === 3 &&
      s.ceiling === 5 &&
      s.owner === owner &&
      digest(s.application) &&
      /^[0-9a-f]{32}$/.test(s.namespace),
    "invalid-v3-scope",
  );
}
function candidatePlan(p, g, publisher) {
  const c = p.context;
  const activation = c.scope.action === "activate";
  exact(c, ["authority", "scope", "images", ...(activation ? ["prepared"] : [])]);
  if (activation) {
    const x = c.prepared;
    exact(x, ["plan", "members", "namespace", "binding", "proof"]);
    check(uuid(x.plan) && digest(p.previous) && digest(x.proof) && digest(x.binding) &&
      /^[a-f0-9]{32}$/.test(x.namespace) && x.namespace !== c.scope.namespace &&
      Array.isArray(x.members) && x.members.length === 2 && x.members.every(uuid) &&
      x.members[0] !== x.members[1], "invalid-v3-preparation");
  }
  exact(c.images, both);
  candidateScope(c.scope);
  check(
    p.level === 5 &&
      p.release === c.scope.application &&
      candidateApplication(c.scope, g, publisher) &&
      same(g.policy, meshAuthority) &&
      (c.authority === fingerprint(g) || preparationRecovery(p, g) ||
        (activation && bundleVersion === "1.19.3" && p.release === preparedApplication &&
          c.authority === fingerprint(preparationOrigin(g)))) &&
      both.every((h) => /^sha256:[a-f0-9]{64}$/.test(c.images[h])),
    "invalid-v3-authority",
  );
}
function candidateResult(name, x) {
  if (x?.issue) return autoResult({ level: 3 }, x);
  exact(x, [
    "baseline",
    "proof",
    "profile",
    "binding",
    "namespace",
    "server",
    "local",
    "bytes",
    "reserve",
  ]);
  const prepared = ["v3-initialize", "v3-confirm"].includes(name);
  check(
    [x.baseline, x.proof, x.binding, x.local].every(digest) &&
      x.profile === meshAuthority.candidate.profile &&
      count(x.bytes) &&
      x.bytes > 0 &&
      count(x.reserve) &&
      x.reserve > 0 &&
      (prepared
        ? uuid(x.server) && /^[a-f0-9]{32}$/.test(x.namespace)
        : x.server === null && x.namespace === null),
    "invalid-v3-receipt",
  );
  return x;
}
function advanceCandidate(r, stage, a, b) {
  if (r.context.scope.action === "activate") {
    if (r.context.deferredReplica && r.stage === 3) r.stage = 2;
    else if (r.context.deferredReplica && r.stage === 2) {
      check(r.steps[3][0].state === "succeeded", "owner-not-ready");
      delete r.context.deferredReplica;
      r.stage = 4;
    } else r.stage++;
    delete r.issue;
    if (r.stage === r.steps.length) {
      r.state = "succeeded";
      r.context.outcome = "active-v3-empty-paused";
    }
    return;
  }
  if (r.context.scope.action === "deploy") {
    if (stage[0].name === "v3-preflight") r.context.deployed = {};
    else if (stage[0].name === "v3-build")
      r.context.built = Object.fromEntries(stage.map(s => [s.host, s.result.image]));
    else {
      check(r.context.built[stage[0].host] === a.image, "unexpected-running-image");
      r.context.deployed[stage[0].host] = a.image;
    }
    r.stage++;
    delete r.issue;
    if (r.stage === r.steps.length) {
      r.state = "succeeded";
      r.context.outcome = typeof r.context.scope.populated?.operatorPaused === "boolean"
        ? "deployed-operator" : "deployed-paused";
    }
    return;
  }
  const c = r.context;
  const publicPart = ({ server, local, ...common }) => common;
  check(same(publicPart(a), publicPart(b)), "paired-v3-mismatch");
  if (c.baseline) {
    for (const k of [
      "proof",
      "baseline",
      "binding",
      "profile",
      "bytes",
      "reserve",
    ])
      check(c.baseline[k] === a[k], "changed-v3-inputs");
    check(same(c.locals, [a.local, b.local]), "changed-local-inventory");
  } else {
    c.baseline = publicPart(a);
    c.locals = [a.local, b.local];
  }
  if (a.server) {
    check(a.server !== b.server, "duplicate-v3-server");
    const pair = { namespace: a.namespace, members: [a.server, b.server] };
    if (c.prepared) check(same(c.prepared, pair), "changed-v3-receipts");
    c.prepared = pair;
  }
  r.stage++;
  delete r.issue;
  if (r.stage === r.steps.length) {
    r.state = "succeeded";
    c.outcome =
      c.scope.action === "prepare"
        ? "paused-v3-siblings"
        : c.scope.action === "rollback"
          ? "v2-retained"
          : "checked-v3-inputs";
  }
}
