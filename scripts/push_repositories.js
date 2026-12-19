// Plan every push before spending time on checks or changing a remote.
//   node scripts/push_repositories.js        (npm run push:repos)
import { spawnSync } from "node:child_process";
import path from "node:path";
import {listenerPublisher} from "./listener_release.js";
import {publisher} from "./runtime_release.js";
import { repository_inventory } from "./repository_inventory.js";
import { checked_ref, check_workspace, confirm_main, main_remote, revisions, verify_sources } from "./push_check.js";

const color = process.stdout.isTTY;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const heading = (text) => paint("1;36", text);
const quiet = (text) => paint("2", text);

/** git with captured output; throws with git's message on failure. */
export function git(directory, args, { show = false, env } = {}) {
  const result = spawnSync(
    "git",
    [
      "-C",
      directory,
      ...(show && color ? ["-c", "color.ui=always"] : []),
      ...args,
    ],
    show ? { stdio: "inherit", env } : { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      `git ${args.join(" ")} failed: ${
        result.stderr?.trim() ||
        result.stdout?.trim() ||
        `exit ${result.status}`
      }`,
    );
  return show ? "" : result.stdout.trim();
}

/** Local tag names missing from `git ls-remote --tags` output. */
export function tags_missing_on_remote(local_tags, remote_listing) {
  const remote = new Set(
    remote_listing
      .split(/\r?\n/)
      .map((line) => line.split(/\s+/)[1] ?? "")
      .filter((ref) => ref.startsWith("refs/tags/"))
      .map((ref) => ref.slice(10).replace(/\^\{\}$/, "")),
  );
  return local_tags.filter((tag) => !tag.startsWith("fracto-checked/") && !remote.has(tag));
}

const lines = (text) => text.split(/\r?\n/).filter(Boolean);

function plan_push({ name, directory }, index, count) {
  console.log("");
  console.log(
    heading(`[${index}/${count}] ${name}`) +
      quiet(`  ${path.relative(process.cwd(), directory) || "."}`),
  );
  const branch = git(directory, ["branch", "--show-current"]);
  if (!branch)
    throw new Error(`${name}: detached HEAD; check out a branch first`);
  const upstream = git(directory, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    "@{upstream}",
  ]);
  const remote = upstream.slice(0, upstream.indexOf("/"));
  if (!remote) throw new Error(`${name}: invalid upstream ${upstream}`);
  git(directory, ["fetch", "--quiet", remote]);
  const ahead = lines(
    git(directory, ["log", "--oneline", "--decorate", `${upstream}..HEAD`]),
  );
  const behind = lines(git(directory, ["rev-list", `HEAD..${upstream}`]));
  const tags = tags_missing_on_remote(
    lines(git(directory, ["tag", "--list"])),
    git(directory, ["ls-remote", "--tags", remote]),
  );
  console.log(
    `  ${branch} -> ${upstream}  head ${git(directory, ["rev-parse", "--short", "HEAD"])}`,
  );
  if (behind.length)
    throw new Error(`${name} is behind ${upstream}. Update before pushing.`);
  if (git(directory, ["status", "--porcelain"]))
    throw new Error(`${name} has uncommitted files`);
  if (!ahead.length && !tags.length) {
    console.log(quiet("  unchanged: nothing to push"));
  }
  return { name, directory, remote, branch, ahead, tags };
}

function push_repository({ name, directory, remote, branch, ahead, tags }, env) {
  if (ahead.length) {
    console.log(`  ${ahead.length} commit(s) to push:`);
    ahead.forEach((line) => console.log(`    ${line}`));
    git(directory, ["push", remote, `HEAD:refs/heads/${branch}`], {
      show: true, env,
    });
  }
  if (tags.length) {
    console.log(`  ${tags.length} new tag(s): ${tags.join(", ")}`);
    git(directory, ["push", remote, ...tags.map((tag) => `refs/tags/${tag}`)], {
      show: true, env,
    });
  }
  return { name, commits: ahead.length, tags: tags.length };
}

