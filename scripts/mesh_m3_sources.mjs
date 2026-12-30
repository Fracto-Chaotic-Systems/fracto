import { createHash } from "node:crypto";
import { create_window_reader_v3 } from "@fracto/sdk/terrain/Window.js";
import { validate_tile_data } from "@fracto/sdk/FractoTileGeometry.js";

import { ensure, roots } from "./mesh_m3_launch.js";
export async function sourceCheck(get, warm) {
  const index = await get("tile_availability?short_codes=" + roots.join(","));
  ensure(
    typeof index.source_id === "string" &&
      index.source_id.length > 0 &&
      roots.every((c) => typeof index.availability?.[c] === "boolean"),
    "Incomplete availability response",
  );
  const codes = roots.filter((c) => index.availability[c]);
  ensure(codes.length > 0, "No level-3 coverage");
  const result = {
    codes,
    missing: roots.filter((c) => !index.availability[c]),
  };
  if (!warm) return result;
  const reader = create_window_reader_v3({
    source_generation: "remote-default",
    capacity: 32,
    has: (c) => codes.includes(c),
    read_tile: async (c) => {
      const t = await get("tile?short_code=" + c);
      ensure(
        t.short_code === c && t.source_id === index.source_id,
        "Tile index changed at " + c,
      );
      validate_tile_data(t.tile_data);
      return t.tile_data;
    },
  });
  const hash = createHash("sha256");
  for (const code of codes) {
    const { metadata } = await reader(code);
    hash.update(code + " " + metadata.window_sha256 + "\n");
  }
  return { ...result, windows: hash.digest("hex") };
}

if (import.meta.filename === process.argv[1]) {
  const get = async (route) => {
    const response = await fetch("http://127.0.0.1:3004/" + route, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    ensure(response.ok, route + " HTTP " + response.status);
    return response.json();
  };
  console.log(
    JSON.stringify(await sourceCheck(get, process.argv[2] === "warm")),
  );
}
