/** Align local producers without a coordinator or a longer capture window. */
export function telemetry_schedule(
  period,
  callback,
  { now = Date.now, set = setTimeout, clear = clearTimeout } = {},
) {
  if (!Number.isSafeInteger(period) || period < 1 || period > 60000)
    throw new TypeError("Invalid telemetry timer period");
  let timer,
    stopped = false;
  const arm = () => {
    timer = set(tick, period - (((now() % period) + period) % period));
    timer.unref?.();
  };
  const tick = () => {
    if (stopped) return;
    arm();
    callback();
  };
  arm();
  return () => {
    stopped = true;
    clear(timer);
  };
}
