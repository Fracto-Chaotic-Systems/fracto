import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { gunzipSync } from "node:zlib";
import { decode_terrain_bytes_v2 } from "@fracto/sdk/terrain/MeshV2.js";
import { ensure, labs, roots, web, digest } from "./mesh_m3_launch.js";

// Operator check from any lab workstation. GETs only, no Docker or checkout
// access on either server. Read each asset exactly as a simulator would.
export async function verifyReplicas(request = fetch) {
  async function get(host, path) {
    const origin = web(host);
    const res = await request(origin + "/api/tiles/" + path, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Origin: origin, "X-Fracto-Mesh-Client": randomUUID() },
    });
    ensure(res.ok, host + " " + path + " HTTP " + res.status);
    return res;
  }
  const [a, b] = await Promise.all(
    labs.map(async (host) => (await get(host, "mesh-production")).json()),
  );
  const s = a.fresh;
  ensure(
    s?.first === 3 &&
      s.last === 3 &&
      digest(s.release) &&
      same(s, b.fresh) &&
      same(a.assigned_levels, [3]) &&
      same(b.assigned_levels, []),
    "Expected the same level-3 flight with .98 as owner",
  );
  const codes = roots.filter((code) => !s.missing_roots.includes(code));
  ensure(
    codes.length > 0 && codes.length === s.counts[3],
    "Unexpected level-3 coverage",
  );
  for (const [i, p] of [a, b].entries()) {
    ensure(
      p.replication?.settings.enabled &&
        p.replication.settings.direction === (i ? "receive" : "send") &&
        !p.job &&
        !p.assignment_pending &&
        p.queue.paused &&
        !p.invalid &&
        !p.stale,
      labs[i] + " expected paused healthy replication",
    );
  }
  const stats = a.replication.stats;
  ensure(
    stats.pending === 0 &&
      stats.conflicts === 0 &&
      [a, b].every((p) => p.ready === codes.length),
    "Replication incomplete " +
      JSON.stringify({
        owner: a.ready,
        replica: b.ready,
        expected: codes.length,
        stats,
      }),
  );
  let bytes = 0;
  const hash = createHash("sha256");
  for (const code of codes) {
    const [left, right] = await Promise.all(
      labs.map(async (host) =>
        Buffer.from(await (await get(host, "meshes/" + code)).arrayBuffer()),
      ),
    );
    ensure(left.equals(right), "Replica differs at " + code);
    const { metadata } = await decode_terrain_bytes_v2(
      gunzipSync(left, { maxOutputLength: 16 * 1024 * 1024 }),
    );
    ensure(
      metadata.short_code === code &&
        metadata.namespace === s.namespace &&
        metadata.source_generation === s.source,
      "Unexpected mesh " + code,
    );
    hash.update(code).update(createHash("sha256").update(left).digest());
    bytes += left.length;
  }
  return {
    level: 3,
    matched: codes.length,
    bytes,
    sha256: hash.digest("hex"),
    stats,
  };
}
if (import.meta.filename === process.argv[1]) {
  verifyReplicas()
    .then(console.log)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
