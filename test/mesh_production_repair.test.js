import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import {
  mesh_production_repair,
  mesh_runtime_policy,
  verify_mesh_owner,
  repair_mesh_host,
} from "../scripts/repair_mesh_production.js";

const origin = "https://lab.example";
const running = {
  FRACTO_AUTH_MODE: "none",
  FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
  FRACTO_AUTH_REQUIRED: "false",
  FRACTO_UI_ORIGIN: origin,
  FRACTO_MESH_BROWSER_LIMIT: "1",
  FRACTO_MESH_PRODUCTION: "false",
  FRACTO_MESH_LAB_BYPASS: "false",
};
function snapshot() {
  const local = {
    id: "B",
    boot_id: "before",
    levels: [12],
    effective_levels: [12],
    membership_revision: "membership",
    members: ["A", "B", "C"],
    hold: null,
    pending: false,
  };
  return {
    policy: {
      local,
      issue: null,
      members: [
        {
          ...local,
          id: "A",
          levels: [11],
          effective_levels: [11],
          reachable: true,
        },
        {
          ...local,
          id: "C",
          levels: [13],
          effective_levels: [13],
          reachable: true,
        },
      ],
    },
    production: {
      enabled: false,
      allowed: false,
      assigned_levels: [12],
      assignment_pending: false,
      ready: 20,
    },
  };
}

test("lab repair preserves credentials, levels, membership and existing worker origin, and is idempotent", () => {
  const source =
    "\uFEFFFRACTO_MESH_PRODUCTION='false'\r\nFRACTO_AUTH_MODE=none\r\nFRACTO_DATABASE_SYNC_PEERS='private-credential-value'\r\nFRACTO_MESH_LEVEL_PEERS='[\"http://peer.example\"]'\r\nUNRELATED=retained\r\n";
  const result = mesh_production_repair(source, running),
    parsed = parseEnv(result.text.replace(/^\uFEFF/, ""));
  assert.equal(result.text[0], "\uFEFF");
  assert.equal(parsed.FRACTO_DATABASE_SYNC_PEERS, "private-credential-value");
  assert.equal(parsed.FRACTO_MESH_LEVEL_PEERS, '["http://peer.example"]');
  assert.equal(parsed.UNRELATED, "retained");
  assert.equal(parsed.FRACTO_MESH_PRODUCTION, "true");
  assert.equal(parsed.FRACTO_MESH_LAB_BYPASS, "true");
  assert.equal(parsed.FRACTO_UI_ORIGIN, origin);
  assert.equal(mesh_production_repair(result.text, running).text, result.text);
});

test("repair refuses authenticated installations, changed origins, duplicate settings and drained workers", () => {
  for (const source of [
    "FRACTO_AUTH_MODE=oidc\n",
    "FRACTO_AUTH_REQUIRED=true\n",
    "FRACTO_UI_ORIGIN=https://different.example\n",
    "FRACTO_ADMIN_SYNC_LAB_BYPASS=false\n",
    "FRACTO_MESH_PRODUCTION=true\nFRACTO_MESH_PRODUCTION=false\n",
  ]) {
    assert.throws(() => mesh_production_repair(source, running));
  }
  assert.throws(() =>
    mesh_production_repair("", { ...running, FRACTO_MESH_BROWSER_LIMIT: "0" }),
  );
  assert.throws(() =>
    mesh_production_repair("", { ...running, FRACTO_AUTH_MODE: "oidc" }),
  );
  assert.throws(() =>
    mesh_production_repair("", {
      ...running,
      FRACTO_UI_ORIGIN: "https://user:password@lab.example",
    }),
  );
});

test("runtime diagnostics allowlist excludes secrets and rejects duplicate environment entries", () => {
  const container = {
    Config: {
      Env: [
        "DATABASE_PASSWORD=never-report",
        "FRACTO_DATABASE_SYNC_PEERS=secret",
        "FRACTO_MESH_PRODUCTION=false",
      ],
    },
  };
  assert.deepEqual(mesh_runtime_policy(container), {
    FRACTO_MESH_PRODUCTION: "false",
  });
  container.Config.Env.push("FRACTO_MESH_PRODUCTION=true");
  assert.throws(() => mesh_runtime_policy(container), /Duplicate/);
});

