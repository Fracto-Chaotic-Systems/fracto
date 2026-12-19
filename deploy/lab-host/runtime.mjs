import {
  createPublicKey,
  createPrivateKey,
  sign,
  verify,
  randomUUID,
} from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import path from "node:path";
import fs from "node:fs";
import {
  bounded,
  check,
  digest,
  exact,
  hash,
  marker,
  repos,
  uuid,
  version,
} from "./common.mjs";

export const helperVersion = "1.0.0";
export const nodeVersion = (v) =>
  typeof v === "string" && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v);
export const supported = (v) =>
  nodeVersion(v) && /^22\.(1[6-9]|[2-9]\d|\d{3})\.\d+$/.test(v);
const imageId = (x) => typeof x === "string" && /^sha256:[a-f0-9]{64}$/.test(x);
export const origins = Object.fromEntries(
  repos.map((n) => [n, "https://github.com/Fracto-Chaotic-Systems/" + n]),
);
export function pins(spec) {
  exact(spec, ["node", "build", "runtime", "msi", "agent", "helper"]);
  check(
    supported(spec.node) &&
      spec.agent === version &&
      spec.helper === helperVersion,
    "unsupported-runtime",
  );
  for (const [k, suffix] of [
    ["build", ""],
    ["runtime", "-slim"],
  ]) {
    const prefix = "node:" + spec.node + "-bookworm" + suffix + "@";
    check(
      typeof spec[k] === "string" &&
        spec[k].startsWith(prefix) &&
        imageId(spec[k].slice(prefix.length)),
      "unpinned-base",
    );
  }
  exact(spec.msi, ["arch", "sha256", "publisher"]);
  check(
    spec.msi.arch === "x64" &&
      digest(spec.msi.sha256) &&
      spec.msi.publisher === "OpenJS Foundation",
  );
  return spec;
}
export function seal(value, pem) {
  const key = createPrivateKey(pem);
  check(
    key.asymmetricKeyType === "rsa" &&
      key.asymmetricKeyDetails.modulusLength === 3072,
  );
  const bytes = Buffer.from(JSON.stringify(value));
  return {
    body: bytes.toString("base64"),
    signature: sign("sha256", bytes, key).toString("base64"),
  };
}
export function unseal(packet, jwk) {
  exact(packet, ["body", "signature"]);
  exact(jwk, ["kty", "n", "e"]);
  check(
    jwk.kty === "RSA" &&
      jwk.e === "AQAB" &&
      typeof packet.body === "string" &&
      packet.body.length < 48000 &&
      typeof packet.signature === "string",
  );
  const key = createPublicKey({ key: jwk, format: "jwk" }),
    bytes = Buffer.from(packet.body, "base64");
  check(
    bytes.toString("base64") === packet.body &&
      key.asymmetricKeyDetails.modulusLength === 3072 &&
      verify("sha256", bytes, key, Buffer.from(packet.signature, "base64")),
    "invalid-signature",
  );
  const value = JSON.parse(bytes);
  check(JSON.stringify(value) === bytes.toString());
  return value;
}
export const manifestId = (packet) => hash(Buffer.from(packet.body, "base64"));
export function dispatchPermit(
  { ticket, action },
  host,
  session,
  key,
  now = Date.now(),
) {
  const { id, expires } = JSON.parse(
    Buffer.from(ticket.approval.body, "base64"),
  );
  const phase = { stage: "stage", handoff: "apply", ack: "ack" }[action];
  check(uuid(id) && uuid(session) && phase);
  return seal(
    {
      kind: "fracto.runtime.phase.v1",
      host,
      session,
      id,
      phase,
      approval: manifestId(ticket.approval),
      expires: Math.min(now + 240000, expires),
    },
    key,
  );
}
export function releaseEvent(
  commits,
  spec,
  key,
  gate = process.versions.node,
  issued = Date.now(),
) {
  const release = marker(commits);
  check(pins(spec).node === gate, "gate-node-mismatch");
  return seal(
    {
      kind: "fracto.release.v1",
      release,
      commits,
      origins,
      tag: "refs/tags/fracto-checked/" + release,
      issued,
      gate,
      spec,
    },
    key,
  );
}
export function verifiedEvent(packet, publisher, commits, now = Date.now()) {
  const e = unseal(packet, publisher);
  exact(e, [
    "kind",
    "release",
    "commits",
    "origins",
    "tag",
    "issued",
    "gate",
    "spec",
  ]);
  check(
    e.kind === "fracto.release.v1" &&
      e.release === marker(commits) &&
      same(e.commits, commits) &&
      same(e.origins, origins) &&
      e.tag === "refs/tags/fracto-checked/" + e.release &&
      Number.isSafeInteger(e.issued) &&
      e.issued > 0 &&
      e.issued <= now + 60000 &&
      pins(e.spec).node === e.gate,
    "wrong-release",
  );
  return e;
}
export const runtimeHome = () =>
  path.join(process.env.ProgramData || "/var/empty", "FractoRuntime");
