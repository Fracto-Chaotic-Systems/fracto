import test from "node:test";
import assert from "node:assert/strict";
import { launch_service_fixture } from "@fracto/sdk/testing/ServiceFixture.js";

test(
  "fixture requests honor caller deadlines and report which operation timed out",
  { timeout: 30000 },
  async (t) => {
    const fixture = await launch_service_fixture(
      new URL("./fixtures/service_fixture.mjs", import.meta.url),
      {},
      t,
    );
    await assert.rejects(
      fixture.request("delayed", {}, { timeout_ms: 50 }),
      (error) =>
        error.code === "fixture_request_timeout" &&
        error.message === 'Fixture request "delayed" timed out after 50ms' &&
        error.cause.name === "TimeoutError",
    );
    assert.deepEqual(
      await fixture.request("delayed", {}, { timeout_ms: 5000 }),
      { complete: true },
    );
    await assert.rejects(fixture.request("unknown"), {
      code: "unknown_fixture_operation",
      status: 404,
    });
  },
);