test("public verification refuses overlaps, missing members and changed identity or membership", () => {
  assert.equal(verify_mesh_owner(snapshot(), 12).id, "B");
  for (const alter of [
    (s) => (s.policy.members[0].levels = [12]),
    (s) => s.policy.members.pop(),
    (s) => (s.policy.members[0].reachable = false),
    (s) => (s.policy.local.hold = "mesh_membership_changed"),
    (s) => (s.policy.members[0].membership_revision = "other"),
  ]) {
    const s = snapshot();
    alter(s);
    assert.throws(() => verify_mesh_owner(s, 12));
  }
  assert.throws(() =>
    verify_mesh_owner(snapshot(), 12, {
      id: "different",
      membership_revision: "membership",
    }),
  );
  assert.throws(() =>
    verify_mesh_owner(snapshot(), 12, {
      id: "B",
      membership_revision: "other",
    }),
  );
});

function fixture(t, managed) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-mesh-repair-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-mesh-repair-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.writeFileSync(
    path.join(root, ".env"),
    "FRACTO_MESH_PRODUCTION=false\nDATABASE_PASSWORD=private\n",
  );
  const image = "sha256:" + "a".repeat(64),
    calls = [],
    reports = [];
  let current = { ...running },
    updated = false;
  const options = {
    root,
    server: "http://10.0.0.98:3000",
    interfaces: { lab: [{ address: "10.0.0.98" }] },
    host_environment: {
      FRACTO_MESH_PRODUCTION: "false",
      FRACTO_MESH_LAB_BYPASS: "false",
      DATABASE_PASSWORD: "private-host-secret",
    },
    inspect_runtime: () => ({
      managed,
      container: {
        Name: "/registered",
        Image: image,
        State: { Running: true },
        Config: {
          Env: Object.entries(current)
            .map(([key, value]) => `${key}=${value}`)
            .concat("DATABASE_PASSWORD=private"),
        },
      },
    }),
    run(command, args, options) {
      calls.push({ command, args, env: options.env });
      return {
        status: 0,
        stdout:
          args[0] === "compose"
            ? JSON.stringify({
                services: { fracto: { image: "fracto:local" } },
              })
            : image,
      };
    },
    probe: async () => {
      const s = snapshot();
      if (updated) {
        s.production.enabled = true;
        s.production.allowed = true;
        s.policy.local.boot_id = "after";
      }
      return s;
    },
    probe_inside: async () => ({
      id: "B",
      boot_id: updated ? "after" : "before",
      membership_revision: "membership",
    }),
    preflight: async ({ run }) => {
      run("docker", ["preflight"], {});
    },
    restart: async ({ managed: actual, run }) => {
      assert.equal(actual, managed);
      run("docker", ["replacement"], {});
      current = {
        ...current,
        ...mesh_production_repair(
          fs.readFileSync(path.join(root, ".env"), "utf8"),
          current,
        ).updates,
      };
      updated = true;
    },
    log: (text) => reports.push(text),
  };
  return { root, options, calls, reports };
}

test("dry run changes nothing and rejects execution on the wrong host", async (t) => {
  const f = fixture(t, true),
    before = fs.readFileSync(path.join(f.root, ".env"), "utf8");
  await repair_mesh_host(f.options);
  assert.equal(fs.readFileSync(path.join(f.root, ".env"), "utf8"), before);
  assert.equal(f.calls.length, 0);
  assert.ok(!f.reports.join("").includes("private"));
  await assert.rejects(
    repair_mesh_host({ ...f.options, apply: true, interfaces: {} }),
    /named server/,
  );
  await assert.rejects(
    repair_mesh_host({
      ...f.options,
      server: "http://untrusted.example:3000",
      apply: true,
    }),
    /canonical/,
  );
});

for (const managed of [true, false])
  test(`repair replaces stale host overrides and verifies ${managed ? "managed" : "Compose"} runtime through public APIs`, async (t) => {
    const f = fixture(t, managed),
      result = await repair_mesh_host({ ...f.options, apply: true });
    assert.equal(result.verified, true);
    assert.equal(result.worker_allowed, true);
    assert.equal(result.worker_origin, origin);
    assert.equal(
      f.calls.find((c) => c.args[0] === "preflight").env.FRACTO_MESH_PRODUCTION,
      "true",
    );
    assert.equal(
      f.calls.find((c) => c.args[0] === "replacement").env
        .FRACTO_MESH_LAB_BYPASS,
      "true",
    );
    assert.equal(
      parseEnv(fs.readFileSync(path.join(f.root, ".env"), "utf8"))
        .DATABASE_PASSWORD,
      "private",
    );
    assert.ok(
      fs.readdirSync(f.root).some((n) => n.includes("mesh-production-backup")),
    );
    assert.ok(!f.reports.join("").includes("private"));
  });

