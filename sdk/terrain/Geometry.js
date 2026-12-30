export function terrain_samples(tile, shared = false) {
  if (
    !Array.isArray(tile) ||
    tile.length !== 256 ||
    tile.some((column) => !Array.isArray(column) || column.length !== 256)
  )
    throw new Error("Terrain source tile must be 256 by 256");
  const patterns = new Int32Array(
      shared ? new SharedArrayBuffer(256 * 256 * 4) : 256 * 256,
    ),
    iterations = new Float64Array(
      shared ? new SharedArrayBuffer(256 * 256 * 8) : 256 * 256,
    );
  patterns.fill(-2147483648);
  iterations.fill(NaN);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const sample = tile[x][y],
        index = y * 256 + x;
      if (!sample) continue;
      if (
        !Array.isArray(sample) ||
        sample.length < 2 ||
        !Number.isSafeInteger(sample[0]) ||
        sample[0] < -2147483647 ||
        sample[0] > 2147483647 ||
        !Number.isFinite(sample[1])
      )
        throw new Error("Terrain source tile contains invalid numerical data");
      patterns[index] = sample[0];
      iterations[index] = sample[1];
    }
  return { patterns, iterations };
}
