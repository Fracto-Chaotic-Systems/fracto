import fs from "node:fs";
import path from "node:path";
import child from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

// Loaded with --import in the installed upgrade controller process only.
// Keep its capture, rehearsal, rollback and registry logic. A legacy request
// to build the application becomes a read of the pinned local image.
export function handoffCommand(bin, args, image) {
  const name = path.win32
    .basename(String(bin))
    .toLowerCase()
    .replace(/\.exe$/, "");
  const docker = name === "docker";
  const compose =
    (docker && args[0] === "compose") || name === "docker-compose";
  const node = name === "node";
  const script = node && path.win32.basename(String(args[0]));
  const build =
    (docker &&
      (args[0] === "build" ||
        (["image", "buildx"].includes(args[0]) && args[1] === "build"))) ||
    (compose && args.includes("build")) ||
    (node &&
      (script === "build_windows_image.js" ||
        (script === "production_release.js" && args[1] === "build")));
  if (build) {
    const tag = args.findIndex((a) => a === "--tag" || a === "-t");
    if (
      (tag >= 0 && args[tag + 1] !== "fracto:local") ||
      args.some((a) => a.startsWith("--tag=") && a !== "--tag=fracto:local") ||
      (script === "build_windows_image.js" && args[1] && args[1] !== "prod")
    )
      throw Error("Unexpected managed build target");
    return [
      "docker",
      ["image", "inspect", "--format", "{{.Id}}", image],
      "reuse",
    ];
  }
  if (compose && args.includes("up") && !args.includes("--no-build"))
    throw Error("Managed compose up requires --no-build");
  const stage = docker
    ? [
        "inspect",
        "save",
        "run",
        "start",
        "stop",
        "tag",
        "create",
        "rename",
        "logs",
        "exec",
        "wait",
        "rm",
        "volume",
        "compose",
      ].find((x) => args.includes(x)) || "docker"
    : node
      ? "node"
      : "other";
  return [bin, args, stage];
}

export function installHandoff(image, report) {
  if (!/^sha256:[0-9a-f]{64}$/.test(image))
    throw Error("Missing prepared image");
  for (const method of ["spawn", "spawnSync", "execFile", "execFileSync"]) {
    const original = child[method];
    const wrapped = function (bin, ...rest) {
      const [command, args, stage] = handoffCommand(
        bin,
        Array.isArray(rest[0]) ? rest[0] : [],
        image,
      );
      if (stage === "reuse") rest[0] = args;
      const start = performance.now();
      const done = () => report(stage, Math.round(performance.now() - start));
      let async = false;
      try {
        const result = original.call(this, command, ...rest);
        if (result?.once) {
          async = true;
          result.once("close", done);
        }
        return result;
      } finally {
        if (!async) done();
      }
    };
    if (method === "execFile") {
      wrapped[promisify.custom] = (...args) => {
        let proc;
        const promise = new Promise((resolve, reject) => {
          proc = wrapped(...args, (error, stdout, stderr) =>
            error
              ? reject(Object.assign(error, { stdout, stderr }))
              : resolve({ stdout, stderr }),
          );
        });
        promise.child = proc;
        return promise;
      };
    }
    child[method] = wrapped;
  }
  syncBuiltinESMExports();
}

if (process.env.FRACTO_HANDOFF_IMAGE) {
  const image = process.env.FRACTO_HANDOFF_IMAGE;
  const log = process.env.FRACTO_HANDOFF_LOG;
  delete process.env.FRACTO_HANDOFF_LOG;
  // No child inherits the preload flag. The mount adapter also checks the
  // candidate before either rehearsal or promotion.
  installHandoff(image, (stage, ms) => {
    if (log) {
      try {
        fs.appendFileSync(log, JSON.stringify([stage, ms]) + "\n");
      } catch {
        /* optional timings */
      }
    }
  });
}
