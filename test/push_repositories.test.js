import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  push_repositories,
  publish_checked_updates,
  tags_missing_on_remote,
} from "../scripts/push_repositories.js";

test("checked notifications use independent outboxes and report each failure", () => {
  for (const failed of ["runtime", "listener", "both"]) {
    const calls = [];
    const publisher = (name) => ({
      publish(checked) {
        calls.push([name, checked]);
        if (failed === name || failed === "both")
          throw Error("delivery failed");
      },
    });
    assert.throws(
      () =>
        publish_checked_updates(
          publisher("runtime"),
          publisher("listener"),
          true,
        ),
      failed === "both"
        ? /runtime publication pending.*\nlistener publication pending/
        : new RegExp(failed + " publication pending"),
    );
    assert.deepEqual(calls, [
      ["runtime", true],
      ["listener", undefined],
    ]);
  }
});

const run = (cwd, ...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd, encoding: "utf8" },
  ).trim();

function repositories(t, count) {
  const root = mkdtempSync(path.join(tmpdir(), "fracto-push-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return Array.from({ length: count }, (_, i) => {
    const remote = path.join(root, `remote-${i}.git`);
    const directory = path.join(root, `repo-${i}`);
    run(root, "init", "--quiet", "--bare", "--initial-branch=main", remote);
    run(root, "clone", "--quiet", remote, directory);
    writeFileSync(path.join(directory, "a.txt"), "a");
    run(directory, "add", "a.txt");
    run(directory, "commit", "--quiet", "-m", "first");
    run(directory, "push", "--quiet", "-u", "origin", "main");
    return { name: `repo-${i}`, directory, remote };
  });
}

test("remote tag listings are compared by name, peeled tags included", () => {
  assert.deepEqual(
    tags_missing_on_remote(
      ["milestone/a-v1", "milestone/b-v1", "milestone/c-v1"],
      "1111\trefs/tags/milestone/a-v1\n2222\trefs/tags/milestone/a-v1^{}\n3333\trefs/tags/milestone/c-v1\n",
    ),
    ["milestone/b-v1"],
  );
});

test("pushes changed repositories' commits and new tags; unchanged ones are reported", (t) => {
  const [changed, tagged, unchanged] = repositories(t, 3);
  writeFileSync(path.join(changed.directory, "b.txt"), "b");
  run(changed.directory, "add", "b.txt");
  run(changed.directory, "commit", "--quiet", "-m", "second");
  run(changed.directory, "tag", "-a", "milestone/x-v1", "-m", "x");
  run(tagged.directory, "tag", "-a", "milestone/x-v1", "-m", "x");
  const results = push_repositories([changed, tagged, unchanged]);
  assert.deepEqual(
    results.map((r) => [r.name, r.commits, r.tags]),
    [
      ["repo-0", 1, 1],
      ["repo-1", 0, 1],
      ["repo-2", 0, 0],
    ],
  );
  assert.equal(
    run(changed.remote, "rev-parse", "main"),
    run(changed.directory, "rev-parse", "HEAD"),
  );
  assert.match(run(tagged.remote, "tag", "--list"), /milestone\/x-v1/);
  assert.deepEqual(
    push_repositories([changed, tagged, unchanged]).map(
      (r) => r.commits + r.tags,
    ),
    [0, 0, 0],
  );
});

test("stops at the first failing repository", (t) => {
  const [first, broken, after] = repositories(t, 3);
  writeFileSync(path.join(after.directory, "c.txt"), "c");
  run(after.directory, "add", "c.txt");
  run(after.directory, "commit", "--quiet", "-m", "never pushed");
  run(broken.directory, "checkout", "--quiet", "--detach");
  assert.throws(
    () => push_repositories([first, broken, after]),
    /detached HEAD/,
  );
  process.exitCode = 0;
  assert.notEqual(
    run(after.remote, "rev-parse", "main"),
    run(after.directory, "rev-parse", "HEAD"),
  );
});
