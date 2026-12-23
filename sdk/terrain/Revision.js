import { resolve_terrain_profile } from "./Profile.js";
// Staged consumers keep one complete selection visible until its replacement
// is ready. A stale response cannot reinstall an older selection.
export function same_inventory_revision(plan, summary) {
  if (plan.profile || summary.profile) {
    try {
      if (
        resolve_terrain_profile(plan.profile) !==
        resolve_terrain_profile(summary.profile)
      )
        return false;
    } catch {
      return false;
    }
  }
  return (
    plan.namespace === summary.namespace &&
    plan.inventory_epoch === summary.inventory_epoch &&
    plan.inventory_revision === summary.revision
  );
}

export function watch_mesh_revision(plan, read, refresh, interval = 2000) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  async function poll() {
    try {
      const summary = await read({ signal, cache: "no-store" });
      if (signal.aborted) return;
      if (!same_inventory_revision(plan, summary)) {
        refresh();
        return;
      }
    } catch {
      // Keep the last complete view during a temporary service outage.
    }
    if (!signal.aborted) timer = setTimeout(poll, interval);
  }
  timer = setTimeout(poll, interval);
  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}
