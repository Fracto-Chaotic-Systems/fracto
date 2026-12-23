import { build_terrain_surface } from "./GeometryV2.js";
import { create_tone_builder_v3 } from "./TonesV3.js";
import { tone_layout_v3 } from "./Window.js";

const tones = create_tone_builder_v3();

// Map the eight immediate offsets through the 5x5 layout (centre omitted).
const halo = [];
for (let dy = -1; dy <= 1; dy++)
  for (let dx = -1; dx <= 1; dx++) {
    const index = (dy + 2) * 5 + dx + 2;
    halo.push(index === 12 ? null : index - Number(index > 12));
  }

export function build_terrain_geometry_v3(window, timing) {
  const { tiles, metadata } = window;
  const { axis } = tone_layout_v3(metadata.short_code);
  const grid = halo.map((index) => {
    if (index === null) return tiles.get(metadata.short_code);
    const slot = metadata.slots[index];
    return slot && tiles.get(slot.short_code);
  });
  return { ...build_terrain_surface(grid, axis), tones: tones(window, timing) };
}
