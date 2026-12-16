import test from "node:test";
import assert from "node:assert/strict";
import {
  launch_service_fixture,
  SERVICE_FIXTURE_DEFAULTS,
} from "@fracto/sdk/testing/ServiceFixture.js";
const entry = new URL("./fixtures/service_fixture.mjs", import.meta.url);
const exited = (pid) =>
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });

test(
  "fixture requests honor caller deadlines and report which operation timed out",
  { timeout: 180000 },
  async (t) => {
    const fixture = await launch_service_fixture(
      new URL("./fixtures/service_fixture.mjs", import.meta.url),
      {},
      t,
    );
    assert.deepEqual(fixture.timeouts, SERVICE_FIXTURE_DEFAULTS);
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

test(
  "fixture startup deadlines reap the child and remove its parent-exit listener",
  { timeout: 30000 },
  async (t) => {
    const before = process.listenerCount("exit");
    let pid;
    await assert.rejects(
      launch_service_fixture(entry, { startup_delay_ms: 1000 }, t, {
        startup_timeout_ms: 50,
        shutdown_timeout_ms: 1000,
      }),
      (error) => {
        pid = error.fixture_pid;
        return (
          error.code === "fixture_startup_timeout" &&
          error.message.includes("50ms") &&
          error.message.includes("service_fixture.mjs")
        );
      },
    );
    exited(pid);
    assert.equal(process.listenerCount("exit"), before);
  },
);

test(
  "graceful authenticated shutdown reaps nested children and close is repeatable",
  { timeout: 180000 },
  async (t) => {
    const fixture = await launch_service_fixture(
      entry,
      { nested_child: true },
      t,
    );
    const pids = await fixture.request("pids");
    const denied = await fetch(fixture.base + "/__fixture/shutdown", {
      method: "POST",
    });
    assert.equal(denied.status, 403);
    assert.deepEqual(await fixture.request("pids"), pids);
    await fixture.close();
    await fixture.close();
    exited(pids.parent);
    exited(pids.child);
  },
);

test(
  "an unresponsive fixture is forcibly stopped within its shutdown budget",
  { timeout: 180000 },
  async (t) => {
    const fixture = await launch_service_fixture(
      entry,
      { ignore_shutdown: true },
      t,
      { shutdown_timeout_ms: 100 },
    );
    await fixture.close();
    exited(fixture.pid);
  },
);

test(
  "parent cancellation aborts requests and shuts down its fixture",
  { timeout: 180000 },
  async (t) => {
    const controller = new AbortController();
    const fixture = await launch_service_fixture(
      entry,
      { request_delay_ms: 5000 },
      t,
      { signal: controller.signal },
    );
    const pending = fixture.request("delayed");
    controller.abort();
    await assert.rejects(pending, { code: "fixture_request_aborted" });
    await fixture.close();
    exited(fixture.pid);
  },
);

test(
  "synchronous fixture requests have the same explicit deadline contract",
  { timeout: 180000 },
  async (t) => {
    const fixture = await launch_service_fixture(entry, {}, t);
    assert.throws(() => fixture.sync("delayed", {}, { timeout_ms: 50 }), {
      code: "fixture_request_timeout",
      message: 'Fixture request "delayed" timed out after 50ms',
    });
    assert.deepEqual(fixture.sync("delayed", {}, { timeout_ms: 5000 }), {
      complete: true,
    });
  },
);
