import MeshGenerator from "./MeshGenerator.js";
import { TERRAIN_MESH_PROFILE } from "./Profile.js";
import { stable_json } from "./Identity.js";

self.onmessage = ({ data: { id, run } }) => {
  const client = new MeshGenerator({
    worker: () => new Worker("./BrowserMesh.worker.js", { type: "module" }),
    profile: (value) =>
      stable_json(value) === stable_json(TERRAIN_MESH_PROFILE),
    request: async (path, method, signal, body) => {
      const res = await fetch("/work/" + path, {
        method,
        body,
        signal,
        headers: {
          "x-test-user": String(id),
          "x-run": run,
          ...(body ? { "Content-Type": "application/octet-stream" } : {}),
        },
      });
      if (!res.ok) throw Object.assign(Error(), { status: res.status });
      return res.status === 204 ? {} : res.json();
    },
    notify: (state) => {
      if (state.stage === "savedTile" || state.stage === "retry")
        postMessage(state);
    },
  });
  client.start();
};
