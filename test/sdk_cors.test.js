import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {
  create_service_cors,
  cors_origin,
  public_cors_response,
} from "@fracto/sdk/utils/Cors.js";

async function fixture(t, env, options = {}) {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", [
      "https://old.example",
      "https://other.example",
    ]);
    res.setHeader("Access-Control-Allow-Credentials", "True");
    res.vary("Accept-Encoding");
    next();
  });
  app.use(create_service_cors({ env, ...options }));
  app.get("/public", (_req, res) => {
    public_cors_response(res);
    res.json({ ok: true });
  });
  app.get("/", (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}
test("origin reflection accepts one serialized HTTP origin and rejects lists, paths and opaque origins", () => {
  assert.equal(
    cors_origin("https://example.test", { serialized: true }),
    "https://example.test",
  );
  assert.equal(
    cors_origin("https://EXAMPLE.test:443/"),
    "https://example.test",
  );
  for (const value of [
    undefined,
    ["https://a", "https://b"],
    "null",
    "*",
    "https://a, https://b",
    "https://a https://b",
    "https://a/path",
    "https://user:secret@a",
    "https://a/?x=1",
    "https://a/#x",
    "https://a/",
    "https://a:443",
    " https://a",
    "https://a\r\nX-Test: injected",
  ])
    assert.equal(cors_origin(value, { serialized: true }), null, String(value));
});
test("credentialed CORS emits a single canonical origin and exact lowercase true, with valid token lists", async (t) => {
  const base = await fixture(t, {
    FRACTO_UI_ORIGIN: "https://UI.example:443/",
  });
  const response = await fetch(base, {
    headers: { Origin: "https://ui.example" },
  });
  assert.equal(
    response.headers.get("access-control-allow-origin"),
    "https://ui.example",
  );
  assert.equal(
    response.headers.get("access-control-allow-credentials"),
    "true",
  );
  assert.match(response.headers.get("vary"), /Accept-Encoding/);
  assert.match(response.headers.get("vary"), /Origin/);
  assert.equal(
    response.headers.get("access-control-allow-methods"),
    "GET, POST, PUT, DELETE, OPTIONS",
  );
  assert.equal(
    response.headers.get("access-control-allow-headers"),
    "Content-Type, X-Requested-With, X-Fracto-Service-Token",
  );
});
test("untrusted and malformed origins cannot retain credentials or invalid allow-origin values", async (t) => {
  for (const allow_all of ["false", "true"]) {
    const base = await fixture(t, {
      FRACTO_UI_ORIGIN: "https://ui.example",
      FRACTO_ALLOW_CORS_ALL: allow_all,
    });
    for (const origin of [
      undefined,
      "null",
      "https://a, https://b",
      "https://a https://b",
      "https://a/path",
      "https://a/",
    ]) {
      const response = await fetch(base, {
        headers: origin ? { Origin: origin } : {},
      });
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      assert.equal(
        response.headers.get("access-control-allow-credentials"),
        null,
      );
    }
    const other = await fetch(base, {
      headers: { Origin: "https://other.example" },
    });
    assert.equal(
      other.headers.get("access-control-allow-origin"),
      allow_all === "true" ? "https://other.example" : "*",
    );
    assert.equal(
      other.headers.get("access-control-allow-credentials"),
      allow_all === "true" ? "true" : null,
    );
  }
});
test("public CORS removes inherited credential permission and preflight returns explicit media headers", async (t) => {
  const base = await fixture(
    t,
    { FRACTO_UI_ORIGIN: "https://ui.example" },
    {
      methods: ["GET", "PATCH", "OPTIONS"],
      allow_headers: ["Content-Type", "Range", "If-Range"],
      expose_headers: ["Content-Range", "ETag"],
    },
  );
  const response = await fetch(base + "/public", {
    headers: { Origin: "https://ui.example" },
  });
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
  const preflight = await fetch(base, {
    method: "OPTIONS",
    headers: {
      Origin: "https://ui.example",
      "Access-Control-Request-Method": "PATCH",
      "Access-Control-Request-Headers": "Range,If-Range",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(await preflight.text(), "");
  assert.equal(
    preflight.headers.get("access-control-allow-headers"),
    "Content-Type, Range, If-Range",
  );
  assert.equal(
    preflight.headers.get("access-control-expose-headers"),
    "Content-Range, ETag",
  );
  for (const options of [
    { methods: ["GET, POST"] },
    { allow_headers: ["*"] },
    { expose_headers: ["Access-Control-*"] },
  ])
    assert.throws(() => create_service_cors(options), /explicit HTTP tokens/);
});

test("an explicit origin callback scopes extra credentialed origins and can revoke access live", async (t) => {
  const alias = "http://10.0.0.182:3000";
  let origins = [
    alias,
    "*",
    "https://user:secret@other.example",
    "https://other.example/path",
  ];
  const base = await fixture(
    t,
    { FRACTO_UI_ORIGIN: "http://localhost:3000" },
    { additional_origins: () => origins },
  );
  const request = (origin) =>
    fetch(base, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
    });
  const accepted = await request(alias);
  assert.equal(accepted.status, 204);
  assert.equal(accepted.headers.get("access-control-allow-origin"), alias);
  assert.equal(
    accepted.headers.get("access-control-allow-credentials"),
    "true",
  );
  for (const origin of [
    "https://other.example",
    alias + "/",
    alias + "/tiles",
    "null",
  ]) {
    const rejected = await request(origin);
    assert.equal(rejected.headers.get("access-control-allow-origin"), "*");
    assert.equal(
      rejected.headers.get("access-control-allow-credentials"),
      null,
    );
  }
  origins = [];
  const revoked = await request(alias);
  assert.equal(revoked.headers.get("access-control-allow-origin"), "*");
  assert.equal(revoked.headers.get("access-control-allow-credentials"), null);
  const primary = await request("http://localhost:3000");
  assert.equal(primary.headers.get("access-control-allow-credentials"), "true");
  // Merely declaring a lab alias never widens the default policy for other routes.
  const standard = await fixture(t, {
    FRACTO_UI_ORIGIN: "http://localhost:3000",
    FRACTO_LAB_SYNC_ORIGIN: alias,
  });
  const unchanged = await fetch(standard, { headers: { Origin: alias } });
  assert.equal(unchanged.headers.get("access-control-allow-credentials"), null);
});
