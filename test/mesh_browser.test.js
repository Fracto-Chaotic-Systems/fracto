import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { build_browser_mesh } from "@fracto/sdk/terrain/BrowserMesh.js";
import { decode_terrain_gzip_v3 } from "@fracto/sdk/terrain/MeshV3.js";
import { create_window_reader_v3 } from "@fracto/sdk/terrain/Window.js";
import { window_source_json } from "@fracto/sdk/terrain/WindowWork.js";
import { encode_window_mesh } from "@fracto/sdk/terrain/Cache.js";

const sparse = Array.from({ length: 256 }, (_, x) =>
  Array.from({ length: 256 }, (_, y) =>
    (x + y) % 17 ? [x - y, 1 + x * y] : null,
  ),
);
for (const [name, tile] of Object.entries({
  sparse,
  dense: Array.from({ length: 256 }, () => Array(256).fill([1, 1000001])),
})) {
  test(
    name + " browser result passes simulator and sync validation",
    async () => {
      const window = await create_window_reader_v3({
        source_generation: "test", has: code => code === "010",
        read_tile: () => tile, retain_json: true,
      })("010");
      const {metadata} = window;
      const server = encode_window_mesh(window);
      const result = await build_browser_mesh(JSON.parse(window_source_json(window)), metadata, {preview:true});
      const bytes = Buffer.from(result.compressed);
      assert.equal(result.raw_bytes, server.raw_bytes);
      assert.deepEqual(gunzipSync(bytes), gunzipSync(server.compressed));
      const decoded = await decode_terrain_gzip_v3(bytes);
      assert.equal(result.geometry.metadata.short_code, metadata.short_code);
      assert.equal(
        result.geometry.metadata.maximum_height,
        decoded.metadata.maximum_height,
      );
      for (const key of ["patterns", "tones"])
        assert.deepEqual(result.geometry[key], decoded[key]);
      assert.equal(decoded.metadata.window_sha256, metadata.window_sha256);
    },
  );
}
test("reject malformed, empty and nonfinite sources", async () => {
  for (const tile of [
    [],
    Array(256).fill(Array(256).fill(null)),
    Array(256).fill(Array(256).fill([1, Infinity])),
  ])
    await assert.rejects(build_browser_mesh(tile, {}), /Expected v3 mesh work/);
});
