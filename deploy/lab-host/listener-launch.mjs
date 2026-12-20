import path from "node:path";
import fs from "node:fs";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  policy,
  exact,
  bounded,
  check,
  localPath,
  write,
  hash,
  pin,
  jsonFile,
  uuid,
  version,
} from "./common.mjs";
import {
  installed,
  current,
  stage,
  pinsAt,
  verifyArtifact,
  bundleVersion,
  files,
  shared,
  ensurePath,
  maintenanceOpen,
  predecessors,
  verifyTicket,
  routineTarget,
} from "./listener.mjs";

const home = import.meta.dirname;
const converting = process.argv[2] === "convert";
const refresh = process.argv[2] === "refresh-tasks";
if (["bootstrap", "validate", "convert", "refresh-tasks"].includes(process.argv[2])) {
  const source = converting ? home : process.argv[3];
  const dest = converting ? process.argv[4] : home;
  let keys, operator, release;
  if (refresh) {
    const base = process.argv[4];
    keys = pinsAt(base);
    release = policy(base).catalog.release;
    check(maintenanceOpen(base, release).scope === "listener-only");
  } else if (converting) {
    const base = process.argv[3];
    const { catalog, ca, endpoint } = policy(base);
    release = catalog.release;
    check(
      fs.lstatSync(localPath(base, "HOLD")).isFile() &&
        fs.readdirSync(dest).length === 0,
    );
    if (fs.existsSync(path.join(base, "registry.json"))) {
      check(
        process.argv[5] && !fs.existsSync(path.join(base, "machine.json")),
        "coordinator-only",
      );
      const pair = generateKeyPairSync("rsa", { modulusLength: 3072 });
      operator = pair.privateKey.export({ format: "pem", type: "pkcs8" });
      keys = {
        scope: "listener-only",
        release,
        publisher: bounded(process.argv[5], 8192),
        approver: pair.publicKey.export({ format: "jwk" }),
      };
    } else {
      const profile = bounded(localPath(source, "pairing.json"));
      const { id, ip } = bounded(localPath(base, "identity.json"));
      check(
        !process.argv[5] &&
          profile.members[id] === ip &&
          profile.ca === ca &&
          profile.endpoint.ip === endpoint.ip &&
          profile.endpoint.port === endpoint.port &&
          profile.release === release &&
          profile.bundle === bundleVersion,
        "wrong-coordinator",
      );
      keys = bounded(localPath(source, "listener-keys.json"), 8192);
    }
  } else
    keys =
      process.argv[2] === "validate"
        ? bounded(process.argv[4], 8192)
        : pinsAt(home);
  for (const jwk of [keys.publisher, keys.approver]) {
    check(
      jwk.kty === "RSA" &&
        jwk.e === "AQAB" &&
        Object.keys(jwk).length === 3 &&
        createPublicKey({ key: jwk, format: "jwk" }).asymmetricKeyDetails
          .modulusLength === 3072,
      "invalid-listener-pin",
    );
  }
  const artifact = bounded(localPath(source, "bundle.json"), 2 ** 21);
  const m = verifyArtifact(artifact, keys.publisher);
  check(
    keys.approver.n !== keys.publisher.n &&
      m.version === bundleVersion &&
      m.contract.catalog === version,
  );
  for (const f of files)
    check(
      hash(fs.readFileSync(localPath(source, f))) === m.files[f],
      "bootstrap-mismatch",
    );
  if (converting || keys.scope !== undefined) {
    exact(keys, ["scope", "release", "publisher", "approver"]);
    check(
      keys.scope === "listener-only" &&
        keys.release ===
          (release ?? bounded(localPath(source, "catalog.json")).release),
    );
    if (!operator && !refresh) {
      const profile = bounded(localPath(source, "pairing.json"));
      check(
        profile.listener === hash(JSON.stringify([keys, m.digest])) &&
          profile.release === keys.release &&
          profile.bundle === m.version,
        "wrong-listener",
      );
    }
  }
  if (refresh) {
    // Local, supervised bootstrap replacement only. Never a remote operation.
    const base = process.argv[4];
    const before = installed(base, current(base));
    check(keys.scope === "listener-only");
    const run = process.argv[6];
    if (run) {
      // Supervised repair of a stopped 1.6.2 -> 1.6.3 handoff. The old
      // ticket is historical evidence only. Never replay its operation.
      const original = fs.readFileSync(localPath(base, "listener-local.json"));
      const r = JSON.parse(original);
      const agent = fs.existsSync(path.join(base, "machine.json"));
      const host = agent ? jsonFile(base, "identity").id : "coordinator";
      check(
        uuid(run) &&
          r.id === run &&
          r.host === host &&
          r.state === (agent ? "staged" : "blocked") &&
          Number.isSafeInteger(r.at) &&
          r.at <= Date.now() &&
          r.before === before.digest &&
          before.version === "1.6.2" &&
          m.version === "1.6.4",
        "wrong-recovery-state",
      );
      const plan = verifyTicket(r.ticket, keys, r.at);
      const row = plan.hosts.find((h) => h.id === host);
      const staged = installed(base, r.target);
      check(
        plan.id === run &&
          plan.target === staged.digest &&
          plan.policy === hash(JSON.stringify(policy(base).catalog)) &&
          row?.before === before.digest &&
          row.version === before.version &&
          row.cert ===
            pin(
              fs.readFileSync(
                localPath(base, agent ? "agent.crt" : "server.crt"),
              ),
            ) &&
          predecessors.includes(staged.version),
        "wrong-recovery-ticket",
      );
      routineTarget(before, staged);
      const { liveCheck } = await import("./listener-fleet.mjs");
      await liveCheck(base, policy(base).catalog);
      fs.writeFileSync(path.join(process.argv[5], "original.json"), original, {
        flag: "wx",
      });
      write(path.join(process.argv[5], "listener-local.json"), {
        id: run,
        host,
        state: "recovered",
        before: before.digest,
        target: m.digest,
        at: Date.now(),
      });
    } else check(predecessors.includes(before.version));
    stage(base, artifact, keys.publisher);
    write(path.join(process.argv[5], "active.json"), { digest: m.digest });
  } else if (converting || process.argv[2] === "bootstrap") {
    check(!fs.existsSync(path.join(dest, "active.json")));
    stage(dest, artifact, keys.publisher);
    write(path.join(dest, "active.json"), { digest: m.digest });
    if (converting) {
      write(path.join(dest, "listener-keys.json"), keys);
      if (operator) {
        fs.writeFileSync(path.join(dest, "listener-operator.key"), operator, {
          flag: "wx",
          mode: 0o600,
        });
        const inbox = ensurePath(dest, "available");
        write(path.join(inbox, m.digest + ".json"), artifact);
        write(path.join(inbox, "latest.json"), {
          digest: m.digest,
          version: m.version,
        });
      }
      for (const f of [
        ...shared,
        "install.ps1",
        "sync-node.ps1",
        "listener-launch.mjs",
        "listener-watch.mjs",
        "listener-task.ps1",
        "README.md",
      ]) {
        fs.writeFileSync(
          path.join(dest, f),
          artifact.archive[f === "labctl.mjs" ? "listener-launch.mjs" : f],
          { flag: "wx" },
        );
      }
    }
  }
} else {
  check(process.argv[2] === home);
  const m = installed(home, current(home));
  await import(
    pathToFileURL(localPath(home, "versions", m.digest, "labctl.mjs"))
  );
}
