import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import {
  check,
  exact,
  hash,
  digest,
  revision,
  uuid,
  bounded,
  localPath,
  write,
  version,
  marker,
} from "./common.mjs";
import { seal, unseal, manifestId, supportedWindows } from "./runtime.mjs";

// Bundle SemVer is independent of the signed application catalog.
export const bundleVersion = "1.19.0";
export const predecessors = ["1.18.6"];
// The publisher explicitly delegates just these operations to the operator
// already pinned during managed enrollment. No change to the H1 catalog.
export const meshAuthority = Object.freeze({
  kind: "fracto.mesh.approval.v1",
  signer: "enrolled-listener-operator",
  release: "6b95e6a51b7ce20275365f3e976060eddde1f5c5bf0d42a1dc28c22df3e0e4eb",
  level: 3,
  candidate: Object.freeze({
    operation: "mesh.v3",
    deploy: "replica-first",
    profile: "332e288f3ba022c1e3f21f12400f715812f589a1345dd6baeecb3f612f5efe3e",
    first: 3,
    through: 5,
  }),
  automatic: Object.freeze({ operation: "mesh.auto", through: 5, v3Through: 34 }),
  operations: Object.freeze([
    "mesh.prepare",
    "mesh.activate",
    "mesh.assign",
    "mesh.begin",
    "mesh.audit",
  ]),
});
export const contract = {
  protocol: 1,
  catalog: version,
  state: 1,
  watchdog: 1,
  // Shared rollback baseline for the 1.5.0 bootstrap and watchdog.
  node: "22.16.0 <= v < 23",
  helper: "1.0.0",
};
export const windowsNode = ">=22.16.0 <23 || >=24.12.0 <25";
export const shared = [
  "common.mjs",
  "labctl.mjs",
  "agent.mjs",
  "release.mjs",
  "cutover.mjs",
  "reboot.mjs",
  "boot-id.ps1",
  "runtime.mjs",
  "runtime-agent.mjs",
  "runtime-journal.mjs",
  "workflow.mjs",
  "mesh-worker.mjs",
  "network.mjs",
  "inspect.mjs",
  "jobs.mjs",
  "enroll.mjs",
  "listener.mjs",
  "listener-fleet.mjs",
];
export const bootstrap = [
  "install.ps1",
  "sync-node.ps1",
  "firewall.ps1",
  "install-runtime.ps1",
  "install-reboot.ps1",
  "reboot-helper.ps1",
  "reboot-task.ps1",
  "AUTOMATION.md",
  "runtime-helper.ps1",
  "runtime-task.ps1",
  "runtime-sign.mjs",
  "approve-mesh.mjs",
  "listener-watch.mjs",
  "listener-task.ps1",
  "listener-launch.mjs",
  "README.md",
  "RUNTIME.md",
  "LISTENER.md",
  "DEPLOYMENT.md",
];
export const files = [...shared, ...bootstrap];
const roles = { agent: shared, coordinator: shared, bootstrap };
export const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;
const semver = (v) =>
  typeof v === "string" &&
  /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/.test(v);
export const hashes = (archive) =>
  Object.fromEntries(files.map((f) => [f, hash(archive[f])]));
