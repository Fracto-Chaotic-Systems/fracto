// Pushes every Fracto repository in turn: the current branch to its upstream,
// then any local tags the remote does not have yet. Runs without prompts and
// stops at the first error. Before each push it prints what will be sent
// (commits ahead of the upstream, new tags, uncommitted files), so changed and
// unchanged repositories can be checked by eye as the script runs.
//   node scripts/push_repositories.js        (npm run push:repos)
import { spawnSync } from "node:child_process";
import path from "node:path";
import { repository_inventory } from "./repository_inventory.js";

const color = process.stdout.isTTY;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const heading = (text) => paint("1;36", text);
const note = (text) => paint("33", text);
const quiet = (text) => paint("2", text);

/** git with captured output; throws with git's message on failure. */
export function git(directory, args, { show = false } = {}) {
  const result = spawnSync(
    "git",
    [
      "-C",
      directory,
      ...(show && color ? ["-c", "color.ui=always"] : []),
      ...args,
    ],
    show ? { stdio: "inherit" } : { encoding: "utf8" },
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
  return local_tags.filter((tag) => !remote.has(tag));
}

const lines = (text) => text.split(/\r?\n/).filter(Boolean);

function push_repository({ name, directory }, index, count) {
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
  const dirty = lines(git(directory, ["status", "--porcelain"]));
  console.log(
    `  ${branch} -> ${upstream}  head ${git(directory, ["rev-parse", "--short", "HEAD"])}`,
  );
  if (behind.length)
    console.log(
      note(
        `  ${behind.length} upstream commit(s) not merged here; the push will be refused`,
      ),
    );
  if (dirty.length)
    console.log(
      note(`  ${dirty.length} uncommitted file(s) stay local (not pushed)`),
    );
  if (!ahead.length && !tags.length) {
    console.log(quiet("  unchanged: nothing to push"));
    return { name, commits: 0, tags: 0 };
  }
  if (ahead.length) {
    console.log(`  ${ahead.length} commit(s) to push:`);
    ahead.forEach((line) => console.log(`    ${line}`));
    git(directory, ["push", remote, `HEAD:refs/heads/${branch}`], {
      show: true,
    });
  }
  if (tags.length) {
    console.log(`  ${tags.length} new tag(s): ${tags.join(", ")}`);
    git(directory, ["push", remote, ...tags.map((tag) => `refs/tags/${tag}`)], {
      show: true,
    });
  }
  return { name, commits: ahead.length, tags: tags.length };
}

export function push_repositories(repositories = repository_inventory()) {
  const results = [];
  repositories.forEach((repository, i) => {
    try {
      results.push(push_repository(repository, i + 1, repositories.length));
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

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("push_repositories.js")
) {
  try {
    push_repositories();
  } catch {
    process.exit(1);
  }
}
