import * as THREE from "three";
import SimulatorMeshScene from "./SimulatorMeshScene.js";
import { decode_terrain_gzip } from "./Decode.js";

const post = async (path, data) => {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw Error(await response.text());
  return response.json();
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(640, 360);
  document.body.append(renderer.domElement);
  const gl = renderer.getContext(),
    debug = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = debug
    ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
    : "unknown";
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(45, 640 / 360, 0.01, 10);
  const terrain = new SimulatorMeshScene(scene, renderer, { attach() {} });
  const mesh = await decode_terrain_gzip(
    await (await fetch("/reference")).arrayBuffer(),
  );
  const { bounds, short_code } = mesh.metadata;
  const region = {
    focal_point: {
      x: (bounds.left + bounds.right) / 2,
      y: (bounds.top + bounds.bottom) / 2,
    },
    scope: bounds.right - bounds.left,
    aspect_ratio: 1,
  };
  const pixels = new Uint8Array(256 * 256 * 4);
  pixels.fill(210);
  terrain.install(
    {
      plan: {
        region,
        tiles: [
          { short_code, bounds, instances: [{ bounds, mirror_y: false }] },
        ],
      },
      items: [{ ...mesh, short_code, key: short_code, pixels }],
    },
    false,
  );
  let frames = [],
    last = 0;
  function render(t) {
    camera.position.set(0.15 * Math.sin(t / 1200), 0.85, 0.7);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    if (last) frames.push(t - last);
    last = t;
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
  await delay(1200);
  if (!frames.length || !renderer.info.render.triangles)
    throw Error("No terrain frames");
  for (;;) {
    const config = await post("/prepare", { gpu, agent: navigator.userAgent });
    if (config.done) return;
    const clients = Array.from(
      { length: config.clients },
      () => new Worker("./client.js", { type: "module" }),
    );
    const stats = [];
    await post("/start", {});
    frames = [];
    last = 0;
    clients.forEach((worker, i) => {
      worker.onmessage = (e) => (stats[i] = e.data);
      worker.postMessage({ id: i + 1, run: config.run });
    });
    const reads = [];
    let running = true;
    const read = async () => {
      while (running) {
        const t = performance.now();
        const res = await fetch("/read", { cache: "no-store" });
        if (!res.ok) throw Error("Read failure");
        await res.arrayBuffer();
        reads.push(performance.now() - t);
        await delay(200);
      }
    };
    const reading = read();
    await post("/finish", {});
    running = false;
    clients.forEach((w) => w.terminate());
    await reading;
    if (gl.isContextLost() || !frames.length) throw Error("Rendering failed");
    await post("/record", {
      frames,
      reads,
      stats,
      triangles: renderer.info.render.triangles,
    });
  }
}
main().catch((e) => post("/error", { message: String(e), stack: e.stack }));