export function buildArtifact(archive, commits, key, issued = Date.now()) {
  exact(archive, files);
  const manifest = {
    kind: "fracto.listener.v1",
    version: bundleVersion,
    predecessors,
    windowsNode,
    contract,
    meshAuthority,
    roles,
    source: commits.fracto,
    release: marker(commits),
    issued,
    files: hashes(archive),
    archive: hash(JSON.stringify(archive)),
  };
  return { packet: seal(manifest, key), archive };
}
export function verifyArtifact(
  { packet, archive },
  publisher,
  now = Date.now(),
) {
  const m = unseal(packet, publisher);
  check(
    m.kind === "fracto.listener.v1" &&
      semver(m.version) &&
      Array.isArray(m.predecessors) &&
      m.predecessors.length === 1 &&
      m.predecessors.every((v) => semver(v) && newer(m.version, v)) &&
      (newer(m.version, "1.5.0")
        ? m.windowsNode === windowsNode
        : m.windowsNode === undefined) &&
      same(m.contract, contract) &&
      same(m.roles, roles) &&
      revision(m.source) &&
      digest(m.release) &&
      Number.isSafeInteger(m.issued) &&
      m.issued <= now + 30000,
    "incompatible-manifest",
  );
  exact(archive, files);
  check(
    files.every((f) => typeof archive[f] === "string") &&
      same(hashes(archive), m.files) &&
      hash(JSON.stringify(archive)) === m.archive,
    "artifact-integrity",
  );
  return { ...m, digest: manifestId(packet) };
}
// Separate signature domain from executable listener bundles and operator tickets.
const applicationKind = "fracto.mesh.application.v1";
export function signApplication(commits, key) {
  const release = marker(commits);
  return seal({ kind: applicationKind, release, commits, tag: "refs/tags/fracto-checked/" + release }, key);
}
export function verifyApplication(packet, publisher, expected) {
  const record = unseal(packet, publisher);
  exact(record, ["kind", "release", "commits", "tag"]);
  check(record.kind === applicationKind && marker(record.commits) === record.release &&
    record.tag === "refs/tags/fracto-checked/" + record.release &&
    (expected === undefined || record.release === expected), "invalid-application-release");
  return record;
}
export function readApplication(home, publisher, expected) {
  check(expected === undefined || digest(expected), "invalid-application-release");
  const applicationProof = bounded(localPath(home, "applications", (expected ?? "latest") + ".json"), 8192);
  const { release } = verifyApplication(applicationProof, publisher, expected);
  return { application: release, applicationProof };
}

export function ensurePath(home, name) {
  const dir = path.join(home, name);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  check(fs.lstatSync(dir).isDirectory());
  return localPath(home, name);
}
export const pinsAt = (home) =>
  bounded(localPath(home, "listener-keys.json"), 8192);
