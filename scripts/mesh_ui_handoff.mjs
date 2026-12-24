// Local coordinator command for the one-time transition from automatic production.
// Stop at the last completed comparison, leaving the next grant intact.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { Workflows, populatedFiles } from "../deploy/lab-host/workflow.mjs";
import { flight } from "../deploy/lab-host/common.mjs";
import { v3DeployIdle } from "../deploy/lab-host/mesh-worker.mjs";

export function finishBoundary(work, id, stamp) {
  const r = work.head();
  assert.equal(work.current()?.plan.id, id);
  assert.equal(r.plan.id, id);
  const scope = r.plan.context.scope;
  assert.equal(scope.v3.run, stamp.run);
  assert.equal(scope.namespace, stamp.namespace);
  assert.equal(scope.v3.proof, stamp.proof);
  assert.equal(r.state, "running");
  assert.equal(r.context.paused, true);
  const last = stamp.last - 1;
  assert.ok(
    last >= 3 &&
      r.context.replica.level === last &&
      r.context.replica.count === stamp.counts[last],
  );
  assert.ok(
    r.steps[r.stage].every(
      (s) =>
        s.name === "granted" &&
        s.level === stamp.last &&
        ["queued", "succeeded"].includes(s.state),
    ),
  );
  assert.ok(
    r.steps
      .slice(r.stage + 1)
      .flat()
      .every((s) => s.state === "queued"),
  );
  // This is the same terminal state as a successful stop-after-level.
  // Keep pending steps, signed plan and any previous failure for inspection.
  r.context.stopAfter = last;
  r.context.outcome = "operator-handoff";
  r.context.handoff = {
    level: stamp.last,
    previousIssue: r.issue,
    at: Date.now(),
  };
  delete r.issue;
  r.state = "succeeded";
  work.save(r);
  return r.context.handoff;
}
async function main() {
  const [id, action] = process.argv.slice(2);
  assert.ok(id && ["check", "finish"].includes(action));
  const db = new DatabaseSync(
    path.join(process.env.FRACTO_LISTENER_INBOX, "jobs.sqlite"),
    { readOnly: action === "check" },
  );
  try {
    const work = new Workflows(db, null, null, Date.now);
    const pair = await Promise.all(
      Object.entries(flight).map(async ([host, ip]) => {
        const origin = "http://" + ip + ":3000";
        const res = await fetch(origin + "/api/tiles/mesh-production", {
          headers: { Origin: origin },
          signal: AbortSignal.timeout(15000),
        });
        assert.ok(res.ok);
        const p = await res.json();
        const stamp = p.fresh;
        v3DeployIdle(p, stamp.namespace, false, {
          run: stamp.run,
          populated: { proof: stamp.proof },
        });
        assert.deepEqual(
          p.assigned_levels,
          host === "lab98" ? Object.keys(stamp.counts).map(Number) : [],
        );
        return { stamp, inventory: await populatedFiles(ip, stamp) };
      }),
    );
    assert.deepEqual(pair[0], pair[1]);
    db.exec(action === "finish" ? "BEGIN IMMEDIATE" : "BEGIN");
    if (action === "check") work.save = () => {};
    const result = finishBoundary(work, id, pair[0].stamp);
    db.exec("COMMIT");
    console.log(action, result);
  } finally {
    db.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
