import fs from "node:fs";
import path from "node:path";
import { isIPv4 } from "node:net";
import { createHash, randomUUID, X509Certificate, verify } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
export const nodeVersion = (v) =>
  typeof v === "string" && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v);
// Image pins and managed MSI targets remain on the qualified stack.
export const supportedImage = (v) =>
  nodeVersion(v) &&
  /^22\.(1[6-9]|[2-9]\d|[1-9]\d{2})\.(0|[1-9]\d{0,2})$/.test(v);
export const supportedWindows = (v) =>
  supportedImage(v) ||
  (nodeVersion(v) &&
    /^24\.(1[2-9]|[2-9]\d|[1-9]\d{2})\.(0|[1-9]\d{0,2})$/.test(v));
export const version = "1.2.0",
  operations = ["host.inspect", "mesh.check"];
const originalWorkflows = [
  "mesh.report",
  "mesh.freeze",
  "mesh.rehearse",
  "mesh.initialize",
  "mesh.arm",
  "mesh.start",
  "mesh.assign",
  "mesh.begin",
  "mesh.audit",
  "mesh.probe",
  "mesh.admit",
  "mesh.resume",
];
// Read existing signed policies without adding authority to their allowlists.
export const workflows = [
  ...originalWorkflows,
  "mesh.prepare",
  "mesh.activate",
];
export const flight = { lab98: "10.0.0.98", lab182: "10.0.0.182" };
export const repos = [
  "fracto",
  ...[
    "admin-server",
    "ai-server",
    "asset-server",
    "data-server",
    "tiles-server",
    "ui",
  ].map((x) => "fracto-" + x),
];
export const scripts = [
  "managed_production.js",
  "managed_inference.js",
  "managed_recovery.js",
  "managed_controller_adapter.js",
  "managed_environment.js",
  "managed_failure_report.js",
  "managed_mounts.js",
  "inference_policy.js",
  "mesh_m3.mjs",
  "mesh_m3_launch.js",
  "prepare_mesh.mjs",
  "push_check.js",
  "production_release.js",
  "build_windows_image.js",
  "docker_build_context.js",
  "repository_inventory.js",
];
export const directory = import.meta.dirname;
export const hash = (data) => createHash("sha256").update(data).digest("hex");
export const pin = (pem) => hash(new X509Certificate(pem).raw);
export const digest = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
export const revision = (x) =>
  typeof x === "string" && /^[a-f0-9]{40}$/.test(x);
export const uuid = (x) =>
  typeof x === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    x,
  );
export function check(ok, reason = "invalid-request") {
  if (!ok) throw Error(reason);
}
export function exact(obj, keys) {
  check(
    obj &&
      Object.getPrototypeOf(obj) === Object.prototype &&
      same(Object.keys(obj).sort(), [...keys].sort()),
  );
}
export function address(ip) {
  check(
    typeof ip === "string" &&
      isIPv4(ip) &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.[1-9]$)/.test(ip),
    "private-ip-required",
  );
  return ip;
}
export function identity(id, ip) {
  check(
    typeof id === "string" &&
      /^[a-z][a-z0-9-]{1,31}$/.test(id) &&
      ![
        "operator",
        "observer",
        "server",
        "coordinator",
        "constructor",
        "prototype",
      ].includes(id),
  );
  address(ip);
  for (const [name, addr] of Object.entries(flight))
    check((name === id) === (ip === addr), "flight-identity-mismatch");
}
export const read = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
export function write(file, data) {
  const tmp = file + "." + randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(data) + "\n", {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
  fs.renameSync(tmp, file);
}
export function marker(commits) {
  exact(commits, repos);
  check(Object.values(commits).every(revision));
  return hash(JSON.stringify([...repos].sort().map((n) => [n, commits[n]])));
}
export function catalogCheck(c) {
  exact(c, [
    "version",
    "operations",
    "workflows",
    "commits",
    "release",
    "scripts",
  ]);
  check(
    c.version === version &&
      same(c.operations, operations) &&
      (same(c.workflows, workflows) || same(c.workflows, originalWorkflows)) &&
      marker(c.commits) === c.release,
    "wrong-catalog",
  );
  // The enrolled lab's signed catalog predates the Mesh v3-only checkout.
  // Its retired digest is metadata only. Never add it to the launcher list.
  const enrolled = c.scripts?.["qualify-mesh.mjs"] ===
    "8c18450e7573ed84fe14986173feb93aa09f8879c4b5b647e6305b6746d3eb4f";
  exact(c.scripts, enrolled ? ["qualify-mesh.mjs", ...scripts] : scripts);
  check(Object.values(c.scripts).every(digest));
  return c;
}
export function policy(home) {
  const { ca, signature, catalog, endpoint } = read(
    path.join(home, "policy.json"),
  );
  const cert = new X509Certificate(ca);
  check(
    cert.ca &&
      cert.validToDate > Date.now() &&
      cert.validFromDate <= Date.now() &&
      verify(
        "sha256",
        Buffer.from(JSON.stringify({ catalog, endpoint })),
        cert.publicKey,
        Buffer.from(signature, "base64"),
      ),
    "untrusted-policy",
  );
  address(endpoint.ip);
  check(
    Number.isInteger(endpoint.port) &&
      endpoint.port > 1024 &&
      endpoint.port <= 65535 &&
      endpoint.port !== 3000,
  );
  return { ca, endpoint, catalog: catalogCheck(catalog) };
}
export function jsonFile(home, name) {
  return read(path.join(home, name + ".json"));
}
export function tls(home, who) {
  const { ca } = policy(home);
  return {
    ca,
    key: fs.readFileSync(path.join(home, who + ".key")),
    cert: fs.readFileSync(path.join(home, who + ".crt")),
    minVersion: "TLSv1.3",
    rejectUnauthorized: true,
  };
}
export function bounded(file, bytes = 65536) {
  const stat = fs.lstatSync(file);
  check(stat.isFile() && stat.size <= bytes);
  return read(file);
}
export const codeHash = (file) =>
  hash(fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n"));
export function localPath(root, ...parts) {
  const file = path.resolve(root, ...parts);
  check(
    file.startsWith(path.resolve(root) + path.sep) &&
      fs.realpathSync.native(file) === file,
    "unsafe-path",
  );
  return file;
}

// The coordinator subscribes on its own SQLite connection. State and
// redacted audit events commit together in Journal.dispatch.
export const auditSinks = new WeakMap();
export function persistRun(db, table, run) {
  check(
    [
      "workflows",
      "node_runs",
      "listener_runs",
      "deployments",
      "reboots",
    ].includes(table),
  );
  const id = run.plan?.id ?? run.id;
  const changed = db
    .prepare(
      `INSERT INTO ${table}(id,body) VALUES(?,?)
     ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE body<>excluded.body`,
    )
    .run(id, JSON.stringify(run)).changes;
  if (changed) {
    const step = run.steps?.[run.index];
    const action = [
      run.plan?.operation ?? run.operation ?? "listener.update",
      run.ticket?.routine === true
        ? "routine"
        : run.ticket?.patch === true
          ? "patch"
          : undefined,
      run.state,
      run.stage,
      run.index,
      step?.phase ?? run.phase,
    ]
      .filter((v) => v != null)
      .join("/");
    auditSinks.get(db)?.(id, action);
  }
}
