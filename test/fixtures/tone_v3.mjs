// Deterministic numerical samples for the G1 preview oracle. Each fixture
// spans an entire tile, with the same boundary values on adjacent tiles.
export function tone_fixture(seed) {
  const patterns = new Int32Array(65536);
  const iterations = new Float64Array(65536);
  for (let i = 0; i < patterns.length; i++) {
    const x = i % 256,
      y = i >> 8;
    const edge = !x || !y || x === 255 || y === 255;
    const n = (x % 255) + (y % 255);
    patterns[i] = [0, -1, 2, -3, 7][n % 5];
    iterations[i] = edge ? 50.5 : ((x * 11 + y * 17) % 31) + seed * 9.25;
    if (!edge && i % 7 === 0) iterations[i] *= -1;
    if (!edge && i % 53 === 0) {
      patterns[i] = -2147483648;
      iterations[i] = NaN;
    }
  }
  return { patterns, iterations };
}

export function tone_fixtures() {
  return new Map(
    [
      "000",
      "001",
      "002",
      "003",
      "010",
      "020",
      "022",
      "023",
      "031",
      "032",
      "033",
      "100",
      "101",
      "122",
      "133",
    ].map((code, i) => [code, tone_fixture(i)]),
  );
}