export function trust(home, release, now) {
  const t = bounded(path.join(home, "runtime-trust.json"), 8192);
  check(
    t.release === release &&
      t.freeze === false &&
      Number.isSafeInteger(t.until) &&
      t.until > now &&
      !fs.existsSync(path.join(home, "HOLD")) &&
      !fs.existsSync(path.join(home, "maintenance.json")) &&
      t.publisher.n !== t.approver.n,
    "runtime-held",
  );
  return t;
}
export function inventory() {
  return {
    agentNode: null,
    windowsNode: null,
    imageNode: null,
    record: null,
    running: null,
    manifest: null,
    helper: null,
    hold: true,
    session: null,
  };
}
export function validateInventory(x) {
  exact(x, Object.keys(inventory()));
  for (const k of ["agentNode", "windowsNode", "imageNode", "helper"])
    check(x[k] === null || nodeVersion(x[k]));
  for (const k of ["record", "running"]) check(x[k] === null || imageId(x[k]));
  check(
    (x.manifest === null || digest(x.manifest)) &&
      typeof x.hold === "boolean" &&
      (x.session === null || uuid(x.session)),
  );
}
export const needsUpgrade = (current, target) =>
  supported(current) &&
  supported(target) &&
  current.localeCompare(target, "en", { numeric: true }) < 0;
export function inventoryIssues(x, target, id) {
  validateInventory(x);
  const issues = [];
  if (x.hold) issues.push("freeze-or-work-active");
  if (!x.session || !supported(x.agentNode) || x.agentNode !== x.windowsNode)
    issues.push("unsupported-agent-or-path");
  if (
    !x.record ||
    x.record !== x.running ||
    x.imageNode !== target.node ||
    x.manifest !== id
  )
    issues.push("release-or-image-mismatch");
  if (x.helper !== target.helper) issues.push("missing-or-incompatible-helper");
  return issues;
}
export function validateApproval(ticket, t, commits, now) {
  const patch = ticket.patch === true;
  exact(ticket, ["event", "approval", ...(patch ? ["patch"] : [])]);
  const event = verifiedEvent(ticket.event, t.publisher, commits, now);
  if (patch || Object.hasOwn(t, "patchApprover"))
    check(
      t.patchApprover?.n &&
        t.dispatch?.n &&
        ![t.approver.n, t.publisher.n, t.dispatch.n].includes(
          t.patchApprover.n,
        ),
      "separate-patch-key-required",
    );
  const p = unseal(ticket.approval, patch ? t.patchApprover : t.approver);
  exact(p, [
    "operation",
    "id",
    "release",
    "manifest",
    "expires",
    "hosts",
    "rollback",
    "inspection",
  ]);
  check(
    uuid(p.inspection) &&
      t.release === event.release &&
      t.freeze === false &&
      t.publisher.n !== t.approver.n,
  );
  check(
    p.operation === "runtime.update" &&
      uuid(p.id) &&
      p.release === event.release &&
      p.manifest === manifestId(ticket.event) &&
      p.rollback === true &&
      Number.isSafeInteger(p.expires) &&
      p.expires > now &&
      p.expires <= Math.min(t.until, now + 86400000) &&
      Array.isArray(p.hosts) &&
      p.hosts.length > 0 &&
      p.hosts.length <= 32,
  );
  for (const h of p.hosts) {
    exact(h, ["host", "cert", "session", "before", "image"]);
    check(
      typeof h.host === "string" &&
        /^[a-z][a-z0-9-]{1,31}$/.test(h.host) &&
        digest(h.cert) &&
        uuid(h.session) &&
        supported(h.before) &&
        imageId(h.image),
    );
  }
  check(new Set(p.hosts.map((h) => h.host)).size === p.hosts.length);
  if (patch) {
    const target = event.spec.node;
    const changes = p.hosts.filter((h) => needsUpgrade(h.before, target));
    check(
      changes.length &&
        changes.every(
          (h) =>
            h.before.split(".").slice(0, 2).join(".") ===
            target.split(".").slice(0, 2).join("."),
        ),
      "patch-only",
    );
  }
  return { plan: p, event };
}
export function makePlan(packet, release, hosts, until, now) {
  return {
    operation: "runtime.update",
    id: randomUUID(),
    release,
    manifest: manifestId(packet),
    expires: Math.min(until, now + 3600000),
    hosts,
    rollback: true,
  };
}
