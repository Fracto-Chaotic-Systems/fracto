// Offline benchmark analysis; never part of an application request path.
import fs from "node:fs/promises";
import path from "node:path";
const root = path.resolve(process.argv[2] || "");
if (!process.argv[2])
  throw Error("Supply a representative benchmark run directory");
const output = [];
async function visit(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await visit(filename);
    else if (entry.name.endsWith(".cpuprofile")) {
      const p = JSON.parse(await fs.readFile(filename, "utf8")),
        nodes = new Map(p.nodes.map((n) => [n.id, n])),
        parents = new Map();
      for (const n of p.nodes)
        for (const id of n.children || []) parents.set(id, n.id);
      const self = new Map(),
        inclusive = new Map();
      for (let i = 0; i < (p.samples || []).length; i++) {
        const ms = (p.timeDeltas?.[i] || 1000) / 1000,
          seen = new Set();
        let id = p.samples[i];
        const n = nodes.get(id),
          key =
            n.callFrame.functionName +
            " " +
            n.callFrame.url.split("/").at(-1) +
            ":" +
            (n.callFrame.lineNumber + 1);
        self.set(key, (self.get(key) || 0) + ms);
        while (id) {
          const node = nodes.get(id),
            file = node.callFrame.url.split("/").at(-1);
          if (file && !seen.has(file)) {
            seen.add(file);
            inclusive.set(file, (inclusive.get(file) || 0) + ms);
          }
          id = parents.get(id);
        }
      }
      const top = (map) =>
        [...map]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 30)
          .map(([name, ms]) => ({ name, ms: Math.round(ms * 100) / 100 }));
      output.push({
        threadCpuMs: p.threadCpuUsage
          ? (p.threadCpuUsage.user + p.threadCpuUsage.system) / 1000
          : null,
        profile: path.relative(root, filename),
        durationMs: (p.endTime - p.startTime) / 1000,
        self: top(self),
        inclusive: top(inclusive),
      });
    }
  }
}
await visit(root);
await fs.writeFile(
  path.join(root, "profile-summary.json"),
  JSON.stringify(output, null, 2),
);
for (const row of output) console.log(JSON.stringify(row));
