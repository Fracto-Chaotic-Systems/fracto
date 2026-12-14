import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  explicit_managed_environment,
  reconcile_managed_environment,
  merge_mesh_group_peers,
} from "../scripts/managed_environment.js";
import {
  apply_managed_configuration_mounts,
  MOUNT_CONTRACT,
} from "../scripts/managed_mounts.js";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fracto-managed-auth-"));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith("fracto-managed-auth-"));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}
const configuration = (environment) => ({
  services: { fracto: { environment } },
});

test("managed replacement loads explicit mesh membership and merges selected active connections without leaking secrets", (t) => {
  const root = fixture(t),
    key = "http://10.0.0.98:3000",
    other = "http://10.0.0.182:3000";
  const entry = { endpoint: key + "/api/admin", token: "a".repeat(64) };
  const second = { endpoint: other + "/api/admin", token: "b".repeat(64) };
  const values = {
    FRACTO_MESH_LEVEL_PEERS: JSON.stringify([key, other]),
    FRACTO_MESH_GROUP_ID: "default",
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify({
      [key]: entry,
      [other]: second,
    }),
  };
  fs.writeFileSync(
    path.join(root, ".env"),
    Object.entries(values)
      .map(([k, v]) => k + "='" + v + "'")
      .join("\n"),
  );
  const policy = explicit_managed_environment(configuration(values), root, {});
  assert.equal(JSON.stringify(policy).includes(entry.token), false);
  assert.equal(JSON.stringify(policy).includes(second.token), false);
  const prefix = "FRACTO_DATABASE_SYNC_PEERS=",
    payload = {
      HostConfig: { Mounts: [{ Target: "/data", Source: "keep-volume" }] },
      Env: [
        prefix + JSON.stringify({ [key]: entry, unrelated: { token: "keep" } }),
        "UNRELATED=retain",
      ],
    };
  fs.mkdirSync(path.join(root, ".fracto-managed"));
  fs.writeFileSync(
    path.join(root, MOUNT_CONTRACT),
    JSON.stringify({
      schema_version: 1,
      mounts: [],
      authentication_environment: policy,
    }),
  );
  const result = apply_managed_configuration_mounts(payload, { root });
  assert.deepEqual(result.HostConfig, payload.HostConfig);
  assert.ok(
    result.Env.includes(
      "FRACTO_MESH_LEVEL_PEERS=" + values.FRACTO_MESH_LEVEL_PEERS,
    ),
  );
  assert.ok(result.Env.includes("UNRELATED=retain"));
  assert.deepEqual(
    JSON.parse(
      result.Env.find((value) => value.startsWith(prefix)).slice(prefix.length),
    ),
    { [key]: entry, [other]: second, unrelated: { token: "keep" } },
  );
  assert.equal(merge_mesh_group_peers(payload, root, {}), payload);
  assert.throws(
    () =>
      merge_mesh_group_peers(
        {
          Env: [
            prefix +
              JSON.stringify({ [key]: { ...entry, token: "different" } }),
          ],
        },
        root,
        policy,
      ),
    /Conflicting selected/,
  );
  for (const invalid of [
    "true",
    "{}",
    "bad",
    JSON.stringify([key, key]),
    JSON.stringify([key + "/path"]),
  ])
    assert.throws(
      () =>
        reconcile_managed_environment(payload, {
          FRACTO_MESH_LEVEL_PEERS: invalid,
        }),
      /mesh peer/,
    );
});
const lab = {
  FRACTO_AUTH_MODE: "none",
  FRACTO_AUTH_REQUIRED: "false",
  FRACTO_ADMIN_SYNC_LAB_BYPASS: "true",
  FRACTO_UI_ORIGIN: "https://tiles.lab.example",
  FRACTO_LAB_SYNC_ORIGIN: "http://10.0.0.98:3000",
};

