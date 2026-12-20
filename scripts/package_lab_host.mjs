// Package tools independently of the installed Fracto image. Pin only
// committed checked code, including when working on the next release.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { confirm_main, checked_ref, git } from "./push_check.js";
import { repository_inventory } from "./repository_inventory.js";
import {
  marker,
  operations,
  workflows,
  version,
  scripts,
  check,
  hash,
  write,
} from "../deploy/lab-host/common.mjs";

import { files as tools, bundleVersion } from "../deploy/lab-host/listener.mjs";
import { listenerPublisher } from "./listener_release.js";
const root = path.resolve(import.meta.dirname, "..");
Object.assign(process.env, {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "Never",
  GIT_HTTP_LOW_SPEED_LIMIT: "1",
  GIT_HTTP_LOW_SPEED_TIME: "15",
});
const commits = Object.fromEntries(
  repository_inventory(root).map(({ name, directory }) => [
    name,
    git(directory, "rev-parse", "HEAD"),
  ]),
);
const release = marker(commits);
check(checked_ref(commits) === "refs/tags/fracto-checked/" + release);
confirm_main(root, commits);
const files = Object.fromEntries(
  scripts.map((name) => {
    const source = execFileSync(
      "git",
      ["show", commits.fracto + ":scripts/" + name],
      { cwd: root, encoding: "utf8" },
    );
    return [name, hash(source.replaceAll("\r\n", "\n"))];
  }),
);
const base = path.join(root, "tmp");
fs.mkdirSync(base, { recursive: true });
const out = fs.mkdtempSync(path.join(base, "lab-host-" + bundleVersion + "-"));
const signed = listenerPublisher(root, commits);
if (signed) {
  check(signed.published, "publish-signed-bundle-with-push-repos-first");
  write(path.join(out, "bundle.json"), signed.artifact);
}
for (const file of tools) {
  const content = signed
    ? signed.artifact.archive[file]
    : fs.readFileSync(path.join(root, "deploy", "lab-host", file), "utf8");
  fs.writeFileSync(path.join(out, file), content);
}
// Outside the listener archive so managed updates cannot grant local consent.
const setup = "install_frozen_deployment.ps1";
fs.writeFileSync(
  path.join(out, setup),
  execFileSync("git", ["show", commits.fracto + ":scripts/" + setup], {
    cwd: root,
  }),
);
write(path.join(out, "catalog.json"), {
  version,
  operations,
  workflows,
  commits,
  release,
  scripts: files,
});
console.log(
  JSON.stringify({ directory: out, release, bundleVersion, signed: !!signed }),
);
