import { build_browser_mesh } from "./BrowserMesh.js";

self.onmessage = async ({ data: { id, tile, metadata } }) => {
  try {
    const result = await build_browser_mesh(tile, metadata);
    self.postMessage({ id, ...result }, [result.compressed]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
