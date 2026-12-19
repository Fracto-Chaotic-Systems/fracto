import fs from "node:fs";
import path from "node:path";
import { createPublicKey, createPrivateKey } from "node:crypto";
import { execFileSync } from "node:child_process";
import { bounded, check, marker, write } from "../deploy/lab-host/common.mjs";
import {
  manifestId,
  origins,
  pins,
  releaseEvent,
  verifiedEvent,
} from "../deploy/lab-host/runtime.mjs";
import { repository_inventory } from "./repository_inventory.js";
import {
  git,
  main_remote,
  confirm_main,
  verify_sources,
} from "./push_check.js";

export function verifyOrigins(root) {
  for (const repo of repository_inventory(root)) {
    const remote = main_remote(repo);
    for (const flag of [[], ["--push"]]) {
      const url = git(
        repo.directory,
        "remote",
        "get-url",
        ...flag,
        remote,
      ).replace(/\.git$/, "");
      check(
        url.toLowerCase() === origins[repo.name].toLowerCase(),
        "unexpected-publisher-origin",
      );
    }
  }
}
export function publisher(root, commits, dir) {
  if (!dir) return;
  check(path.isAbsolute(dir) && fs.realpathSync.native(dir) === dir);
  const relative = path.relative(root, dir);
  check(
    path.isAbsolute(relative) || relative.startsWith(".." + path.sep),
    "external-publisher-required",
  );
  verifyOrigins(root);
  const spec = pins(bounded(path.join(dir, "runtime.json")));
  const keyPath = path.join(dir, "publisher.key");
  check(fs.realpathSync.native(keyPath) === keyPath);
  const key = fs.readFileSync(keyPath);
  const privateKey = createPrivateKey(key);
  check(
    privateKey.asymmetricKeyType === "rsa" &&
      privateKey.asymmetricKeyDetails.modulusLength === 3072,
    "invalid-publisher-key",
  );
  const pub = createPublicKey(key).export({ format: "jwk" });
  const file = path.join(dir, marker(commits) + ".json");
  const gate = execFileSync("node", ["-p", "process.versions.node"], {
    encoding: "utf8",
  }).trim();
  check(
    gate === process.versions.node && gate === spec.node,
    "gate-node-mismatch",
  );
  const cached = fs.existsSync(file) ? bounded(file) : null;
  if (cached)
    check(
      JSON.stringify(verifiedEvent(cached, pub, commits).spec) ===
        JSON.stringify(spec),
      "release-already-pinned",
    );
  return {
    cached: !!cached,
    publish(checked) {
      check(checked || cached, "missing-checked-gate");
      verify_sources(root, commits);
      verifyOrigins(root);
      confirm_main(root, commits);
      const packet = cached ?? releaseEvent(commits, spec, key, gate);
      if (!cached) write(file, packet);
      // The local event is an outbox. An unchanged push retries delivery only.
      const destination = path.join(dir, "outbox", marker(commits) + ".json");
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      write(destination, packet);
      console.log(
        "Signed release " + manifestId(packet) + " at " + destination,
      );
      const inbox = process.env.FRACTO_RUNTIME_INBOX;
      if (inbox) deliverEvent(root, inbox, packet, pub, commits);
    },
  };
}
export function deliverEvent(root, inbox, packet, pub, commits) {
  check(path.isAbsolute(inbox) && fs.realpathSync.native(inbox) === inbox);
  const rel = path.relative(root, inbox);
  check(
    path.isAbsolute(rel) || rel.startsWith(".." + path.sep),
    "external-inbox-required",
  );
  const event = verifiedEvent(packet, pub, commits);
  const file = path.join(inbox, event.release + ".json");
  if (fs.existsSync(file)) {
    const existing = bounded(file);
    verifiedEvent(existing, pub, commits);
    check(
      manifestId(existing) === manifestId(packet),
      "conflicting-release-event",
    );
  } else write(file, packet);
  write(path.join(inbox,"latest.json"),{release:event.release,manifest:manifestId(packet)});
}
export function buildPins(commits, dir) {
  if (!dir) return;
  check(
    path.isAbsolute(dir) && fs.realpathSync.native(dir) === dir,
    "external-trust-required",
  );
  const event = bounded(path.join(dir, marker(commits) + ".json"));
  const { spec } = verifiedEvent(
    event,
    bounded(path.join(dir, "publisher.json")),
    commits,
  );
  return { manifest: manifestId(event), spec };
}