export function push_repositories(repositories, before_push = () => undefined) {
  const plans = repositories.map((repo, i) => plan_push(repo, i + 1, repositories.length));
  const env = before_push(plans);
  const results = [];
  plans.forEach((repository) => {
    try {
      results.push(push_repository(repository, env));
    } catch (error) {
      console.error(
        paint("1;31", `\nStopped at ${repository.name}: ${error.message}`),
      );
      console.error(
        `Pushed before stopping: ${results.map((r) => r.name).join(", ") || "none"}`,
      );
      process.exitCode = 1;
      throw error;
    }
  });
  console.log("");
  console.log(heading("Summary"));
  for (const r of results)
    console.log(
      `  ${r.name.padEnd(22)} ${
        r.commits || r.tags
          ? `${r.commits} commit(s), ${r.tags} tag(s) pushed`
          : quiet("unchanged")
      }`,
    );
  return results;
}

// Keep the two publication outboxes independent. A failed listener delivery
// must not prevent caching the checked application event for a cheap retry.
export function publish_checked_updates(event, listener, checked) {
  const failures = [];
  for (const [name, publisher] of [["runtime", event], ["listener", listener]]) {
    if (!publisher) continue;
    try {
      if (name === "runtime") publisher.publish(checked);
      else publisher.publish();
    } catch (error) {
      failures.push(name + " publication pending. " + error.message);
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}

export function deploy_after_push(marker, signed, env=process.env, spawn=spawnSync) {
  if (env.FRACTO_AUTO_DEPLOY !== "1") return;
  const home = path.join(env.LOCALAPPDATA, "FractoLabH1");
  const release = marker.split("/").at(-1);
  if (!signed || !/^refs\/tags\/fracto-checked\/[0-9a-f]{64}$/.test(marker) ||
      !path.isAbsolute(home) || env.FRACTO_RUNTIME_INBOX !== path.join(home,"releases"))
    throw new Error("Automatic deployment requires the signed coordinator inbox");
  const result = spawn(process.execPath,[path.join(home,"labctl.mjs"),home,"routine",release],
    {stdio:"inherit",windowsHide:true});
  if (result.error || result.status !== 0)
    throw new Error("Published. Automatic deployment incomplete. Inspect coordinator status before recovery.");
}

export function coordinated_push(root) {
  const repositories = repository_inventory(root);
  const commits = revisions(root);
  const main = repositories.every(({directory}) => git(directory, ["branch", "--show-current"]) === "main");
  if (main) repositories.forEach(main_remote);
  else if (repositories.some(({directory}) => git(directory, ["branch", "--show-current"]) === "main"))
    throw new Error("Mixed main and feature branches. Align the checkouts before pushing.");
  // Only child Git processes receive the checked set. Standalone pushes run their own gate.
  const marker = checked_ref(commits);
  const listener = main && listenerPublisher(root,commits);
  const event = main && publisher(root,commits,process.env.FRACTO_RUNTIME_PUBLISHER);
  const env = {...process.env, FRACTO_PUSH_SET: marker};
  // Publish the root last so its CI run can see the updated services.
  const order = [...repositories.slice(1), repositories[0]];
  let checked = false;
  const results = push_repositories(order, plans => {
    if ((!event || event.cached) && plans.every(plan => !plan.ahead.length && !plan.tags.length)) {
      if (!main || git(root, ["ls-remote", "--refs", main_remote(repositories[0]), marker]) === commits.fracto + "\t" + marker)
        return;
    }
    verify_sources(root, commits);
    check_workspace(root, commits);
    checked = true;
    return env;
  });
  if (main && checked) {
    verify_sources(root, commits);
    confirm_main(root, commits, false);
    git(root, ["push", main_remote(repositories[0]), commits.fracto + ":" + marker], {show: true, env});
    console.log("Verified main revisions published at " + marker);
  }
  publish_checked_updates(event, listener, checked);
  if (main && checked) deploy_after_push(marker, !!event);
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    coordinated_push(path.resolve(import.meta.dirname, ".."));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
