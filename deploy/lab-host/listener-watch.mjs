// Independent limited task. No artifact supplies a command or a path.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { check, write, jsonFile, policy, localPath, pin } from "./common.mjs";
import {
  pinsAt,
  verifyTicket,
  verifyTransition,
  loadArtifact,
  current,
  installed,
} from "./listener.mjs";
import { localRecord, saveLocal } from "./listener-fleet.mjs";
import { liveCheck } from "./listener-fleet.mjs";
import { activeApplication } from "./release.mjs";
export async function watchdog(home, task, live = liveCheck, now = Date.now()) {
  const r = localRecord(home);
  if (
    !r ||
    !["pending", "switching", "waiting", "healthy", "restoring"].includes(
      r.state,
    )
  )
    return;
  const save = (state) => saveLocal(home, { ...r, state });
  try {
    if (r.state === "restoring") {
      save("blocked");
      return;
    }
    if (r.state === "pending") {
      const { catalog } = policy(home);
      const { plan, h } = verifyTransition(
        home,
        r.ticket,
        r.host,
        loadArtifact(home, r.target),
        catalog,
        now,
      );
      check(
        plan.id === r.id &&
          h.before === r.before &&
          plan.target === r.target &&
          r.deadline > now &&
          r.deadline <= plan.expires &&
          current(home) === r.before,
      );
      const agent = fs.existsSync(path.join(home, "machine.json"));
      check(
        r.host === (agent ? jsonFile(home, "identity").id : "coordinator") &&
          pin(
            fs.readFileSync(
              path.join(home, agent ? "agent.crt" : "server.crt"),
            ),
          ) === h.cert,
      );
      installed(home, r.target);
      await live(home, activeApplication(home, catalog));
      verifyTransition(
        home,
        r.ticket,
        r.host,
        loadArtifact(home, r.target),
        catalog,
      );
      check(localRecord(home).state === "pending" && Date.now() < r.deadline);
      r.authorizedAt = now;
      save("switching");
      try {
        task("Stop");
        write(path.join(home, "active.json"), { digest: r.target });
        save("waiting");
        task("Start");
        return;
      } catch {
        /* reconcile below */
      }
    } else if (r.state !== "switching" && now < r.deadline) return;
    // A rollback is authorized only by the original signed handoff, even after expiry.
    check(
      r.before !== r.target &&
        Number.isSafeInteger(r.authorizedAt) &&
        r.authorizedAt <= now,
    );
    const approval = verifyTicket(r.ticket, pinsAt(home), r.authorizedAt);
    const row = approval.hosts.find((h) => h.id === r.host);
    const isAgent = fs.existsSync(path.join(home, "machine.json"));
    check(
      r.host === (isAgent ? jsonFile(home, "identity").id : "coordinator") &&
        pin(
          fs.readFileSync(
            path.join(home, isAgent ? "agent.crt" : "server.crt"),
          ),
        ) === row.cert,
    );
    check(
      approval.id === r.id &&
        approval.target === r.target &&
        row.before === r.before &&
        r.deadline <= approval.expires &&
        [r.before, r.target].includes(current(home)),
    );
    check(
      ["switching", "waiting", "healthy"].includes(localRecord(home).state),
    );
    installed(home, r.before);
    save("restoring");
    task("Stop");
    write(path.join(home, "active.json"), { digest: r.before });
    task("Start");
    save("rolled-back");
  } catch {
    save("blocked");
  }
}
if (process.argv[1] === import.meta.filename) {
  const home = import.meta.dirname;
  write(path.join(home, "watchdog.json"), { at: Date.now() });
  await watchdog(home, (action) =>
    execFileSync(
      path.join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        localPath(home, "listener-task.ps1"),
        action,
        process.execPath,
      ],
      { timeout: 30000, windowsHide: true },
    ),
  );
}
