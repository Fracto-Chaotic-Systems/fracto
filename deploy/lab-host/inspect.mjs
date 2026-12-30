import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import {
  check,
  uuid,
  localPath,
  codeHash,
  hash,
  scripts,
  repos,
  revision,
  bounded,
  digest,
  marker,
  operations,
  flight,
  policy,
  jsonFile,
} from "./common.mjs";
import { drift, validate, roots } from "./jobs.mjs";
import { cleanInputs, cleanRelease } from "./workflow.mjs";
import { activeApplication } from "./release.mjs";
import {
  inventory,
  nodeVersion,
  runtimeHome,
  supportedImage,
  supportedWindows,
  trust,
} from "./runtime.mjs";

export function empty(reason = "worker-failed") {
  const unknown = () => Object.fromEntries(repos.map((n) => [n, null]));
  return {
    reason,
    local: unknown(),
    remote: unknown(),
    running: unknown(),
    clean: "unknown",
    deployment: "unknown",
    image: "unknown",
    engine: "unknown",
    ready: "unknown",
    git: "unknown",
    context: "unknown",
    mode: "unknown",
    marker: "unknown",
    backup: "not-configured",
    mesh: null,
    runtime: inventory(),
  };
}
export function matchesImageNode(env, version) {
  const entries = env.filter((s) => s.startsWith("NODE_VERSION="));
  const image = entries[0]?.slice(13);
  return (
    entries.length === 1 &&
    supportedImage(image) &&
    (version === undefined
      ? supportedWindows(process.versions.node)
      : image === version)
  );
}
function command(bin, args, cwd, timeout = 12000) {
  return execFileSync(bin, args, {
    cwd,
    timeout,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1048576,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function git(dir, ...args) {
  return command(
    "git",
    ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", dir, ...args],
    dir,
    args[0] === "status" || args[0] === "ls-remote" ? 30000 : 12000,
  );
}
export function tree(root, catalog) {
  verifyScripts(root, catalog, false);
}
export function approvedInspectionScript(name, actual, expected) {
  return (
    actual === expected ||
    (name === "push_check.js" &&
      actual ===
        "6eb535568f8820c8afdb90bdab6fa906c482e0663c206fc119f14cfceea136aa" &&
      expected ===
        "85c054f886b86462b75840299b646287573ab31e9a055f68ae5e397edb0e0145")
  );
}
function verifyScripts(root, catalog, diagnostic) {
  for (const name of scripts) {
    const actual = codeHash(localPath(root, "scripts", name));
    const expected = catalog.scripts[name];
    check(
      diagnostic
        ? approvedInspectionScript(name, actual, expected)
        : actual === expected,
      "unapproved-script",
    );
  }
}
export function repositories(r, root, catalog) {
  r.clean = r.deployment = r.git = "ok";
  for (const name of repos) {
    try {
      const dir = name === "fracto" ? root : localPath(root, "servers", name);
      const g = (...args) => git(dir, ...args);
      check(fs.lstatSync(localPath(dir, ".git")).isDirectory());
      const head = g("rev-parse", "HEAD");
      if (revision(head)) r.local[name] = head;
      if (
        g("branch", "--show-current") !== "main" ||
        g("rev-parse", "--abbrev-ref", "@{upstream}") !== "origin/main" ||
        g("status", "--porcelain", "--untracked-files=normal")
      )
        r.clean = "mismatch";
      const origin = "https://github.com/Fracto-Chaotic-Systems/" + name;
      check(
        [origin, origin + ".git"].some(
          (x) =>
            x.toLowerCase() === g("remote", "get-url", "origin").toLowerCase(),
        ),
      );
      const marker = "refs/tags/fracto-checked/" + catalog.release;
      const lines = g(
        "ls-remote",
        "--refs",
        "origin",
        "refs/heads/main",
        ...(name === "fracto" ? [marker] : []),
      );
      const refs = new Map(
        lines.split(/\r?\n/).map((line) => line.split("\t").reverse()),
      );
      if (revision(refs.get("refs/heads/main")))
        r.remote[name] = refs.get("refs/heads/main");
      if (name === "fracto")
        r.marker =
          refs.get(marker) === catalog.commits.fracto ? "ok" : "mismatch";
      try {
        check(
          g("config", "--get", "pull.ff") === "only" &&
            g("config", "--get", "merge.ff") === "only" &&
            g("config", "--get", "push.default") === "nothing" &&
            fs
              .readFileSync(
                localPath(dir, ".git", "hooks", "reference-transaction"),
                "utf8",
              )
              .includes("# Fracto deployment-only main"),
        );
      } catch {
        r.deployment = "mismatch";
      }
    } catch {
      r.git = "unavailable";
    }
  }
}
// Only the local reporting CLI can supply a trusted Git checkout. Never run Git
// from the coordinator's request handler or accept an agent's classification.
function managementDiff(root, from, to) {
  const run = (...args) => git(root, "--no-replace-objects", ...args);
  run("merge-base", "--is-ancestor", from, to);
  const names = run(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--raw",
    "--no-abbrev",
    "-z",
    from,
    to,
    "--",
  );
  if (!names) return true;
  const fields = names.split("\0");
  check(fields.pop() === "" && fields.length % 2 === 0);
  return fields.every((name, index) => {
    if (index % 2 === 0)
      return /^:(000000|100644|100755) (000000|100644|100755) /.test(name);
    if (
      /^deploy\/lab-host\/[^/]+\.(mjs|md|ps1)$/.test(name) ||
      /^test\/(lab_[a-z_]+\.test\.js|fixtures\/lab_[a-z_]+\.ps1)$/.test(name) ||
      [
        "docs/lab-host-automation-plan.md",
        "docs/mesh-correction-plan.md",
        "docs/mesh-m3-lab.md",
        "deploy/RELEASE.md",
        "test/production_release.test.js",
        "scripts/push_repositories.js",
      ].includes(name)
    )
      return true;
    // push_check.js is also imported by M3. Recognize only the reviewed
    // publisher environment cleanup, never arbitrary changes to that file.
    if (name !== "scripts/push_check.js") return false;
    const [, , before, after, status] = fields[index - 1].split(" ");
    return (
      status === "M" &&
      before === "4cf78e9496bb558e7879b1dc99a9289c9531d9e8" &&
      after === "726f2141600c75bd9f0ca621592cbf62edbc498d"
    );
  });
}

function readCheckedRefs(root, refs) {
  check(
    /^https:\/\/github\.com\/Fracto-Chaotic-Systems\/fracto(\.git)?$/i.test(
      git(root, "remote", "get-url", "origin"),
    ),
  );
  return git(root, "ls-remote", "--refs", "origin", "refs/heads/main", ...refs);
}

// Pin the reviewed 2c26f224 checkout, including the old host-side M3 script.
// These pins are part of the signed listener. No inputs from a plan select code.
export function cleanScripts(root, flightProduction = false) {
  if (flightProduction === "v3" && fs.existsSync(path.join(root,"scripts","managed_handoff.js"))) {
    const files = [...scripts,"managed_handoff.js"];
    check(hash(JSON.stringify(files.map(n=>[n,codeHash(localPath(root,"scripts",n))]))) ===
      "2edcd5a14711f3dd63264c45117413c99727c49c259a96cd9c3c83a511400d95","unreviewed-mesh-scripts");
    return;
  }
  const sum = hash(
    JSON.stringify(
      scripts.map((n) => [n, codeHash(localPath(root, "scripts", n))]),
    ),
  );
  if (
    flightProduction &&
    sum === "ba82dcf10b5d57fd5b4aa896c43696d804434dd3f5f655cc4c874218ebc268b9"
  )
    return;
  check(
    flightProduction !== "v3" &&
      sum ===
        (flightProduction
          ? "3adb737784b637393099395b9c0d7406d1b7610afe5b6551c6889ce6f6a24201"
          : "da5979baddb342a03693c7afdaeeb1e31553eb9d2f165fcf01aaa27e427ba456"),
    "unreviewed-mesh-scripts",
  );
}
export function cleanRevisions(r, catalog, tools) {
  check(
    tools.enrollment === catalog.release &&
      marker(r.local) === cleanRelease &&
      marker(r.remote) === tools.tools &&
      r.remote.fracto === tools.source &&
      repos.every(
        (n) =>
          n === "fracto" ||
          (r.local[n] === r.remote[n] && r.local[n] === catalog.commits[n]),
      ) &&
      ["git", "deployment", "marker", "clean"].every((k) => r[k] === "ok"),
    "unreviewed-application-pair",
  );
}
export function cleanCheckout(root, r, catalog, tools) {
  cleanRevisions(r, catalog, tools);
  check(
    checkedSets(r.local, catalog.commits, r.remote, (refs) =>
      readCheckedRefs(root, refs),
    ),
    "missing-release-marker",
  );
  cleanScripts(root);
}
export function cleanReadiness(report, catalog, tools, now = Date.now()) {
  // Keep the original drift verdict. Only this dedicated proof recognizes
  // the exact application and signed tools pair, never a management-only diff.
  for (const { result: r } of report.hosts) {
    cleanRevisions(r, catalog, tools);
    check(
      same(r.local, r.running) && r.runtime.imageNode === "22.24.0",
      "unverified-application",
    );
  }
  const proof = readinessSummary(
    report,
    catalog,
    (local, enrolled, remote) =>
      marker(local) === cleanRelease &&
      marker(enrolled) === tools.enrollment &&
      marker(remote) === tools.tools,
    now,
  );
  check(
    proof.classification === "management-only" && proof.ok,
    "mesh-inputs-not-ready",
  );
  return {
    ...proof,
    classification: "mesh-only",
    inputs: cleanInputs(
      Object.fromEntries(
        proof.hosts.map((h) => [h.id, { ...h, required: h.space.required }]),
      ),
    ),
    release: cleanRelease,
    tools,
    binding: hash(JSON.stringify([cleanRelease, tools, proof.binding])),
  };
}
export function checkedManagementOnly(
  root,
  deployed,
  expected,
  remote,
  readRefs = readCheckedRefs,
) {
  return checkedSets(
    deployed,
    expected,
    remote,
    (refs) => readRefs(root, refs),
    () =>
      managementDiff(root, deployed.fracto, remote.fracto) &&
      managementDiff(root, expected.fracto, remote.fracto),
  );
}
function checkedSets(
  deployed,
  expected,
  remote,
  readRefs,
  verifyHistory = () => true,
) {
  const sets = [deployed, expected, remote];
  const refs = sets.map((set) => "refs/tags/fracto-checked/" + marker(set));
  if (
    !sets.every((set) =>
      repos.every((n) => n === "fracto" || set[n] === expected[n]),
    )
  )
    return false;
  if (!verifyHistory()) return false;
  const listing = readRefs([...new Set(refs)]);
  const tips = new Map(
    listing.split(/\r?\n/).map((line) => line.split("\t").reverse()),
  );
  return (
    tips.get("refs/heads/main") === remote.fracto &&
    refs.every((ref, i) => tips.get(ref) === sets[i].fracto)
  );
}

export function inspectionSummary(report, catalog, verify) {
  check(
    (report.operation === "host.inspect" ||
      (report.operation === "mesh.check" &&
        report.group === "flight" &&
        report.release === catalog.release &&
        same(
          report.hosts.map((h) => h.id).sort(),
          Object.keys(flight).sort(),
        ))) &&
      report.done &&
      report.applicationRelease === catalog.release,
    "inspection-required",
  );
  const first = report.hosts[0]?.result;
  const aligned =
    first &&
    report.hosts.every(
      ({ result: r }) =>
        r &&
        r.clean === "ok" &&
        r.git === "ok" &&
        r.marker === "ok" &&
        same(r.local, r.running) &&
        same(r.local, first.local) &&
        same(r.remote, first.remote),
    );
  let classification = "unverified";
  if (aligned) {
    if (
      same(first.local, catalog.commits) &&
      same(first.remote, catalog.commits)
    )
      classification = "exact";
    else
      try {
        if (verify(first.local, catalog.commits, first.remote))
          classification = "management-only";
      } catch {
        /* Missing history, refs or network access retain strict drift. */
      }
  }
  const hosts = report.hosts.map((h) => {
    const warnings = [],
      issues = [];
    for (const issue of h.issues) {
      if (
        classification === "management-only" &&
        issue.name === "fracto" &&
        ["local", "running", "remote"].includes(issue.kind)
      )
        warnings.push(issue);
      else issues.push(issue);
    }
    return {
      ...h,
      issues,
      warnings,
      strictState: h.state,
      state:
        h.state === "blocked" && warnings.length && !issues.length
          ? "succeeded"
          : h.state,
    };
  });
  const issues = [...report.issues];
  if (report.operation === "mesh.check") {
    const [a, b] = hosts.map((h) => h.result?.mesh);
    if (
      !a ||
      !b ||
      !same(a.codes, b.codes) ||
      a.windows !== b.windows ||
      hosts.some((h) =>
        drift(h.result, catalog, "mesh.check").some((x) => x.name !== "fracto"),
      )
    ) {
      if (!issues.length) issues.push("mesh-verification-failed");
    }
  }
  if (
    first &&
    report.hosts.some(
      (h) =>
        h.result &&
        (!same(h.result.local, first.local) ||
          !same(h.result.running, first.running) ||
          !same(h.result.remote, first.remote)),
    )
  )
    issues.push("group-revision-mismatch");
  const ok = !issues.length && hosts.every((h) => h.state === "succeeded");
  const evidence =
    report.operation === "mesh.check"
      ? {
          ...report.evidence,
          matchingFrozenWindows:
            ok &&
            hosts.every(
              ({ result: { mesh: m } }) =>
                m.paused &&
                m.freeze === "ok" &&
                digest(m.windows) &&
                m.windows === first.mesh.windows,
            ),
        }
      : undefined;
  return {
    ...report,
    ...(evidence ? { evidence } : {}),
    hosts,
    issues,
    classification,
    strictOk: report.ok,
    ok,
  };
}

export async function api(port, route, ip, body, headers = {}, timeout = 5000) {
  const response = await fetch("http://127.0.0.1:" + port + "/" + route, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      Origin: "http://" + ip + ":3000",
      ...headers,
      // Synchronous Docker checks can outlast the server idle timeout.
      Connection: "close",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  if (route === "mesh-work/probe" && response.status === 422) {
    const { error } = await response.json();
    if (/^invalid-source-[01][0-3]{3,33}$/.test(error)) throw Error(error);
  }
  check(response.ok);
  return response.json();
}
export async function sharing(ip, current = false, get = api) {
  try {
    const { peers } = await get(3005, "mesh-sync/peers", ip);
    check(Array.isArray(peers) && peers.length <= 64);
    if (current)
      check(
        peers.includes(
          "http://" + Object.values(flight).find((x) => x !== ip) + ":3000",
        ),
      );
    for (const server_url of peers) {
      const { settings, stats } = await get(3005, "mesh-sharing/status", ip, {
        server_url,
      });
      if (
        settings.enabled !== false ||
        (current
          ? ["active"]
          : ["pending", "active", "retrying", "conflicts"]
        ).some((k) => stats[k] !== 0)
      )
        return "mismatch";
    }
    return "ok";
  } catch {
    return "unavailable";
  }
}

// Serialized into a fixed docker exec in the already verified running image.
// Never call the numerical tile endpoint, initialize a store or download data.
export async function cachedLevel3(
  base = "/var/lib/fracto",
  getIndex,
  stopped = false,
  leasesOnly = false,
) {
  const fs = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const { gunzipSync } = await import("node:zlib");
  const { DatabaseSync } = await import("node:sqlite");
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const dir = base + "/tiles",
    index = base + "/index";
  const roots = Array.from({ length: 32 }, (_, n) =>
    n.toString(4).padStart(3, "0"),
  );
  const result = {
    codes: [],
    cold: [],
    invalid: [],
    windows: null,
    generator: null,
    source: null,
    free: null,
    issues: [],
  };
  const issue = (code) => {
    if (!result.issues.includes(code)) result.issues.push(code);
  };
  const leases = () => {
    if (stopped) return; // Exclusive offline volume check replaces the live WAL probe.
    try {
      const file = dir + "/meshes/inventory.sqlite";
      if (!fs.lstatSync(file).isFile()) throw Error();
      // SQLite can create missing WAL sidecars even on a read-only connection.
      const header = Buffer.alloc(20);
      const fd = fs.openSync(file, "r");
      try {
        if (fs.readSync(fd, header) !== header.length) throw Error();
      } finally {
        fs.closeSync(fd);
      }
      if (
        header[18] === 2 &&
        !["-wal", "-shm"].every((s) => fs.lstatSync(file + s).isFile())
      )
        throw Error();
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        if (
          db
            .prepare(
              "SELECT 1 FROM mesh_outbox WHERE lease IS NOT NULL AND due > ? LIMIT 1",
            )
            .get(Date.now())
        )
          issue("active-lease");
      } finally {
        db.close();
      }
    } catch {
      issue("leases-unverified");
    }
  };
  if (leasesOnly) {
    leases();
    return result.issues;
  }
  const snapshot = async () => {
    if (fs.existsSync(index + "/REFRESH.lock")) throw Error();
    const generation = fs.readFileSync(index + "/CURRENT", "utf8").trim();
    if (
      !/^[a-zA-Z0-9_-][\w.-]*$/.test(generation) ||
      !fs.existsSync(index + "/generations/" + generation + "/COMPLETE")
    )
      throw Error();
    if (!getIndex) {
      const { validate_tile_index_cache } =
        await import("@fracto/sdk/FractoTileIndexCache.js");
      getIndex = async () => {
        const response = await fetch(
          "http://127.0.0.1:3004/tile_availability?short_codes=" +
            roots.join(","),
          { redirect: "error", signal: AbortSignal.timeout(5000) },
        );
        if (!response.ok) throw Error();
        const data = await response.json();
        const id = JSON.parse(data.source_id);
        if (
          id.source_generation !== "remote-default" ||
          id.source_mode !== "remote-cache" ||
          id.index_fingerprint !==
            validate_tile_index_cache().metadata.fingerprint
        )
          throw Error();
        return data;
      };
    }
    const { source_id, availability } = await getIndex();
    if (!source_id || !roots.every((c) => typeof availability[c] === "boolean"))
      throw Error();
    const codes = roots.filter((c) => availability[c]);
    return {
      codes,
      ...(stopped ? { generation } : {}),
      source: sha(JSON.stringify([generation, source_id, codes])),
    };
  };
  const stamp = (file) => {
    const s = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (!s) return null;
    if (!s.isFile() || s.size > 16777216n) throw Error();
    return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
  };
  leases();
  try {
    Object.assign(result, await snapshot());
    const { codes } = result;
    if (!codes.length) issue("empty-coverage");
    const stamps = new Map();
    try {
      const { create_window_reader_v3 } =
        await import("@fracto/sdk/terrain/Window.js");
      const { validate_tile_data } =
        await import("@fracto/sdk/FractoTileGeometry.js");
      const { encode_window_mesh } =
        await import("@fracto/sdk/terrain/Cache.js");
      const { TERRAIN_MESH_PROFILE_V3: profile } =
        await import("@fracto/sdk/terrain/Profile.js");
      if (
        profile.version !== 3 ||
        profile.boundary_policy !== "neighbor-halo-v1" ||
        profile.palette !== "corner-blend-5x5-v1" ||
        typeof encode_window_mesh !== "function"
      )
        throw Error();
      const tiles = new Map();
      const reader = create_window_reader_v3({
        source_generation: "remote-default",
        capacity: 32,
        has: (c) => codes.includes(c),
        read_tile: (c) => {
          const tile = tiles.get(c);
          tiles.delete(c);
          return tile;
        },
      });
      const load = (c) => {
        if (!codes.includes(c)) throw Error();
        const file = dir + "/" + c + ".gz";
        const bytes = fs.readFileSync(file);
        const tile = JSON.parse(
          gunzipSync(bytes, { maxOutputLength: 16777216 }),
        );
        validate_tile_data(tile);
        return tile;
      };
      for (const c of codes) {
        const file = dir + "/" + c + ".gz";
        try {
          const before = stamp(file);
          stamps.set(file, before);
          if (!before) result.cold.push(c);
          else tiles.set(c, load(c));
        } catch {
          result.invalid.push(c);
        }
      }
      if (codes.length && !result.cold.length && !result.invalid.length) {
        const windows = createHash("sha256");
        for (const c of codes) {
          let window;
          try {
            window = await reader(c);
          } catch {
            result.invalid.push(c);
            break;
          }
          windows.update(c + " " + window.metadata.window_sha256 + "\n");
          if (!result.generator)
            result.generator = sha(encode_window_mesh(window).compressed);
        }
        if (!result.invalid.length) result.windows = windows.digest("hex");
      }
    } catch {
      issue("v3-generator-unavailable");
    }
    if (
      result.source !== (await snapshot()).source ||
      [...stamps].some(([file, before]) => stamp(file) !== before)
    )
      issue("source-changed");
  } catch {
    issue("index-unverified");
  }
  leases();
  try {
    const { bavail, bsize } = fs.statfsSync(dir);
    result.free = bavail * bsize;
  } catch {
    issue("space-unverified");
  }
  return result;
}

export async function collectCurrent(
  mesh,
  info,
  live,
  probe,
  unchanged,
  get = api,
) {
  const issues = new Set();
  const guard = async () => {
    if ((await sharing(info.host, true, get)) !== "ok")
      issues.add("sharing-active-or-unknown");
    try {
      const { local } = await get(3005, "mesh-levels/status", info.host, {});
      check(
        local.boot_id &&
          [local.pending, local.membership_pending, local.busy].every(
            (x) => typeof x === "boolean",
          ),
      );
      if (local.busy || local.hold || local.pending || local.membership_pending)
        issues.add("writer-active");
      return [local.boot_id, local.revision, local.membership_revision];
    } catch {
      issues.add("writer-unverified");
      return null;
    }
  };
  const before = await guard();
  const { codes, ...current } = await probe();
  if (!same(codes, mesh.codes)) issues.add("coverage-changed");
  if (
    !same(before, await guard()) ||
    !(await unchanged()) ||
    live.paused !== mesh.paused
  )
    issues.add("live-changed");
  current.reserve = Math.max(2 ** 30, info.minimum);
  current.state = hash(JSON.stringify([info.id, live, before]));
  current.issues.push(...issues);
  return current;
}

// A separate verdict for a fresh start. The migration journal stays strict.
export function readinessSummary(report, catalog, verify, now = Date.now()) {
  check(
    report.operation === "mesh.check" && uuid(report.id),
    "paired-inspection-required",
  );
  const summary = inspectionSummary(report, catalog, verify);
  const issues = report.issues.filter((x) => x !== "freeze-windows-mismatch");
  if (summary.classification === "unverified")
    issues.push("incompatible-revisions");
  if (
    !Number.isSafeInteger(report.created) ||
    report.expires !== report.created + 300000 ||
    now < report.created ||
    now >= report.expires
  )
    issues.push("stale-run");
  const hosts = summary.hosts
    .map((h) => {
      const r = h.result,
        m = r?.mesh,
        c = m?.current;
      const failures = new Set(
        h.issues.filter(
          (i) =>
            !["freeze-evidence-invalid", "sharing-not-confirmed-off"].includes(
              i,
            ),
        ),
      );
      if (
        !["blocked", "succeeded"].includes(h.strictState) ||
        !(
          report.created <= h.started &&
          h.started <= h.finished &&
          h.finished <= now
        )
      )
        failures.add("incomplete-inspection");
      if (r) {
        validate(r);
        for (const i of drift(r, catalog, "host.inspect")) {
          if (
            summary.classification === "management-only" &&
            i.name === "fracto"
          )
            continue;
          if (!h.issues.some((v) => same(v, i))) failures.add(i);
        }
        if (
          !r.runtime.session ||
          !r.runtime.running ||
          r.runtime.running !== r.runtime.record ||
          !r.runtime.imageNode
        )
          failures.add("unverified-runtime");
      }
      if (!m?.paused) failures.add("discovery-not-paused");
      if (!m?.idle) failures.add("writer-active-or-unknown");
      if (!m?.codes.length) failures.add("empty-or-unknown-coverage");
      let space = null;
      if (!c) failures.add("current-evidence-unavailable");
      else {
        for (const i of c.issues) failures.add(i);
        if (c.cold.length) failures.add("warming-required");
        if (c.invalid.length) failures.add("invalid-input");
        if (!c.windows || !c.source || !c.generator)
          failures.add("unverified-windows-or-generator");
        const candidate = h.id === "lab98" ? m.codes.length * 1250000 : 0;
        const growth = c.cold.length * 2 ** 24,
          temporary = 2 ** 31;
        const required = candidate + growth + temporary + c.reserve;
        space = {
          candidate,
          growth,
          temporary,
          reserve: c.reserve,
          required,
          free: c.free,
        };
        if (
          !Number.isSafeInteger(required) ||
          c.free === null ||
          c.free < required
        )
          failures.add("insufficient-space-or-unknown");
      }
      return {
        id: h.id,
        ip: flight[h.id],
        survey: m?.survey ?? "unknown",
        codes: m?.codes ?? null,
        reason: r?.reason,
        imageFailure: r?.imageFailure,
        missingRoots: m
          ? roots.filter((code) => !m.codes.includes(code))
          : null,
        paused: m?.paused,
        idle: m?.idle,
        windows: c?.windows,
        generator: c?.generator,
        source: c?.source,
        cold: c?.cold,
        invalid: c?.invalid,
        space,
        image: r?.runtime.running,
        issues: [...failures],
        warnings: h.warnings,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  const [a, b] = hosts;
  if (!same(a.codes, b.codes)) issues.push("coverage-mismatch");
  if (a.windows !== b.windows) issues.push("current-windows-mismatch");
  if (a.generator !== b.generator) issues.push("generator-proof-mismatch");
  const ok = !issues.length && hosts.every((h) => !h.issues.length);
  const level = 3;
  const binding = ok
    ? hash(
        JSON.stringify([
          level,
          catalog.release,
          hosts.map((h) => {
            const r = report.hosts.find((x) => x.id === h.id).result;
            return [
              h.id,
              h.ip,
              r.runtime.session,
              h.image,
              marker(r.running),
              marker(r.remote),
              r.mesh.current.state,
              h.codes,
              h.source,
              h.windows,
              h.generator,
              h.space.reserve,
            ];
          }),
        ]),
      )
    : null;
  return {
    operation: "mesh.readiness",
    id: report.id,
    level,
    release: catalog.release,
    created: report.created,
    expires: report.expires,
    classification: summary.classification,
    strictOk: report.ok,
    issues,
    hosts,
    binding,
    done: true,
    ok,
  };
}

export function recheckReadiness(
  previous,
  report,
  catalog,
  verify,
  now = Date.now(),
) {
  const current = readinessSummary(report, catalog, verify, now);
  check(
    previous.ok &&
      current.ok &&
      previous.id !== current.id &&
      previous.created < current.created &&
      previous.binding === current.binding,
    "repeat-readiness",
  );
  return current;
}

const surveyName = /^m3-[A-Za-z0-9_-]{1,128}$/;
const metadataLimit = 4 * 1024 * 1024;
const auditLimit = 256 * 1024 * 1024;

function surveyDirectory(root, name) {
  check(typeof name === "string" && surveyName.test(name));
  const tmp = localPath(root, "tmp");
  const dir = localPath(tmp, name);
  check(fs.lstatSync(dir).isDirectory());
  return dir;
}
function metadata(dir, name) {
  return bounded(localPath(dir, name + ".json"), metadataLimit);
}
function verifyMetadata(report, sources, m, info, live, tools) {
  check(
    report.schema === 1 &&
      same(report.info, info) &&
      same(report.before, report.after) &&
      same(sources.frozen, report.before) &&
      same(report.before, live) &&
      live.paused === true &&
      same(sources.codes, m.codes) &&
      digest(sources.windows) &&
      digest(report.audit_sha256) &&
      tools.qualified(report.qualification, info) &&
      report.issues.every((x) => x === "unsettled outbox") &&
      !report.state.outbox.some((o) => o.leases),
  );
}

// Workflow callers still require the operator's explicit selection.
export async function evidence(root, survey, m, info, live, tools) {
  const dir = surveyDirectory(root, survey);
  const report = metadata(dir, "survey"),
    sources = metadata(dir, "sources");
  verifyMetadata(report, sources, m, info, live, tools);
  check(
    report.audit_sha256 ===
      (await tools.hashFile(localPath(dir, "audit.json"))),
  );
  return sources.windows;
}

// Only enumerate immediate children. M3 writes sources.json last, so an
// interrupted survey without that file cannot compete with a finished freeze.
function candidates(root) {
  if (!fs.lstatSync(path.join(root, "tmp"), { throwIfNoEntry: false }))
    return [];
  const tmp = localPath(root, "tmp");
  check(fs.lstatSync(tmp).isDirectory());
  const scan = fs.opendirSync(tmp);
  const names = [];
  try {
    let count = 0,
      entry;
    while ((entry = scan.readSync())) {
      check(++count <= 8192, "survey-limit");
      if (!surveyName.test(entry.name)) continue;
      check(!entry.isSymbolicLink());
      if (!entry.isDirectory()) continue;
      check(names.length < 64, "survey-limit");
      names.push(entry.name);
    }
  } finally {
    scan.closeSync();
  }
  return names.sort();
}
function selectSurvey(root, configured, info, live) {
  check(configured == null || typeof configured === "string");
  let match,
    stale = false,
    remaining = 16 * 1024 * 1024;
  for (const name of configured ? [configured] : candidates(root)) {
    const dir = surveyDirectory(root, name);
    const proof = fs.lstatSync(path.join(dir, "sources.json"), {
      throwIfNoEntry: false,
    });
    if (!proof && !configured) continue;
    check(proof?.isFile());
    const file = localPath(dir, "survey.json");
    remaining -= fs.lstatSync(file).size;
    check(remaining >= 0, "survey-limit");
    const report = bounded(file, metadataLimit);
    check(report.schema === 1 && report.info && report.before);
    if (!same(report.info, info) || !same(report.before, live)) {
      stale = true;
      continue;
    }
    check(!match, "survey-ambiguous");
    match = { dir, report, sources: metadata(dir, "sources") };
  }
  if (!match && stale) throw Error("survey-stale");
  return match;
}

// Only the standalone mesh.check worker may discover a survey. No name or
// path is returned to the coordinator or saved as an input to a workflow.
export async function inspectSurvey(
  root,
  configured,
  m,
  info,
  live,
  commits,
  tools,
  m3,
) {
  const failure = (survey) => ({ survey, freeze: "mismatch", windows: null });
  try {
    const selected = selectSurvey(root, configured, info, live);
    if (!selected)
      return { survey: "absent", freeze: "not-configured", windows: null };
    const { dir, report, sources } = selected;
    check(
      m.paused &&
        m.idle &&
        m.sharing === "ok" &&
        live.startup &&
        live.inventory.inventory_epoch &&
        same(m.levels, live.levels) &&
        same(sources.codes, [...report.state.roots].sort()) &&
        same(
          sources.missing,
          roots.filter((c) => !m.codes.includes(c)),
        ),
    );
    verifyMetadata(report, sources, m, info, live, tools);
    // Parse the exact bytes we hashed. Recompute audit findings instead of
    // relying on the stored issues list, and use the installed seven commits.
    const file = localPath(dir, "audit.json");
    const stat = fs.lstatSync(file, { bigint: true });
    check(stat.isFile());
    check(stat.size <= BigInt(auditLimit), "survey-limit");
    const fd = fs.openSync(file, "r");
    let bytes;
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      check(
        opened.dev === stat.dev &&
          opened.ino === stat.ino &&
          opened.size === stat.size,
      );
      bytes = Buffer.alloc(Number(stat.size));
      for (let offset = 0; offset < bytes.length;) {
        const n = fs.readSync(fd, bytes, offset, bytes.length - offset, null);
        check(n > 0);
        offset += n;
      }
    } finally {
      fs.closeSync(fd);
    }
    check(hash(bytes) === report.audit_sha256);
    const snapshot = JSON.parse(bytes.toString("utf8"));
    check(Array.isArray(snapshot.records));
    const issues = tools.auditIssues(report, snapshot);
    check(same(issues, report.issues));
    m3.frozenEvidence({ report, issues }, info, commits);
    if (
      !same(live, await tools.live(info.host)) ||
      !same(info, checkoutInstallation(root, tools)) ||
      !same(selected, selectSurvey(root, configured, info, live))
    )
      return failure("changed");
    const after = fs.lstatSync(localPath(dir, "audit.json"), { bigint: true });
    if (
      ["dev", "ino", "size", "mtimeNs", "ctimeNs"].some(
        (k) => stat[k] !== after[k],
      )
    )
      return failure("changed");
    return {
      survey: configured ? "configured" : "discovered",
      freeze: "ok",
      windows: sources.windows,
    };
  } catch (e) {
    if (e.message === "survey-ambiguous") return failure("ambiguous");
    if (e.message === "survey-limit") return failure("limit");
    if (e.message === "survey-stale") return failure("stale");
    return failure("invalid");
  }
}
export function parseCheck(stdout, ip, catalog) {
  const start = stdout.indexOf("\n{");
  check(start >= 0);
  const m = JSON.parse(stdout.slice(start + 1));
  check(m.host === ip && m.release === catalog.release && m.profile === 1);
  return {
    profile: 1,
    codes: m.codes,
    levels: m.levels,
    paused: m.paused,
    idle: !m.job && m.workers.active === 0 && m.workers.waiting === 0,
    sharing: "unknown",
    freeze: "not-configured",
    windows: null,
  };
}
// A paused v1 queue is a migration hold. Only a stamped v2 flight store
// normally remains paused between batches.
export function runtimeIdle(p) {
  const q = p?.queue,
    fresh = p?.fresh;
  const pausedFlight =
    fresh &&
    digest(fresh.release) &&
    digest(fresh.coverage) &&
    fresh.first === 3 &&
    Number.isInteger(fresh.last) &&
    fresh.last >= 3 &&
    fresh.last <= 34 &&
    same(q?.targets, [
      { id: "flight", first: fresh.last, last: fresh.last, region: null },
    ]);
  return !!(
    p?.enabled === true &&
    q &&
    (fresh == null ? q.paused === false : q.paused === true && pausedFlight) &&
    p.job === null &&
    p.assignment_pending === false &&
    q.run === null &&
    q.scanning === null &&
    q.counting === false &&
    p.workers?.active === 0 &&
    p.workers?.waiting === 0
  );
}
// prepare_mesh resolves Compose and the managed registry against cwd.
// Only run its synchronous installation probe in the approved checkout.
export function checkoutInstallation(root, tools) {
  const previous = process.cwd();
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  process.chdir(root);
  try {
    return tools.installation(false);
  } finally {
    process.chdir(previous);
  }
}
// Managed registrations can exceed the default 64 KiB metadata limit.
// Keep the larger limit specific to that registry, never to network requests.
export function managedContainer(root) {
  const registry = bounded(
    localPath(root, ".fracto-production.json"),
    4 * 1024 * 1024,
  );
  const c = registry.current;
  check(
    registry.schema_version === 1 &&
      digest(c?.container_id) &&
      typeof c.image_id === "string" &&
      /^sha256:[a-f0-9]{64}$/.test(c.image_id) &&
      typeof c.name === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,220}$/.test(c.name),
  );
  return c;
}

// Return only a bounded stage code. Never forward command output, registry
// contents or Docker errors to the coordinator.
export function inspectImage(r, root, docker) {
  const runtime = r.runtime;
  let stage = "build-record";
  try {
    const record = bounded(localPath(root, ".git", "fracto-build.json"));
    if (digest(record.manifest)) runtime.manifest = record.manifest;
    check(
      typeof record.image === "string" &&
        /^sha256:[a-f0-9]{64}$/.test(record.image),
    );
    runtime.record = record.image;
    const managed = fs.existsSync(path.join(root, ".fracto-production.json"));
    r.mode = managed ? "managed" : "compose";
    stage = managed ? "managed-registry" : "compose-selection";
    const current = managed ? managedContainer(root) : null;
    const container = current
      ? current.container_id
      : docker(
          "compose",
          "-f",
          "compose.yaml",
          "ps",
          "-q",
          "--no-trunc",
          "fracto",
        );
    check(digest(container));
    stage = "container-inspect";
    const [id, actual, state, name] = docker(
      "container",
      "inspect",
      "--format",
      "{{.Id}} {{.Image}} {{.State.Running}} {{.Name}}",
      container,
    ).split(" ");
    check(id === container && /^sha256:[a-f0-9]{64}$/.test(actual));
    runtime.running = actual;
    stage = "container-state";
    check(state === "true");
    if (current) {
      stage = "managed-identity";
      check(name === "/" + current.name && actual === current.image_id);
    }
    stage = "record-image";
    check(actual === record.image);
    stage = "image-node";
    const env = JSON.parse(
      docker("image", "inspect", "--format", "{{json .Config.Env}}", actual),
    );
    const v = env.find((s) => s.startsWith("NODE_VERSION="))?.slice(13);
    check(nodeVersion(v) && matchesImageNode(env, v));
    runtime.imageNode = v;
    stage = "record-commits";
    check(same(record.commits, r.local));
    stage = "image-tag";
    check(
      docker("image", "inspect", "--format", "{{.Id}}", "fracto:local") ===
        actual,
    );
    r.image = "ok";
  } catch {
    r.image = "mismatch";
    r.imageFailure = stage;
  }
}

// The M3 CLI requires current main even for "check". For a checked older
// installation read only the equivalent status and index endpoints. Never
// invoke an action from the checkout or load the numerical window reader.
export async function meshSnapshot(
  root,
  ip,
  r,
  info,
  live,
  checkInstall,
  docker,
  get = api,
  request = fetch,
) {
  check(
    info.host === ip &&
      info.image === r.runtime.running &&
      info.image === r.runtime.record,
  );
  check(!fs.existsSync(path.join(root, "config", "mesh-m3")));
  const [container] = JSON.parse(docker("container", "inspect", info.id));
  checkInstall(info, container);
  const normalize = (p) => p.replaceAll("\\", "/").toLowerCase();
  const source = normalize(
    container.Mounts.find((m) => m.Destination === "/app/config").Source,
  );
  const local = normalize(path.join(root, "config"));
  const linux = local.replace(/^([a-z]):\//, "$1/");
  check(
    [local, "/run/desktop/mnt/host/" + linux, "/host_mnt/" + linux].includes(
      source,
    ),
  );
  const inside = JSON.parse(
    docker(
      "exec",
      info.id,
      "node",
      "--input-type=module",
      "-e",
      `
    const get=async route=>(await fetch("http://127.0.0.1:"+route,{redirect:"error",signal:AbortSignal.timeout(5000)})).json();
    console.log(JSON.stringify([(await get("3001/readyz")).startup_id,(await get("3004/mesh_inventory")).inventory_epoch]));
  `,
    ),
  );
  check(
    live.startup &&
      live.inventory.inventory_epoch &&
      same(inside, [live.startup, live.inventory.inventory_epoch]),
  );
  const verifyRunning = (revisions) => {
    for (const name of repos) {
      const b = revisions[name];
      check(b.revision === r.local[name] && !b.dirty);
    }
  };
  verifyRunning(live.revisions);
  // Retain M3's routed peer checks as well as each agent's local probe.
  await Promise.all(
    Object.values(flight).map(async (host) => {
      const response = await request(
        "http://" + host + ":3000/api/main/healthz",
        { redirect: "error", signal: AbortSignal.timeout(10000) },
      );
      check(response.ok);
      const health = await response.json();
      check(health.status === "ready");
      verifyRunning(health.build_info.repositories);
    }),
  );
  const p = await get(3004, "mesh-production", ip, undefined, {
    "X-Fracto-Mesh-Client": randomUUID(),
  });
  check(
    p.allowed &&
      !p.rollout.browserPrefix &&
      !live.hold &&
      p.queue.paused === live.paused,
  );
  const index = await get(
    3004,
    "tile_availability?short_codes=" + roots.join(","),
    ip,
  );
  check(
    typeof index.source_id === "string" &&
      index.source_id &&
      roots.every((c) => typeof index.availability[c] === "boolean"),
  );
  const codes = roots.filter((c) => index.availability[c]);
  return {
    profile: 1,
    codes,
    levels: live.levels,
    paused: live.paused,
    idle:
      !p.job &&
      !p.assignment_pending &&
      !p.queue.run &&
      !p.queue.scanning &&
      !p.queue.counting &&
      p.workers.active === 0 &&
      p.workers.waiting === 0,
    sharing: "unknown",
    freeze: "not-configured",
    windows: null,
  };
}

// Collect diagnostics only. Both agents must independently match their
// installed seven revisions. The CLI still has to prove the Git diff.
export function meshCandidate(r, catalog, readRefs) {
  return (
    same(r.local, r.running) &&
    r.runtime.running &&
    r.runtime.running === r.runtime.record &&
    drift(r, catalog, "host.inspect").every((x) => x.name === "fracto") &&
    checkedSets(r.local, catalog.commits, r.remote, readRefs)
  );
}

export async function inspect(home, operation, standalone = false) {
  check(operations.includes(operation));
  const { catalog } = policy(home),
    { id, ip } = jsonFile(home, "identity");
  const { root, context, survey, backup } = jsonFile(home, "machine");
  check(path.isAbsolute(root) && fs.realpathSync.native(root) === root);
  const r = empty("ok");
  repositories(
    r,
    root,
    operation === "host.inspect" ? activeApplication(home, catalog) : catalog,
  );
  const runtime = r.runtime;
  runtime.agentNode = process.versions.node;
  try {
    const selected =
      process.platform === "win32"
        ? path.join(process.env.ProgramFiles, "nodejs", "node.exe")
        : process.execPath;
    const v = command(selected, ["-p", "process.versions.node"], root);
    if (nodeVersion(v)) runtime.windowsNode = v;
    const helper = bounded(path.join(runtimeHome(), "helper.json"));
    if (
      nodeVersion(helper.version) &&
      helper.host === id &&
      selected.toLowerCase() === process.execPath.toLowerCase()
    )
      runtime.helper = helper.version;
  } catch {}
  try {
    const p = await api(3004, "mesh-production", ip);
    trust(runtimeHome(), marker(r.local), Date.now());
    runtime.hold = !!(
      fs.existsSync(path.join(home, "HOLD")) ||
      fs.existsSync(path.join(home, "maintenance.json")) ||
      !runtimeIdle(p)
    );
  } catch {}
  if (backup)
    try {
      fs.accessSync(backup, fs.constants.R_OK | fs.constants.W_OK);
      r.backup = fs.statSync(backup).isDirectory() ? "ok" : "missing";
    } catch {
      r.backup = "missing";
    }
  try {
    const h = await api(3001, "readyz", ip);
    r.ready = h.status === "ready" ? "ok" : "unavailable";
    for (const n of repos) {
      const b = h.build_info.repositories[n];
      if (b && !b.dirty && revision(b.revision)) r.running[n] = b.revision;
    }
  } catch {
    r.ready = "unavailable";
  }
  const docker = (...args) => command("docker", args, root);
  try {
    check(
      Object.values(os.networkInterfaces())
        .flat()
        .some((a) => a.address === ip),
    );
    check(
      docker("context", "show") === context &&
        /^(npipe|unix):/.test(
          docker(
            "context",
            "inspect",
            "--format",
            "{{.Endpoints.docker.Host}}",
          ),
        ),
    );
    r.context = "ok";
    check(docker("info", "--format", "{{.OSType}}") === "linux");
    r.engine = "ok";
    inspectImage(r, root, docker);
  } catch {
    if (r.engine !== "ok") r.engine = "unavailable";
    r.image = "mismatch";
  }
  if (operation === "host.inspect") return validate(r);
  if (flight[id] !== ip) return { ...r, reason: "preflight" };
  const diagnostic = drift(r, catalog, "host.inspect").length > 0;
  if (diagnostic) {
    try {
      check(
        standalone &&
          operation === "mesh.check" &&
          activeApplication(home, catalog).release === catalog.release &&
          meshCandidate(r, catalog, (refs) => readCheckedRefs(root, refs)),
      );
    } catch {
      return { ...r, reason: "preflight" };
    }
  }
  try {
    if (fs.existsSync(path.join(root,"scripts","managed_handoff.js"))) cleanScripts(root,"v3");
    else verifyScripts(root, catalog, diagnostic);
    if (diagnostic && marker(r.local) === cleanRelease) cleanScripts(root);
    const load = (name) =>
      import(pathToFileURL(localPath(root, "scripts", name)));
    const tools = await load("prepare_mesh.mjs");
    let m, live;
    const snapshot = async () => {
      const { checkInstall } = await load("mesh_m3.mjs");
      const info = checkoutInstallation(root, tools);
      live = await tools.live(ip);
      m = await meshSnapshot(root, ip, r, info, live, checkInstall, docker);
      check(
        same(live, await tools.live(ip)) &&
          same(info, checkoutInstallation(root, tools)),
      );
    };
    if (diagnostic) await snapshot();
    else {
      try {
        const stdout = command(
          process.execPath,
          ["scripts/mesh_m3.mjs", "check"],
          root,
          70000,
        );
        m = parseCheck(stdout, ip, catalog);
        live = await tools.live(ip);
      } catch (error) {
        // M3 rejects an empty index before printing coverage. Only recover
        // this specific blocked case for the standalone report.
        if (!standalone || operation !== "mesh.check") throw error;
        await snapshot();
        if (m.codes.length) throw error;
      }
    }
    m.idle =
      m.idle &&
      !live.discovery &&
      !live.hold &&
      !live.job &&
      !live.workers.active &&
      !live.workers.waiting;
    m.sharing = await sharing(ip);
    if (standalone && operation === "mesh.check") {
      const info = checkoutInstallation(root, tools);
      check(
        info.host === ip &&
          info.image === r.runtime.running &&
          r.runtime.record === info.image,
      );
      Object.assign(
        m,
        await inspectSurvey(
          root,
          survey,
          m,
          info,
          live,
          r.local,
          tools,
          await load("mesh_m3.mjs"),
        ),
      );
      try {
        m.current = await collectCurrent(
          m,
          info,
          live,
          async () => {
            const code =
              "console.log(JSON.stringify(await (" +
              cachedLevel3.toString() +
              ")()))";
            const output = command(
              "docker",
              ["exec", info.id, "node", "--input-type=module", "-e", code],
              root,
              60000,
            );
            return JSON.parse(output.split(/\r?\n/).at(-1));
          },
          async () =>
            same(live, await tools.live(ip)) &&
            same(info, checkoutInstallation(root, tools)),
        );
      } catch {
        /* Missing current evidence blocks P1 independently of the survey. */
      }
    } else if (survey) {
      try {
        m.windows = await evidence(
          root,
          survey,
          m,
          checkoutInstallation(root, tools),
          live,
          tools,
        );
        m.freeze = "ok";
      } catch {
        m.freeze = "mismatch";
      }
    }
    r.mesh = m;
    return validate(r);
  } catch {
    return { ...r, reason: "m3-check", mesh: null };
  }
}
if (process.argv[1] === import.meta.filename) {
  try {
    const result = await inspect(process.argv[2], process.argv[3], true);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.exitCode = 1;
  }
}
