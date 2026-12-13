import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { build_browser_mesh } from "@fracto/sdk/terrain/BrowserMesh.js";
import { decode_terrain_gzip } from "@fracto/sdk/terrain/Decode.js";
import { build_terrain_tile } from "@fracto/sdk/terrain/Mesh.js";
import {
  encode_terrain_mesh,
  terrain_namespace,
} from "@fracto/sdk/terrain/Cache.js";
import {
  validate_mesh_source,
  validate_mesh_envelope,
} from "@fracto/sdk/terrain/Validation.js";

const sparse = Array.from({ length: 256 }, (_, x) =>
  Array.from({ length: 256 }, (_, y) =>
    (x + y) % 17 ? [x - y, 1 + x * y] : null,
  ),
);
test("sparse v1 output matches pre-extraction decompressed bytes", async () => {
  const { compressed } = await build_browser_mesh(sparse, {
    short_code: "010",
  });
  assert.equal(
    createHash("sha256").update(gunzipSync(compressed)).digest("hex"),
    "dd35196176be9a5b5370eecfda6fc968a850cf40221bbf9c1027961dc81c848e",
  );
});
for (const [name, tile] of Object.entries({
  sparse,
  dense: Array.from({ length: 256 }, () => Array(256).fill([1, 1000001])),
})) {
  test(
    name + " browser result passes simulator and sync validation",
    async () => {
      const identity = { source_generation: "test" };
      const metadata = {
        short_code: "010",
        namespace: terrain_namespace(identity),
        ...identity,
      };
      const mesh = build_terrain_tile(tile);
      const server = encode_terrain_mesh(mesh, metadata);
      const result = await build_browser_mesh(tile, metadata, {
        preview: true,
      });
      const bytes = Buffer.from(result.compressed);
      assert.equal(result.raw_bytes, server.raw_bytes);
      assert.deepEqual(gunzipSync(bytes), gunzipSync(server.compressed));
      const decoded = await decode_terrain_gzip(bytes);
      assert.equal(result.geometry.metadata.short_code, metadata.short_code);
      assert.equal(
        result.geometry.metadata.maximum_height,
        decoded.metadata.maximum_height,
      );
      for (const key of ["positions", "uvs", "indices"])
        assert.deepEqual(result.geometry[key], decoded[key]);
      for (const key of [
        "positions",
        "indices",
        "uvs",
        "patterns",
        "iterations",
      ])
        assert.deepEqual(decoded[key], mesh[key]);
      validate_mesh_envelope(bytes, "010", identity);
      assert.equal(
        validate_mesh_source(bytes, "010", tile, identity).recovered,
        false,
      );
    },
  );
}
test("reject malformed, empty and nonfinite sources", async () => {
  for (const tile of [
    [],
    Array(256).fill(Array(256).fill(null)),
    Array(256).fill(Array(256).fill([1, Infinity])),
  ])
    await assert.rejects(build_browser_mesh(tile, {}), /Terrain source/);
});