test("a mismatched image tag stops before configuration changes or replacement", async (t) => {
  const f = fixture(t, true),
    before = fs.readFileSync(path.join(f.root, ".env"), "utf8");
  const run = (command, args, options) =>
    args[0] === "image"
      ? { status: 0, stdout: "sha256:" + "b".repeat(64) }
      : f.options.run(command, args, options);
  await assert.rejects(
    repair_mesh_host({ ...f.options, apply: true, run }),
    /image tag differs/,
  );
  assert.equal(fs.readFileSync(path.join(f.root, ".env"), "utf8"), before);
  assert.ok(!f.calls.some((c) => c.args[0] === "replacement"));
});

test("a proxy reaching another policy process stops before editing configuration", async (t) => {
  const f = fixture(t, true),
    before = fs.readFileSync(path.join(f.root, ".env"), "utf8");
  await assert.rejects(
    repair_mesh_host({
      ...f.options,
      apply: true,
      probe_inside: async () => ({
        id: "B",
        boot_id: "another-process",
        membership_revision: "membership",
      }),
    }),
    /public API does not reach/,
  );
  assert.equal(fs.readFileSync(path.join(f.root, ".env"), "utf8"), before);
  assert.equal(f.calls.length, 0);
});

test("new container flags cannot be reported successful through a stale public proxy", async (t) => {
  const f = fixture(t, true);
  let clock = 0;
  const probe = async () => {
    const s = snapshot();
    s.production.enabled = s.production.allowed = true;
    return s;
  };
  await assert.rejects(
    repair_mesh_host({
      ...f.options,
      apply: true,
      probe,
      now: () => clock,
      sleep: async () => {
        clock += 120000;
      },
    }),
    /public API does not reach/,
  );
  assert.ok(!f.reports.some((text) => text.includes('"verified": true')));
});

test("remote Docker contexts are refused before reading or changing deployment configuration", async (t) => {
  const f = fixture(t, true),
    before = fs.readFileSync(path.join(f.root, ".env"), "utf8");
  await assert.rejects(
    repair_mesh_host({
      ...f.options,
      apply: true,
      inspect_runtime: undefined,
      run: () => ({ status: 0, stdout: '"ssh://other-host"' }),
    }),
    /Remote Docker contexts/,
  );
  assert.equal(fs.readFileSync(path.join(f.root, ".env"), "utf8"), before);
});

test("invalid host override values are redacted rather than printed", async (t) => {
  const f = fixture(t, true);
  await repair_mesh_host({
    ...f.options,
    host_environment: {
      FRACTO_UI_ORIGIN: "https://user:private-credential@lab.example",
      FRACTO_MESH_PRODUCTION: "private-invalid-value",
    },
  });
  assert.ok(!f.reports.join("").includes("private"));
  assert.ok(f.reports.join("").includes("<invalid>"));
});

test("installed host entrypoints receive repaired policy instead of stale parent environment", async (t) => {
  const f = fixture(t, true),
    tasks = [];
  const run = (command, args, options) => {
    if (command !== process.execPath)
      return f.options.run(command, args, options);
    tasks.push({
      script: path.basename(args[0]),
      args: args.slice(1),
      env: options.env,
      hidden: options.windowsHide,
    });
    if (path.basename(args[0]) === "managed_production.js")
      f.options.restart({ managed: true, run: () => ({ status: 0 }) });
    return { status: 0 };
  };
  const result = await repair_mesh_host({
    ...f.options,
    apply: true,
    preflight: undefined,
    restart: undefined,
    run,
  });
  assert.equal(result.verified, true);
  assert.deepEqual(
    tasks.map((task) => [task.script, task.args]),
    [
      ["cold_boot_preflight.js", ["prod"]],
      ["managed_production.js", ["upgrade"]],
    ],
  );
  assert.ok(
    tasks.every(
      (task) =>
        task.hidden &&
        task.env.FRACTO_MESH_PRODUCTION === "true" &&
        task.env.FRACTO_MESH_LAB_BYPASS === "true" &&
        task.env.FRACTO_AUTH_MODE === "none" &&
        task.env.FRACTO_UI_ORIGIN === origin,
    ),
  );
});
