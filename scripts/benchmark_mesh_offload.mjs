import {gzipSync} from "node:zlib";
import {build_terrain_tile} from "@fracto/sdk/terrain/Mesh.js";
import {encode_terrain_mesh} from "@fracto/sdk/terrain/Cache.js";

for (const kind of ["flat", "gradient", "noisy"]) {
  let seed = 42;
  const tile = Array.from({length:256}, (_,x) => Array.from({length:256}, (_,y) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return kind === "flat" ? [1,10] : kind === "gradient" ? [1,x+y+1] : [seed%31,1+(seed>>>12)%100000];
  }));
  const builds = [], encodes = [];
  let mesh, encoded;
  for (let i = 0; i < 8; i++) {
    const start = performance.now();
    mesh = build_terrain_tile(tile);
    const middle = performance.now();
    encoded = encode_terrain_mesh(mesh, {short_code:"0123"});
    if (i) {
      builds.push(middle-start);
      encodes.push(performance.now()-middle);
    }
  }
  const median = values => values.sort((a,b)=>a-b)[3].toFixed(1);
  const heights = mesh.positions.filter((_,i)=>i%3===1);
  console.log({kind, build_ms:median(builds), encode_ms:median(encodes),
    source_gzip:gzipSync(JSON.stringify(tile)).length, mesh_gzip:encoded.compressed.length,
    heights_gzip:gzipSync(heights).length});
}
