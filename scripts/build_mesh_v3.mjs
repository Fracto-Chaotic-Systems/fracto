// Offline one-window portability check. No connection to a live store.
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  read_work_window,
  WINDOW_WORK_VERSION_V3,
} from "@fracto/sdk/terrain/WindowWork.js";
import { encode_window_mesh } from "@fracto/sdk/terrain/Cache.js";

const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw Error("Usage: node scripts/build_mesh_v3.mjs work.json output.gz");
const source = JSON.parse(await fs.readFile(input, "utf8"));
if (source?.work_version !== WINDOW_WORK_VERSION_V3)
  throw Error("Expected v3 work");
const window = await read_work_window(source, source.metadata);
const { compressed, ...details } = encode_window_mesh(window);
await fs.writeFile(output, compressed, { flag: "wx" });
console.log(
  JSON.stringify({
    ...details,
    namespace: window.metadata.namespace,
    sha256: createHash("sha256").update(compressed).digest("hex"),
    bytes: compressed.length,
    maxRSSKiB: process.resourceUsage().maxRSS,
  }),
);
