// Local operator recovery. Share Journal.dispatch's SQLite write lock so
// polling, resume and withdrawal cannot act on different copies of the run.
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual as same } from "node:util";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { check, uuid } from "../deploy/lab-host/common.mjs";
import { candidate, candidateSteps, fingerprint, view } from "../deploy/lab-host/workflow.mjs";

function inspect(db, id) {
  const heads = db.prepare("SELECT slot,id FROM workflow_head ORDER BY slot").all();
  check(heads.length === 2 && heads.every((h, i) => h.slot === i + 1 && h.id === id),
    "workflow-head-changed");
  const r = JSON.parse(db.prepare("SELECT body FROM workflows WHERE id=?").get(id).body);
  check(r.plan.id === id && r.plan.operation === candidate &&
    r.plan.context.scope.action === "deploy" && r.stage === 0 &&
    r.state === "running" && r.context.paused === true &&
    same(r.context, { ...r.plan.context, paused: true }), "expected-paused-preflight");
  const [pair, ...later] = candidateSteps("deploy");
  const [first, ...rest] = r.steps;
  check(first.length === pair.length && pair.every(({ host, name, level }, i) => {
    const s = first[i];
    return s.host === host && s.name === name && s.level === level &&
      ["queued", "succeeded"].includes(s.state);
  }) && first.some(s => s.state === "queued"), "preflight-active-or-complete");
  // Even a requeued build with an old lease or retry count is disqualifying.
  check(same(rest, later.map(group => group.map(s => ({ ...s, state: "queued" })))),
    "deployment-work-observed");

  // Bind to the exact public view signed into this plan, never the last row.
  let prior = null;
  if (r.plan.previous !== null) {
    for (const row of db.prepare("SELECT id,body FROM workflows WHERE id<>?").iterate(id)) {
      const p = JSON.parse(row.body);
      if (p.plan.id === row.id && p.state === "succeeded" &&
          fingerprint(view(p)) === r.plan.previous) {
        prior = row.id;
        break;
      }
    }
    check(prior, "previous-workflow-not-found");
  }
  return { r, prior };
}

export function withdrawPreflight(db, id, apply = false) {
  check(uuid(id), "expected-workflow-id");
  db.exec(apply ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const { r, prior } = inspect(db, id);
    const result = { id, release: r.plan.release, issue: r.issue, prior, applied: apply };
    if (apply) {
      const at = Date.now();
      r.withdrawal = { at, prior, state: r.state, actor: "local-operator" };
      r.state = "withdrawn";
      db.prepare("UPDATE workflows SET body=? WHERE id=?").run(JSON.stringify(r), id);
      if (prior === null) db.prepare("DELETE FROM workflow_head WHERE id=?").run(id);
      else db.prepare("UPDATE workflow_head SET id=? WHERE id=?").run(prior, id);
      db.prepare("INSERT INTO events(at,actor,run,action) VALUES(?,?,?,?)")
        .run(at, r.withdrawal.actor, id, "mesh.v3/withdrawn/preflight");
    }
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, id, ...extra] = process.argv.slice(2);
  check(["check", "withdraw"].includes(action) && uuid(id) && !extra.length,
    "expected check|withdraw WORKFLOW-ID");
  const file = path.join(process.env.LOCALAPPDATA, "FractoLabH1", "jobs.sqlite");
  const db = new DatabaseSync(file, { readOnly: action === "check" });
  try {
    db.exec("PRAGMA busy_timeout=3000");
    console.log(withdrawPreflight(db, id, action === "withdraw"));
  } finally {
    db.close();
  }
}
