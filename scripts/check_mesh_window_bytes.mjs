// In-memory C4 portability check. Run on each build host before cutover.
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { create_window_reader_v3 } from "@fracto/sdk/terrain/Window.js";
import { encode_window_mesh } from "@fracto/sdk/terrain/Cache.js";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = create_window_reader_v3({
  source_generation: "c4-portability",
  has: () => true,
  read_tile: (code) =>
    Array.from({ length: 256 }, (_, x) =>
      Array.from({ length: 256 }, (_, y) =>
        (x + y) % 23 ? [(x % 3) - 1, Number(code) + x * 13 + y] : null,
      ),
    ),
});

const expected = {
  "003": "ccc9f5ff0667e89227dc1d7be8927fa502e5f1fd916f25058fc1d2a887a7dd91",
  "023": "9f7b59ab247ea42e27de43b794fdb1b21ecd5d8e10216a2686a226617a71d677",
};
for (const code of Object.keys(expected)) {
  const { compressed } = encode_window_mesh(await read(code));
  if (sha(compressed) !== expected[code]) {
    console.error("Stored bytes differ for", code);
    process.exitCode = 1;
  }
  console.log(
    JSON.stringify({
      platform: process.platform,
      node: process.version,
      zlib: process.versions.zlib,
      code,
      raw_sha256: sha(gunzipSync(compressed)),
      gzip_sha256: sha(compressed),
      gzip_bytes: compressed.length,
      header: compressed.subarray(0, 10).toString("hex"),
    }),
  );
}