test("explicit lab values reach the managed payload while undeclared defaults and credentials stay retained", (t) => {
  const root = fixture(t);
  fs.writeFileSync(
    path.join(root, ".env"),
    Object.entries(lab)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n") + "\nFRACTO_OIDC_CLIENT_SECRET=keep-private\n",
  );
  const selected = explicit_managed_environment(
    configuration({
      ...lab,
      FRACTO_ADMIN_READONLY_BYPASS: "false",
      FRACTO_OIDC_CLIENT_SECRET: "resolved-private",
    }),
    root,
    {},
  );
  assert.deepEqual(selected, lab);
  const payload = {
    Env: [
      "FRACTO_AUTH_MODE=oidc",
      "FRACTO_AUTH_REQUIRED=false",
      "FRACTO_ADMIN_SYNC_LAB_BYPASS=false",
      "FRACTO_ADMIN_READONLY_BYPASS=true",
      "FRACTO_OIDC_CLIENT_SECRET=old=a=b",
      "UNRELATED=retain",
    ],
    HostConfig: {
      Mounts: [{ Type: "volume", Source: "existing-data", Target: "/data" }],
    },
  };
  const original = structuredClone(payload),
    result = reconcile_managed_environment(payload, selected);
  assert.deepEqual(payload, original);
  assert.deepEqual(result.HostConfig, original.HostConfig);
  for (const [key, value] of Object.entries(lab))
    assert.deepEqual(
      result.Env.filter((entry) => entry.startsWith(key + "=")),
      [`${key}=${value}`],
    );
  assert.ok(result.Env.includes("FRACTO_ADMIN_READONLY_BYPASS=true"));
  assert.ok(result.Env.includes("FRACTO_OIDC_CLIENT_SECRET=old=a=b"));
  assert.ok(result.Env.includes("UNRELATED=retain"));
  assert.deepEqual(reconcile_managed_environment(result, selected), result);
});
test("Compose's resolved values preserve host overrides and undeclared image defaults are not promoted", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, ".env"), 'FRACTO_AUTH_MODE="none"\n');
  assert.deepEqual(
    explicit_managed_environment(
      configuration({
        FRACTO_AUTH_MODE: "oidc",
        FRACTO_AUTH_REQUIRED: "true",
        FRACTO_UI_ORIGIN: "https://public.example",
      }),
      root,
      { FRACTO_UI_ORIGIN: "https://public.example" },
    ),
    { FRACTO_AUTH_MODE: "oidc", FRACTO_UI_ORIGIN: "https://public.example" },
  );
  const empty = fixture(t);
  assert.deepEqual(
    explicit_managed_environment(configuration(lab), empty, {}),
    {},
  );
});
test("invalid policy and unknown fields fail without echoing secrets", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, ".env"), "FRACTO_AUTH_MODE=none\n");
  assert.throws(
    () => explicit_managed_environment(configuration({}), root, {}),
    /absent from resolved Compose/,
  );
  for (const environment of [
    { FRACTO_AUTH_MODE: "unknown" },
    { FRACTO_AUTH_REQUIRED: "yes" },
    { FRACTO_LAB_SYNC_ORIGIN: "https://*.lab.example" },
    { FRACTO_LAB_SYNC_ORIGIN: "https://lab.example/path" },
    { FRACTO_UI_ORIGIN: "http://user:password@lab.example" },
    { FRACTO_OIDC_CLIENT_SECRET: "do-not-print" },
  ]) {
    assert.throws(
      () => reconcile_managed_environment({ Env: [] }, environment),
      (error) =>
        !error.message.includes("password") &&
        !error.message.includes("do-not-print"),
    );
  }
});

