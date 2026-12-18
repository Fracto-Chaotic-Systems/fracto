// In-memory C4 portability check. Run on each build host before cutover.
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { create_window_reader } from "@fracto/sdk/terrain/Window.js";
import { encode_window_mesh } from "@fracto/sdk/terrain/Cache.js";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = create_window_reader({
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
  "003": "095ead668c13a9f50d2c8745f2617a91c1a0bc90e570e93a89233df5b8b863ba",
  "023": "f8b296c379073e39f5666a037ca64fd1f2dbf38ea5727451c3ad00dbef2a66b1",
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
