import FractoColors from "../FractoColors.js";

// Standard canvas colors, sampled once per texel. Missing samples stay
// transparent. A missing surface vertex can still have a valid color.
export function terrain_pixels_v2({ patterns, tones }) {
  if (patterns.length !== 65536 || tones.length !== 65536)
    throw Error("Invalid terrain colors");
  const rgba = new Uint8ClampedArray(4 * 65536);
  for (let i = 0; i < 65536; i++) {
    const pattern = patterns[i],
      tone = tones[i],
      offset = i * 4;
    if (pattern === -2147483648) continue;
    if (pattern === 0) {
      rgba.fill(tone, offset, offset + 3);
    } else {
      // CSS hsl(abs-pattern hue, 80%, 100 - tone %).
      const hue = FractoColors.pattern_hue(Math.abs(pattern)) / 30;
      const light = Math.max(0, 1 - tone / 100);
      const chroma = 0.8 * Math.min(light, 1 - light);
      for (let channel = 0; channel < 3; channel++) {
        const k = (hue + 12 - 4 * channel) % 12;
        rgba[offset + channel] = Math.round(
          255 * (light - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
        );
      }
    }
    rgba[offset + 3] = 255;
  }
  return rgba;
}
