/** One explicit opt-in controls both producer spooling and collector recording. */
export function telemetry_recording(env = process.env) {
  const mode = env.FRACTO_TELEMETRY_RECORDING || "memory";
  if (!["memory", "durable"].includes(mode))
    throw new TypeError("Invalid telemetry recording mode");
  const retentionSeconds = Number(
    env.FRACTO_TELEMETRY_MEMORY_RETENTION_SECONDS || 60,
  );
  if (!Number.isSafeInteger(retentionSeconds) || retentionSeconds !== 60)
    throw new TypeError("Invalid telemetry memory retention");
  return { mode, durable: mode === "durable", retentionSeconds };
}
