// Supervised final-stage reconciliation for 1.19.2 plans. No agent commands.
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual as same } from "node:util";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { check, flight, uuid } from "../deploy/lab-host/common.mjs";
import {
  candidate,
  candidateSteps,
  populatedFiles,
} from "../deploy/lab-host/workflow.mjs";
import { pinsAt, verifyApplication } from "../deploy/lab-host/listener.mjs";
import { client } from "../deploy/lab-host/network.mjs";
import { compare_hosts } from "./production_release.js";

function head(db, id) {
  const heads = db
    .prepare("SELECT slot,id FROM workflow_head ORDER BY slot")
    .all();
  check(
    uuid(id) &&
      heads.length === 2 &&
      heads.every((h, i) => h.slot === i + 1 && h.id === id),
    "workflow-head-changed",
  );
  return db.prepare("SELECT body FROM workflows WHERE id=?").get(id).body;
}

export async function reconcile(
  db,
  id,
  { publisher, hosts, request = fetch, apply = false },
) {
  const original = head(db, id);
  const r = JSON.parse(original),
    scope = r.plan.context.scope,
    old = scope.populated;
  const final = r.steps[3]?.[0];
  check(
    r.plan.id === id &&
      r.plan.operation === candidate &&
      scope.action === "deploy" &&
      scope.application === r.plan.release &&
      same(scope, r.context.scope) &&
      old?.readyFloor &&
      !old.indexes &&
      r.state === "running" &&
      r.context.paused &&
      r.stage === 3 &&
      r.issue === "lab98-v3-deploy-changed-mesh-inventory" &&
      final?.attempts?.at(-1)?.issue === "changed-mesh-inventory" &&
      same(
        r.steps.map((group) =>
          group.map(({ host, name, level }) => ({ host, name, level })),
        ),
        candidateSteps("deploy"),
      ) &&
      r.steps
        .flat()
        .every((s) => s.state === (s === final ? "queued" : "succeeded")) &&
      r.context.deployed.lab182 === r.context.built.lab182 &&
      !r.context.deployed.lab98 &&
      r.steps[2][0].result.image === r.context.built.lab182,
    "expected-final-inventory-hold",
  );
  const { commits } = verifyApplication(
    scope.applicationProof,
    publisher,
    r.plan.release,
  );
  const observations = {};
  for (const [host, ip] of Object.entries(flight)) {
    const agent = hosts.find((a) => a.id === host);
    const image = r.context.built[host],
      origin = "http://" + ip + ":3000";
    check(
      agent?.online &&
        agent.meshTrust?.application === r.plan.release &&
        agent.meshTrust.image === image &&
        /^sha256:[a-f0-9]{64}$/.test(image) &&
        r.steps[1].find((s) => s.host === host).result.image === image,
      "unexpected-build",
    );
    await compare_hosts(commits, [origin], request);
    const response = await request(origin + "/api/tiles/mesh-production", {
      headers: { Origin: origin },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    check(response.ok, "mesh-read-failed");
    const p = await response.json();
    check(
      p.enabled &&
        p.fresh.namespace === scope.namespace &&
        p.fresh.run === scope.run &&
        p.fresh.proof === old.proof &&
        !p.stale &&
        !p.invalid &&
        !p.assignment_pending &&
        p.replication.settings.direction === "both" &&
        p.replication.stats.conflicts === 0 &&
        (!p.job ||
          (p.job.namespace === scope.namespace &&
            p.assigned_levels.includes(p.job.level))),
      "unexpected-live-store",
    );
    observations[host] = p;
  }
  const evidence = {};
  for (const [host, ip] of Object.entries(flight)) {
    const p = observations[host],
      peer = observations[host === "lab98" ? "lab182" : "lab98"];
    const expected = host === "lab98" ? old.files : old.replicaFiles;
    const levels = Object.keys(p.fresh.counts).map(Number);
    // Reconstruct the historical no-job plan only. A parked job in the
    // signed fingerprint cannot match. Current jobs stay live and recorded.
    for (const added of [null, ...peer.assigned_levels]) {
      if (
        added &&
        (!levels.includes(added) || p.assigned_levels.includes(added))
      )
        continue;
      const indexes = {
        [host]: levels.filter((n) => n !== added),
        [host === "lab98" ? "lab182" : "lab98"]: peer.assigned_levels,
      };
      if (
        (await populatedFiles(
          ip,
          p.fresh,
          request,
          true,
          { ...p, job: null },
          old.readyFloor[host],
          indexes,
        )) === expected
      ) {
        evidence[host] = { added, ready: p.ready, job: p.job?.id ?? null };
        break;
      }
    }
    check(evidence[host], "unexplained-inventory-change");
  }
  check(evidence.lab98.added, "no-receiver-expansion");
  if (apply) {
    db.exec("BEGIN IMMEDIATE");
    try {
      check(head(db, id) === original, "workflow-changed");
      const at = Date.now();
      r.reconciliation = {
        at,
        actor: "local-operator",
        issue: r.issue,
        evidence,
      };
      final.finished = at;
      final.state = "succeeded";
      final.reconciled = true;
      final.result = {
        application: r.plan.release,
        image: r.context.built.lab98,
        namespace: scope.namespace,
        paused: old.operatorPaused,
      };
      r.context.deployed.lab98 = r.context.built.lab98;
      r.context.paused = false;
      r.context.outcome = "deployed-operator";
      r.stage = r.steps.length;
      r.state = "succeeded";
      delete r.issue;
      delete r.next;
      db.prepare("UPDATE workflows SET body=? WHERE id=?").run(
        JSON.stringify(r),
        id,
      );
      db.prepare("INSERT INTO events(at,actor,run,action) VALUES(?,?,?,?)").run(
        at,
        r.reconciliation.actor,
        id,
        "mesh.v3/reconciled/receiver-index",
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { id, release: r.plan.release, evidence, applied: apply };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [action, id, ...extra] = process.argv.slice(2);
  check(
    ["check", "reconcile"].includes(action) && uuid(id) && !extra.length,
    "expected check|reconcile WORKFLOW-ID",
  );
  const home = path.join(process.env.LOCALAPPDATA, "FractoLabH1");
  const { hosts } = await client(home)("hosts");
  const db = new DatabaseSync(path.join(home, "jobs.sqlite"), {
    readOnly: action === "check",
  });
  try {
    db.exec("PRAGMA busy_timeout=3000");
    console.log(
      await reconcile(db, id, {
        publisher: pinsAt(home).publisher,
        hosts,
        apply: action === "reconcile",
      }),
    );
  } finally {
    db.close();
  }
}
