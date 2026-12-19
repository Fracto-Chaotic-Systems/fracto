import path from "node:path";
import fs from "node:fs";
import { check, jsonFile, policy, pin, bounded, uuid } from "./common.mjs";
import {
  runtimeHome,
  trust,
  validateApproval,
  inventoryIssues,
  needsUpgrade,
} from "./runtime.mjs";
import { validate, drift } from "./jobs.mjs";
import { sameDeploymentRuntime, activeApplication } from "./release.mjs";

export function runtimeClient(
  home,
  send,
  session,
  inspect,
  base = runtimeHome(),
) {
  const { id } = jsonFile(home, "identity"),
    { catalog: original } = policy(home);
  const cert = pin(fs.readFileSync(path.join(home, "agent.crt")));
  const request = path.join(base, "request.json");
  const report = (run, phase, evidence, result = null) =>
    send("runtime", { id: run, session, phase, evidence, result });
  return async ({ ticket, action, permit, deployment }) => {
    const catalog = deployment?.event ?? activeApplication(home, original);
    const { id: run } = JSON.parse(Buffer.from(ticket.approval.body, "base64"));
    check(uuid(run));
    try {
      check(["stage", "handoff", "ack"].includes(action));
      const verify = () => {
        check(
          !["HOLD", "maintenance.json"].some((f) =>
            fs.existsSync(path.join(home, f)),
          ),
          "maintenance-held",
        );
        return deployment
          ? sameDeploymentRuntime(
              ticket,
              trust(base, catalog.release, Date.now()),
              deployment,
            )
          : validateApproval(
              ticket,
              trust(base, catalog.release, Date.now()),
              catalog.commits,
              Date.now(),
            );
      };
      const { plan, event } = verify(),
        target = plan.hosts.find((h) => h.host === id);
      check(
        target?.cert === cert && needsUpgrade(target.before, event.spec.node),
      );
      const stateFile = path.join(base, "status.json");
      const state = fs.existsSync(stateFile) ? bounded(stateFile) : null;
      const local = state?.id === plan.id ? state : null;
      if (
        local &&
        ["blocked", "reboot", "rolled-back", "uncertain"].includes(
          local.evidence.state,
        )
      )
        return report(plan.id, action, local.evidence);
      if (
        local &&
        ((action === "stage" && local.evidence.state === "staged") ||
          (action === "ack" && local.evidence.state === "complete"))
      )
        return report(plan.id, action, local.evidence);
      const phase = { stage: "stage", handoff: "apply", ack: "ack" }[action];
      const prior =
        fs.existsSync(request) && fs.statSync(request).size
          ? bounded(request)
          : null;
      if (local?.evidence.state === "waiting" && action === "handoff") {
        check(session !== target.session);
        const r = validate(await inspect());
        const x = r.runtime;
        check(
          !drift(r, catalog, "host.inspect").length &&
            !inventoryIssues(x, event.spec, plan.manifest).length &&
            x.session === session &&
            x.running === target.image &&
            x.windowsNode === event.spec.node,
        );
        return report(plan.id, action, local.evidence, r);
      }
      if (prior?.id === plan.id && prior.phase === phase) {
        check(Date.now() - prior.time < 480000, "helper-unresponsive");
        return;
      }
      if (action === "ack")
        check(
          local?.evidence.state === "waiting" && target.session !== session,
        );
      else {
        check(
          session === target.session &&
            (action === "stage" || local?.evidence.state === "staged"),
        );
        const r = validate(await inspect()),
          x = r.runtime;
        if (deployment && action === "stage") {
          check(
            x.session === session &&
              x.running === deployment.host.before &&
              x.record === target.image &&
              x.manifest === plan.manifest &&
              x.windowsNode === target.before &&
              x.agentNode === target.before &&
              x.helper === event.spec.helper &&
              !x.hold,
          );
        } else
          check(
            !drift(r, catalog, "host.inspect").filter(
              (k) => k !== "runtime-drift",
            ).length &&
              !inventoryIssues(x, event.spec, plan.manifest).length &&
              x.session === session &&
              x.running === target.image &&
              x.windowsNode === target.before,
          );
      }
      verify();
      // The administrator preallocates this single file. Never replace its ACL.
      const message = {
        id: plan.id,
        phase,
        ticket,
        permit,
        time: Date.now(),
        session,
        pid: process.pid,
      };
      check(uuid(session) && fs.lstatSync(request).isFile());
      fs.writeFileSync(request, JSON.stringify(message), {
        flag: "w",
        flush: true,
      });
    } catch {
      // The helper owns rollback. Never retry a failed handoff as a new apply.
      return report(run, action, {
        state: "blocked",
        beforeHash: null,
        code: null,
        rollbackCode: null,
      });
    }
  };
}
