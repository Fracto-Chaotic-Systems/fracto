import fs from "node:fs";
import path from "node:path";
import { createPublicKey } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  check,
  write,
  bounded,
  localPath,
  hash,
} from "../deploy/lab-host/common.mjs";
import {
  bundleVersion,
  files,
  buildArtifact,
  verifyArtifact,
  signApplication,
  verifyApplication,
  ensurePath,
  newer,
} from "../deploy/lab-host/listener.mjs";
import { verifyOrigins } from "./runtime_release.js";
import { confirm_main, verify_sources } from "./push_check.js";

export function committedTools(root, commit) {
  return Object.fromEntries(
    files.map((file) => {
      const data = execFileSync(
        "git",
        ["show", commit + ":deploy/lab-host/" + file],
        { cwd: root, encoding: "utf8" },
      );
      check(
        data ===
          fs
            .readFileSync(localPath(root, "deploy", "lab-host", file), "utf8")
            .replaceAll("\r\n", "\n"),
        "uncommitted-management-code",
      );
      return [file, data];
    }),
  );
}
export function prepareBundle(dir, archive, commits) {
  const key = fs.readFileSync(localPath(dir, "listener.key"));
  const publisher = createPublicKey(key).export({ format: "jwk" });
  const slot = path.join(dir, bundleVersion + ".json");
  const artifact = fs.existsSync(slot)
    ? bounded(localPath(dir, bundleVersion + ".json"), 2 ** 21)
    : buildArtifact(archive, commits, key);
  const meta = verifyArtifact(artifact, publisher);
  check(
    meta.version === bundleVersion &&
      meta.archive === hash(JSON.stringify(archive)),
    "listener-version-already-used",
  );
  return {
    artifact,
    meta,
    published: fs.existsSync(slot),
    publish(home) {
      if (!fs.existsSync(slot))
        fs.writeFileSync(slot, JSON.stringify(artifact), {
          flag: "wx",
          flush: true,
        });
      check(
        verifyArtifact(bounded(slot, 2 ** 21), publisher).digest ===
          meta.digest,
      );
      const inbox = ensurePath(home, "available");
      const dest = path.join(inbox, meta.digest + ".json");
      if (!fs.existsSync(dest)) write(dest, artifact);
      check(
        verifyArtifact(
          bounded(localPath(inbox, meta.digest + ".json"), 2 ** 21),
          publisher,
        ).digest === meta.digest,
      );
      const latest = path.join(inbox, "latest.json");
      let state = "available";
      if (fs.existsSync(latest)) {
        const previous = bounded(latest);
        if (previous.digest === meta.digest) state = "unchanged";
        else check(
          newer(meta.version, previous.version),
          "listener-release-regression",
        );
      }
      if (state === "available") write(latest, { version: meta.version, digest: meta.digest });
      // Always publish the checked application, even when reusing the listener.
      const packet = signApplication(commits, key);
      const { release } = verifyApplication(packet, publisher);
      const out = ensurePath(home, "applications");
      const file = path.join(out, release + ".json");
      if (!fs.existsSync(file)) write(file, packet);
      verifyApplication(bounded(localPath(out, release + ".json"), 8192), publisher, release);
      write(path.join(out, "latest.json"), packet);
      return state;
    },
  };
}
export function listenerPublisher(root, commits, env = process.env) {
  const dir = env.FRACTO_LISTENER_PUBLISHER,
    home = env.FRACTO_LISTENER_INBOX;
  if (!dir && !home) return;
  for (const p of [dir, home]) {
    check(p && path.isAbsolute(p) && fs.realpathSync.native(p) === p);
    const rel = path.relative(root, p);
    check(
      path.isAbsolute(rel) || rel.startsWith(".." + path.sep),
      "external-listener-store-required",
    );
  }
  check(
    dir !== home &&
      !dir.startsWith(home + path.sep) &&
      !home.startsWith(dir + path.sep),
  );
  verifyOrigins(root);
  const bundle = prepareBundle(
    dir,
    committedTools(root, commits.fracto),
    commits,
  );
  return {
    ...bundle,
    publish() {
      verify_sources(root, commits);
      verifyOrigins(root);
      confirm_main(root, commits);
      try {
        console.log(
          "Listener " +
            bundleVersion +
            " " +
            bundle.publish(home) +
            " " +
            bundle.meta.digest,
        );
      } catch (e) {
        throw Error(
          "Application push verified. Listener publication pending. Retry push:repos. " +
            e.message,
        );
      }
    },
  };
}
