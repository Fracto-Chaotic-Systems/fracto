// Plan every push before spending time on checks or changing a remote.
//   npm run push:repos -- mesh-preparedness
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { isDeepStrictEqual as same } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  check,
  flight,
  hash,
  jsonFile,
  localPath,
  pin,
  policy,
} from "../deploy/lab-host/common.mjs";
import {
  compatible,
  current,
  installed,
  listenerOnly,
  pinsAt,
  routineTarget,
  verifyArtifact,
} from "../deploy/lab-host/listener.mjs";

import path from "node:path";
import {listenerPublisher} from "./listener_release.js";
import {publisher} from "./runtime_release.js";
import { repository_inventory } from "./repository_inventory.js";
import { checked_ref, check_workspace, main_remote, revisions, verify_sources } from "./push_check.js";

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
export function milestone_prefix(topic) {
  if (typeof topic !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(topic) || /-v\d+$/.test(topic))
    throw new Error("Supply one lowercase milestone topic without a version, e.g. npm run push:repos -- mesh-preparedness");
  return "milestone/" + topic + "-v";
}

// ls-remote lists the peeled commit separately for annotated milestones.
const targetOf = (refs, tag) => refs.get(tag + "^{}") ?? refs.get(tag);
const refMap = listing => new Map(lines(listing).map(line => {
  const [oid, ref] = line.split("\t");
  return [ref.replace(/^refs\/tags\//, ""), oid];
}));

// A service-only change also advances the root tag. Consult every remote
// because an interrupted push may have reached only the first service.
function plan_version(plans, commits, prefix) {
  let last = 0n;
  for (const {remoteTags} of plans) {
    for (const tag of remoteTags.keys()) {
      if (!tag.startsWith(prefix)) continue;
      const suffix = tag.slice(prefix.length);
      if (!/^[1-9]\d*$/.test(suffix)) continue;
      const n = BigInt(suffix);
      if (n > last) last = n;
    }
  }
  const latest = prefix + last;
  const previous = Object.fromEntries(plans.map(p => [p.name, targetOf(p.remoteTags, latest)]));
  const complete = last > 0n && plans.every(p => previous[p.name]);
  const changed = plans.some(p => previous[p.name] !== commits[p.name]);
  // Historical annotated milestones predate the coordinated checked marker.
  const historical = plans.every(p => p.remoteTags.has(latest + "^{}"));
  if (complete && changed && !historical) {
    // Never number past a split or interrupted publication.
    const rootTags = plans.find(p => p.name === "fracto").remoteTags;
    if (rootTags.get(checked_ref(previous).slice("refs/tags/".length)) !== previous.fracto)
      throw new Error(latest + " does not match a checked release. Recover the previous push first.");
  }
  const tag = prefix + (last === 0n || (complete && changed) ? last + 1n : last);
  for (const plan of plans) {
    const {name, localTags, remoteTags} = plan;
    if (remoteTags.has(tag) && targetOf(remoteTags, tag) !== commits[name])
      throw new Error(name + ": conflicting remote tag " + tag + ". Never move a release tag.");
    if (localTags.has(tag) && localTags.get(tag) !== (remoteTags.get(tag) ?? commits[name]))
      throw new Error(name + ": conflicting local tag " + tag + ". Never move a release tag.");
    if (!remoteTags.has(tag) && !plan.tags.includes(tag)) plan.tags.push(tag);
    plan.versionTag = tag;
    plan.revision = commits[name];
  }
  return tag;
}

function create_version(plans, commits, tag) {
  for (const {directory, name, localTags, remoteTags, remote} of plans) {
    const ref = "refs/tags/" + tag;
    if (!localTags.has(tag)) {
      if (remoteTags.has(tag + "^{}")) git(directory, ["fetch", "--no-tags", remote, ref + ":" + ref]);
      else git(directory, ["tag", "--no-sign", tag, commits[name]]);
    }
    if (git(directory, ["rev-parse", ref + "^{commit}"]) !== commits[name])
      throw new Error(name + ": local tag changed during release: " + tag);
  }
}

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
  const localTags = refMap(git(directory, ["for-each-ref", "--format=%(objectname)%09%(refname)", "refs/tags/"]));
  const listing = git(directory, ["ls-remote", "--tags", remote]);
  const remoteTags = refMap(listing);
  const tags = tags_missing_on_remote([...localTags.keys()], listing);
  console.log(
    `  ${branch} -> ${upstream}  head ${git(directory, ["rev-parse", "--short", "HEAD"])}`,
  );
  if (behind.length)
    throw new Error(`${name} is behind ${upstream}. Update before pushing.`);
  if (git(directory, ["status", "--porcelain"]))
    throw new Error(`${name} has uncommitted files`);
  if (!ahead.length && !tags.length) {
    console.log(quiet("  branch up to date"));
  }
  return { name, directory, remote, branch, ahead, tags, localTags, remoteTags };
}

function push_repository({ name, directory, remote, branch, ahead, tags, revision, versionTag }, env) {
  const refs = [];
  if (ahead.length) {
    console.log(`  ${ahead.length} commit(s) to push:`);
    ahead.forEach((line) => console.log(`    ${line}`));
    refs.push(`${revision || "HEAD"}:refs/heads/${branch}`);
  }
  if (tags.length) {
    console.log(`  ${tags.length} new tag(s): ${tags.join(", ")}`);
    refs.push(...tags.map(tag => tag === versionTag ? revision + ":refs/tags/" + tag : "refs/tags/" + tag));
  }
  if (refs.length) {
    git(directory, ["push", "--atomic", "--no-follow-tags", remote, ...refs], {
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

// Only a checked main push with a configured local listener-only publisher
// can request a handoff. Neither a publication retry nor H4 grants authority.
export function listener_update_home(checked, listener, env = process.env) {
  if (!checked || !listener || env.FRACTO_LISTENER_AUTO_UPDATE === "0") return;
  check(["1", undefined].includes(env.FRACTO_LISTENER_AUTO_UPDATE), "invalid-listener-auto-update");
  const home = env.FRACTO_LISTENER_INBOX;
  if (
    !env.LOCALAPPDATA ||
    !home ||
    home !== path.join(env.LOCALAPPDATA, "FractoLabH1") ||
    !fs.existsSync(path.join(home, "listener-keys.json")) ||
    !pinsAt(home).scope
  )
    return;
  return home;
}

// Review the exact authenticated fleet locally, independently of the plan
// returned by the coordinator. Never automatically resume a partial rollout.
export async function update_managed_listener(home, bundle, transport, wait = delay) {
  const { catalog } = policy(home);
  check(listenerOnly(home, catalog.release), "listener-only-required");
  const target = verifyArtifact(bundle.artifact, pinsAt(home).publisher);
  check(target.digest === bundle.meta.digest, "unexpected-bundle");
  const before = installed(home, current(home));
  routineTarget(before, target);
  const { client, authorizeListener } = await import("../deploy/lab-host/network.mjs");
  const send = transport ?? client(home, "operator");
  const { agents } = jsonFile(home, "registry");
  const roster = [
    "coordinator",
    ...new Set([
      ...Object.keys(flight),
      ...Object.keys(agents)
        .sort()
        .filter((id) => agents[id].enabled),
    ]),
  ];
  const inspect = async (expected) => {
    const { hold, listener, release, applicationRelease } = await send("hosts", {});
    check(
      hold === "read-only" &&
        release === catalog.release &&
        applicationRelease === release &&
        listener?.available?.digest === target.digest &&
        ["idle", "succeeded"].includes(listener.state),
      "listener-unavailable-or-recovery-required",
    );
    check(
      same(
        listener.hosts.map((h) => h.id),
        roster,
      ),
      "listener-roster-changed",
    );
    return listener.hosts.map(({ id, installed: info, readiness, status }) => {
      check(
        readiness === "approval-required" &&
          compatible(target, info) &&
          info.digest === expected.digest &&
          info.version === expected.version &&
          status === (expected.digest === target.digest ? "current" : "upgrade-available"),
        "offline-held-or-mixed-listeners",
      );
      if (id !== "coordinator") check(agents[id]?.enabled, "listener-not-enrolled");
      const cert =
        id === "coordinator"
          ? pin(fs.readFileSync(localPath(home, "server.crt")))
          : agents[id].cert;
      return { id, cert, session: info.session, version: info.version, before: info.digest };
    });
  };
  const hosts = await inspect(before);
  if (before.digest === target.digest) return "current";
  const draft = await send("listenerplan", { digest: target.digest });
  const plan = draft.plan;
  check(
    draft.ok &&
      !draft.noop &&
      plan.target === target.digest &&
      plan.release === catalog.release &&
      same(plan.hosts, hosts) &&
      draft.digest === hash(JSON.stringify(plan)),
    "listener-plan-changed",
  );
  // The existing local authorizer rechecks scope, signature, policy, active
  // files, HOLD, watchdog, expiry and rollback before signing the ticket.
  const ticket = authorizeListener(home, plan, draft.digest);
  const { id, expires } = plan;
  console.log("Managed listener " + target.version + " run " + id);
  let result = await send("listenerstart", { ticket });
  for (;;) {
    check(
      result.id === id && result.operation === "listener.update" && result.target === target.digest,
      "unexpected-listener-run",
    );
    if (result.done) break;
    check(result.state === "running" && Date.now() < expires, "listener-timeout");
    await wait(3000);
    try {
      result = await send("status", { id });
    } catch (error) {
      // The coordinator restarts first. Poll only the original run.
      if (!["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ABORT_ERR"].includes(error.code))
        throw error;
    }
  }
  check(result.ok && result.state === "succeeded", "listener-handoff-blocked");
  const after = await inspect(target);
  check(
    after.every((h, i) => h.session !== hosts[i].session && h.cert === hosts[i].cert),
    "listener-restart-unverified",
  );
  return "updated";
}

export async function coordinated_push(root, topic) {
  const repositories = repository_inventory(root);
  const commits = revisions(root);
  const main = repositories.every(({directory}) => git(directory, ["branch", "--show-current"]) === "main");
  if (main) repositories.forEach(main_remote);
  else if (repositories.some(({directory}) => git(directory, ["branch", "--show-current"]) === "main"))
    throw new Error("Mixed main and feature branches. Align the checkouts before pushing.");
  if (!main && topic !== undefined) throw new Error("Milestone topics require main in every repository.");
  const prefix = main && milestone_prefix(topic);
  // Only child Git processes receive the checked set. Standalone pushes run their own gate.
  const marker = checked_ref(commits);
  const listener = main && listenerPublisher(root,commits);
  const event = main && publisher(root,commits,process.env.FRACTO_RUNTIME_PUBLISHER);
  const env = {...process.env, FRACTO_PUSH_SET: marker};
  // Publish the root last so its CI run can see the updated services.
  const order = [...repositories.slice(1), repositories[0]];
  let checked = false;
  let versionTag;
  let releasePlans;
  const results = push_repositories(order, plans => {
    if (main) {
      releasePlans = plans;
      versionTag = plan_version(plans, commits, prefix);
      console.log("Coordinated release " + versionTag);
    }
    if ((!event || event.cached) && plans.every(plan => !plan.ahead.length && !plan.tags.length)) {
      if (!main || git(root, ["ls-remote", "--refs", main_remote(repositories[0]), marker]) === commits.fracto + "\t" + marker) {
        return;
      }
    }
    verify_sources(root, commits);
    check_workspace(root, commits);
    checked = true;
    return env;
  });
  // Send pinned commits directly. Do not leave pending local tags for a
  // later unrelated topic or feature push to publish after an interruption.
  if (main) create_version(releasePlans, commits, versionTag);
  if (main && checked) {
    verify_sources(root, commits);
    // Check each branch and its tag in one remote snapshot. A failed push
    // can leave either ref missing even if the client requested atomicity.
    for (const repo of repositories) {
      const tips = refMap(git(repo.directory, ["ls-remote", main_remote(repo),
        "refs/heads/main", "refs/tags/" + versionTag, "refs/tags/" + versionTag + "^{}"]));
      if (tips.get("refs/heads/main") !== commits[repo.name])
        throw new Error(repo.name + ": remote main differs from the verified revision");
      if (targetOf(tips, versionTag) !== commits[repo.name])
        throw new Error(repo.name + ": failed to verify remote " + versionTag);
    }
    git(root, ["push", "--no-follow-tags", main_remote(repositories[0]), commits.fracto + ":" + marker], {show: true, env});
    console.log("Verified " + versionTag + " published at " + marker);
  }
  if (main) await finish_publication(marker, event, listener, checked);
  return results;
}

export async function finish_publication(
  marker,
  event,
  listener,
  checked,
  env = process.env,
  update = update_managed_listener,
) {
  publish_checked_updates(event, listener, checked);
  if (!checked) return;
  const home = listener_update_home(checked, listener, env);
  if (!home) return deploy_after_push(marker, !!event, env);
  try {
    check(env.FRACTO_AUTO_DEPLOY !== "1", "conflicting-application-deployment");
    // An immutable bundle reused by a later application release requires
    // no listener handoff or live fleet inspection.
    if (listener.published && marker !== "refs/tags/fracto-checked/" + listener.meta.release) {
      console.log("Application published. Listener " + listener.meta.version + " unchanged.");
      return;
    }
    const state = await update(home, listener);
    console.log("Managed listener " + listener.meta.version + " " + state + " across the lab.");
  } catch (error) {
    throw new Error(
      "Release published. Listener update incomplete. Inspect hosts and the run before recovery. " +
        error.message,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    if (process.argv.length > 3) throw new Error("Expected one milestone topic, e.g. npm run push:repos -- mesh-preparedness");
    await coordinated_push(path.resolve(import.meta.dirname, ".."), process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
