import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { gunzipSync } from "node:zlib";
import { decode_terrain_bytes_v2 } from "@fracto/sdk/terrain/MeshV2.js";
import { ensure, labs, roots, web, digest } from "./mesh_m3_launch.js";

// Operator check from any lab workstation. GETs only, no Docker or checkout
// access on either server. Read each asset exactly as a simulator would.
export async function verifyReplicas(request = fetch, level = 3) {
  ensure([3, 4, 5].includes(level), "Expected level 3, 4 or 5");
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
      s.last >= level &&
      s.last <= 5 &&
      digest(s.release) &&
      same(s, b.fresh) &&
      same(
        a.assigned_levels,
        Array.from({ length: s.last - 2 }, (_, i) => i + 3),
      ) &&
      same(b.assigned_levels, []),
    "Expected the same admitted flight with .98 as owner",
  );
  const proof = s.extensions?.find((x) => x.level === level);
  const codes =
    level === 3 ? roots.filter((code) => !s.missing_roots.includes(code)) : [];
  if (level > 3) {
    const all = Array.from({ length: 2 * 4 ** (level - 1) }, (_, n) =>
      n.toString(4).padStart(level, "0"),
    );
    for (let start = 0; start < all.length; start += 32) {
      const page = all.slice(start, start + 32);
      const [x, y] = await Promise.all(
        labs.map(async (ip) =>
          (
            await get(ip, "tile_availability?short_codes=" + page.join(","))
          ).json(),
        ),
      );
      for (const code of page) {
        ensure(
          typeof x.availability?.[code] === "boolean" &&
            x.availability[code] === y.availability?.[code],
          "Index differs at " + code,
        );
        if (x.availability[code]) codes.push(code);
      }
    }
    ensure(
      createHash("sha256")
        .update(codes.join("\n") + "\n")
        .digest("hex") === proof?.coverage,
      "Index coverage differs",
    );
  }
  ensure(
    codes.length > 0 && codes.length === s.counts[level],
    "Unexpected level coverage",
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
      [a, b].every(
        (p) => p.ready === Object.values(s.counts).reduce((x, y) => x + y, 0),
      ),
    "Replication incomplete " +
      JSON.stringify({
        owner: a.ready,
        replica: b.ready,
        expected: Object.values(s.counts).reduce((x, y) => x + y, 0),
        stats,
      }),
  );
  const windows = createHash("sha256");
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
    windows.update(code + " " + metadata.window_sha256 + "\n");
    hash.update(code).update(createHash("sha256").update(left).digest());
    bytes += left.length;
  }
  if (level > 3)
    ensure(windows.digest("hex") === proof.windows, "Window digest differs");
  return {
    level,
    matched: codes.length,
    bytes,
    sha256: hash.digest("hex"),
    stats,
  };
}
if (import.meta.filename === process.argv[1]) {
  verifyReplicas(fetch, Number(process.argv[2] ?? 3))
    .then(console.log)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
