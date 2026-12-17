/** Private persistent control stream. No workload telemetry or instrumented fetch. */
export function watch_telemetry_demand({
  collector,
  token,
  fetcher = fetch,
  update,
}) {
  let stopped = false,
    abort,
    retry,
    deadline,
    state = { active: false },
    acknowledged;
  const disable = () => {
    clearTimeout(deadline);
    update({ active: false, interrupted: !!state.active });
  };
  async function connect() {
    if (stopped) return;
    abort = new AbortController();
    try {
      const response = await fetcher(
        new URL("/internal/telemetry/v1/demand", collector),
        {
          headers: { "x-fracto-telemetry-token": token },
          signal: abort.signal,
        },
      );
      if (!response.ok) throw Error("demand_unavailable");
      let buffer = "";
      const decoder = new TextDecoder();
      for await (const bytes of response.body) {
        if (stopped) return;
        buffer += decoder.decode(bytes, { stream: true });
        if (buffer.length > 8192) throw Error("demand_bound");
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const next = JSON.parse(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
          if (
            typeof next.active !== "boolean" ||
            !/^[a-f0-9-]{36}$/.test(next.id) ||
            !Number.isSafeInteger(next.expiresAt)
          )
            throw Error("invalid_demand");
          clearTimeout(deadline);
          if (next.active && next.expiresAt <= Date.now()) {
            disable();
            continue;
          }
          state = next;
          update(next);
          if (next.active) {
            deadline = setTimeout(
              disable,
              Math.min(2500, next.expiresAt - Date.now()),
            );
            deadline.unref();
            if (acknowledged !== next.id) {
              const url = new URL(
                "/internal/telemetry/v1/demand-ready",
                collector,
              );
              url.searchParams.set("id", next.id);
              const ack = await fetcher(url, {
                method: "POST",
                headers: { "x-fracto-telemetry-token": token },
                signal: AbortSignal.any([
                  abort.signal,
                  AbortSignal.timeout(1500),
                ]),
              });
              if (!ack.ok) throw Error("demand_not_ready");
              acknowledged = next.id;
            }
          } else acknowledged = undefined;
        }
      }
      throw Error("demand_closed");
    } catch {
      if (stopped) return;
      disable();
      state = { active: false };
      acknowledged = undefined;
      retry = setTimeout(connect, 1000);
      retry.unref();
    }
  }
  void connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(deadline);
    abort?.abort();
    disable();
  };
}
