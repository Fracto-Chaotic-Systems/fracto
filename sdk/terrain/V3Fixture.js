// Node test fixtures for isolated tiles. Real builds require a pinned snapshot.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { stable_json } from "./Identity.js";
import { terrain_namespace } from "./Cache.js";
import { terrain_samples } from "./Geometry.js";
import { derive_terrain_geometry_v2 } from "./GeometryV2.js";
import { build_terrain_geometry_v3 } from "./GeometryV3.js";
import { tone_layout_v3 } from "./Window.js";
import { TERRAIN_MESH_PROFILE_V3 as profile } from "./Profile.js";
import { pack_geometry_v3 } from "./MeshV3.js";

const hash = (text) => createHash("sha256").update(text).digest("hex");

export function fixture_geometry(source, short_code = "00") {
  const center = {
    ...terrain_samples(source),
    source_sha256: hash(JSON.stringify(source)),
  };
  const slots = tone_layout_v3(short_code).slots.map((slot) =>
    slot?.short_code === short_code
      ? { ...slot, source_sha256: center.source_sha256 }
      : null,
  );
  const surface = build_terrain_geometry_v3({
    metadata: { short_code, slots, source_sha256: center.source_sha256 },
    tiles: new Map([[short_code, center]]),
  });
  return {
    ...surface,
    ...derive_terrain_geometry_v2(surface),
    source,
    short_code,
  };
}

export function fixture_file(geometry, options) {
  const { short_code, source_generation = "fixture", variant } = options;
  const { bounds, slots } = tone_layout_v3(short_code);
  let neighbor_mask = 0;
  const mesh =
    geometry.short_code !== short_code &&
    slots.some((s) => s?.short_code === short_code)
      ? fixture_geometry(geometry.source, short_code)
      : geometry;
  const { source_sha256 } = mesh;
  for (let i = 0; i < slots.length; i++) {
    if (slots[i]?.short_code !== short_code) slots[i] = null;
    else {
      slots[i].source_sha256 = source_sha256;
      neighbor_mask |= 1 << i;
    }
  }
  const metadata = {
    short_code,
    profile,
    source_generation,
    source_sha256,
    slots,
    neighbor_mask,
    bounds,
    namespace: options.namespace ?? terrain_namespace({ source_generation }),
    window_sha256: hash(stable_json({ short_code, source_sha256, slots })),
  };
  const compressed = gzipSync(pack_geometry_v3(mesh, metadata));
  // Distinguish equivalent gzip representations in replacement tests.
  if (variant)
    compressed.writeUInt32LE(parseInt(hash(variant).slice(0, 8), 16), 4);
  return { compressed };
}