export const loadArtifact = (home, id) => {
  check(digest(id));
  return bounded(localPath(home, "bundles", id + ".json"), 2 ** 21);
};
export function installed(home, id, pub = pinsAt(home).publisher) {
  const m = verifyArtifact(loadArtifact(home, id), pub);
  check(m.digest === id);
  const dir = localPath(home, "versions", id);
  check(
    same(fs.readdirSync(dir).sort(), [...shared].sort()) &&
      shared.every(
        (f) => hash(fs.readFileSync(localPath(dir, f))) === m.files[f],
      ),
    "installed-integrity",
  );
  return m;
}
export function stage(home, artifact, pub) {
  const m = verifyArtifact(artifact, pub);
  check(
    fs.statfsSync(home).bavail * fs.statfsSync(home).bsize > 32 * 1024 * 1024,
    "disk-space",
  );
  const out = path.join(ensurePath(home, "bundles"), m.digest + ".json");
  if (!fs.existsSync(out)) write(out, artifact);
  const versions = ensurePath(home, "versions"),
    dir = path.join(versions, m.digest);
  if (!fs.existsSync(dir)) {
    const tmp = fs.mkdtempSync(path.join(versions, "pending-"));
    for (const f of shared)
      fs.writeFileSync(path.join(tmp, f), artifact.archive[f], {
        flag: "wx",
        flush: true,
      });
    fs.renameSync(tmp, dir);
  }
  return installed(home, m.digest, pub);
}
export const current = (home) => bounded(localPath(home, "active.json")).digest;
export function inventoryAt(home, session) {
  if (!fs.existsSync(path.join(home, "listener-keys.json"))) return null;
  try {
    const m = installed(home, current(home));
    check(m.version === bundleVersion && same(m.predecessors, predecessors));
    return { version: m.version, digest: m.digest, contract, session };
  } catch {
    return { error: "integrity" };
  }
}
// Held enrollment grants only an adjacent signed listener handoff. A separate
// stop file can suspend even this permission without lifting the production hold.
export function listenerOnly(home, release) {
  const keys = pinsAt(home);
  if (!Object.hasOwn(keys, "scope")) return false;
  exact(keys, ["scope", "release", "publisher", "approver"]);
  check(
    keys.scope === "listener-only" &&
      keys.release === release &&
      digest(release) &&
      keys.publisher.n !== keys.approver.n &&
      fs.lstatSync(localPath(home, "HOLD")).isFile() &&
      ![
        "deployment",
        "maintenance",
        "listener-window",
        "runtime-trust",
        "applied-release",
        "outbox",
      ].some((n) => fs.existsSync(path.join(home, n + ".json"))),
    "listener-held",
  );
  return true;
}
export function routineTarget(before, target) {
  check(
    (target.version === before.version
      ? target.digest === before.digest
      : target.predecessors.includes(before.version) &&
        newer(target.version, before.version)) &&
      [...bootstrap.filter((f) => !f.endsWith(".md")), "boot-id.ps1"].every(
        (f) => before.files[f] === target.files[f],
      ),
    "independent-review-required",
  );
}
export function maintenanceOpen(home, release, now = Date.now()) {
  check(!fs.existsSync(path.join(home, "LISTENER-HOLD")), "listener-held");
  const held =
    fs.existsSync(path.join(home, "listener-keys.json")) &&
    listenerOnly(home, release);
  const window = held
    ? { until: now + 3600000, scope: "listener-only" }
    : bounded(localPath(home, "listener-window.json"));
  const watch = bounded(localPath(home, "watchdog.json")).at;
  check(
    Number.isSafeInteger(watch) && watch <= now && now - watch < 150000,
    "watchdog-offline",
  );
  check(
    supportedWindows(process.versions.node) &&
      (held ||
        (window.h3 === true &&
          window.freeze === false &&
          window.release === release &&
          Number.isSafeInteger(window.until) &&
          window.until > now &&
          !["HOLD", "maintenance.json"].some((n) =>
            fs.existsSync(path.join(home, n)),
          ))),
    "listener-held",
  );
  return window;
}
export function compatible(target, info) {
  return (
    !!info &&
    same(info.contract, contract) &&
    digest(info.digest) &&
    uuid(info.session) &&
    (target.version === info.version
      ? target.digest === info.digest
      : target.predecessors.includes(info.version))
  );
}
export function verifyTicket(ticket, keys, now = Date.now()) {
  const { publisher, approver } = keys;
  check(publisher.n !== approver.n);
  const plan = unseal(ticket, approver);
  if (keys.scope !== undefined)
    check(
      keys.scope === "listener-only" &&
        plan.scope === keys.scope &&
        plan.release === keys.release,
      "listener-scope",
    );
  exact(plan, [
    ...(keys.scope ? ["scope"] : []),
    "operation",
    "id",
    "release",
    "policy",
    "target",
    "hosts",
    "expires",
    "rollback",
  ]);
  check(
    plan.operation === "listener.update" &&
      uuid(plan.id) &&
      digest(plan.release) &&
      digest(plan.policy) &&
      digest(plan.target) &&
      plan.rollback === "once" &&
      Number.isSafeInteger(plan.expires) &&
      plan.expires > now &&
      plan.expires <= now + 3600000 &&
      Array.isArray(plan.hosts) &&
      plan.hosts.length >= 2 &&
      plan.hosts[0].id === "coordinator" &&
      new Set(plan.hosts.map((h) => h.id)).size === plan.hosts.length,
    "invalid-listener-approval",
  );
  for (const h of plan.hosts) {
    exact(h, ["id", "cert", "session", "before", "version"]);
    check(
      /^[a-z][a-z0-9-]{1,31}$/.test(h.id) &&
        digest(h.cert) &&
        uuid(h.session) &&
        digest(h.before) &&
        semver(h.version),
    );
  }
  return plan;
}
export function verifyTransition(
  home,
  ticket,
  id,
  artifact,
  policy,
  now = Date.now(),
) {
  const keys = pinsAt(home),
    plan = verifyTicket(ticket, keys, now),
    target = verifyArtifact(artifact, keys.publisher, now);
  const window = maintenanceOpen(home, policy.release, now);
  const h = plan.hosts.find((h) => h.id === id);
  check(
    h &&
      plan.expires <= window.until &&
      plan.policy === hash(JSON.stringify(policy)) &&
      plan.release === policy.release &&
      target.digest === plan.target,
  );
  const before = installed(home, h.before);
  if (window.scope === "listener-only") routineTarget(before, target);
  check(
    before.version === h.version &&
      compatible(target, { ...h, digest: h.before, contract }) &&
      [h.before, plan.target].includes(current(home)),
  );
  return { plan, h, target };
}