test("explicit public authentication settings supersede a retained anonymous lab policy", () => {
  const result = reconcile_managed_environment(
    {
      Env: [
        "FRACTO_AUTH_MODE=none",
        "FRACTO_AUTH_REQUIRED=false",
        "FRACTO_ADMIN_SYNC_LAB_BYPASS=true",
        "FRACTO_OIDC_CLIENT_SECRET=retained",
      ],
    },
    {
      FRACTO_AUTH_MODE: "oidc",
      FRACTO_AUTH_REQUIRED: "true",
      FRACTO_ADMIN_SYNC_LAB_BYPASS: "false",
      FRACTO_UI_ORIGIN: "https://public.example",
    },
  );
  assert.ok(result.Env.includes("FRACTO_AUTH_MODE=oidc"));
  assert.ok(result.Env.includes("FRACTO_AUTH_REQUIRED=true"));
  assert.ok(result.Env.includes("FRACTO_ADMIN_SYNC_LAB_BYPASS=false"));
  assert.ok(result.Env.includes("FRACTO_OIDC_CLIENT_SECRET=retained"));
});
test("installed production bridge applies lab policy, retains volumes and leaves rehearsal and legacy contracts unchanged", (t) => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, ".fracto-managed"));
  const contract = path.join(root, MOUNT_CONTRACT),
    payload = {
      Env: ["FRACTO_AUTH_MODE=oidc", "TOKEN=retain"],
      HostConfig: {
        Mounts: [{ Type: "volume", Source: "assets", Target: "/assets" }],
      },
    };
  fs.writeFileSync(
    contract,
    JSON.stringify({
      schema_version: 1,
      mounts: [],
      authentication_environment: lab,
    }),
  );
  const result = apply_managed_configuration_mounts(payload, { root });
  assert.ok(result.Env.includes("FRACTO_AUTH_MODE=none"));
  assert.ok(result.Env.includes("TOKEN=retain"));
  assert.deepEqual(result.HostConfig, payload.HostConfig);
  assert.equal(
    apply_managed_configuration_mounts(payload, { root, rehearsal: true }),
    payload,
  );
  fs.writeFileSync(contract, JSON.stringify({ schema_version: 1, mounts: [] }));
  assert.deepEqual(
    apply_managed_configuration_mounts(payload, { root }),
    payload,
  );
});

test("lab mesh opt-in retains existing peers and keeps credentials out of policy", (t) => {
  const root = fixture(t),
    file = path.join(root, ".env"),
    key = "http://10.0.0.98:3000";
  const entry = { token: "a".repeat(64), endpoint: key + "/api/admin" };
  const env = {
    ...lab,
    FRACTO_MESH_PRODUCTION: "true",
    FRACTO_MESH_BROWSER_LIMIT: "4",
    FRACTO_MESH_LAB_BYPASS: "true",
    FRACTO_MESH_LAB_PEER: key,
    FRACTO_DATABASE_SYNC_PEERS: JSON.stringify({ [key]: entry }),
  };
  fs.writeFileSync(
    file,
    Object.entries(env)
      .map(([k, v]) => k + "='" + v + "'")
      .join("\n"),
  );
  const policy = explicit_managed_environment(configuration(env), root, {});
  assert.equal(JSON.stringify(policy).includes(entry.token), false);
  fs.mkdirSync(path.join(root, ".fracto-managed"));
  const contract = path.join(root, MOUNT_CONTRACT);
  fs.writeFileSync(
    contract,
    JSON.stringify({
      schema_version: 1,
      mounts: [],
      authentication_environment: policy,
    }),
  );
  const prefix = "FRACTO_DATABASE_SYNC_PEERS=";
  const payload = {
    HostConfig: {},
    Env: [
      prefix + '{"old":{"token":"retained"}}',
      "FRACTO_MESH_BROWSER_LIMIT=1",
    ],
  };
  const result = apply_managed_configuration_mounts(payload, { root });
  assert.ok(result.Env.includes("FRACTO_MESH_BROWSER_LIMIT=4"));
  assert.deepEqual(
    JSON.parse(
      result.Env.find((v) => v.startsWith(prefix)).slice(prefix.length),
    ),
    { old: { token: "retained" }, [key]: entry },
  );
  assert.throws(
    () =>
      apply_managed_configuration_mounts(
        {
          HostConfig: {},
          Env: [
            prefix +
              JSON.stringify({ [key]: { ...entry, token: "different" } }),
          ],
        },
        { root },
      ),
    /conflicting/,
  );
  assert.throws(
    () =>
      reconcile_managed_environment(payload, {
        FRACTO_MESH_BROWSER_LIMIT: "9",
      }),
    /limit/,
  );
});
