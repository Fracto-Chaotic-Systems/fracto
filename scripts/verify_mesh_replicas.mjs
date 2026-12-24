import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { gunzipSync } from "node:zlib";
import { decode_terrain_bytes_v3 } from "@fracto/sdk/terrain/MeshV3.js";
import { decode_terrain_bytes_v2 } from "@fracto/sdk/terrain/MeshV2.js";
import { ensure, labs, roots, web, digest } from "./mesh_m3_launch.js";

// Operator check from any lab workstation. GETs only, no Docker or checkout
// access on either server. Read each asset exactly as a simulator would.
export async function verifyReplicas(request = fetch, level = 3) {
  ensure(
    Number.isInteger(level) && level >= 3 && level <= 34,
    "Expected level 3 through 34",
  );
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
  const s = a.fresh,
    v3 = s?.schema === 3;
  ensure(
    s?.first === 3 &&
      s.last >= level &&
      s.last <= (v3 ? 34 : 5) &&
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
  if (v3 && level >= 6) {
    const [left, right] = await Promise.all(
      labs.map(async (host) =>
        (await get(host, "mesh-work/admitted-coverage?level=" + level)).json(),
      ),
    );
    ensure(
      same(left, right) &&
        left.namespace === s.namespace &&
        left.level === level,
      "Admitted coverage differs",
    );
    if (level > 10) {
      ensure(
        typeof left.shortcodes === "string" &&
          left.shortcodes.length === level * s.counts[level],
        "Unexpected coverage length",
      );
      for (let i = 0; i < left.shortcodes.length; i += level) {
        const code = left.shortcodes.slice(i, i + level);
        ensure(
          /^[01][0-3]+$/.test(code) && (!i || code > codes.at(-1)),
          "Invalid admitted code",
        );
        codes.push(code);
      }
    } else {
      const bits = Buffer.from(left.bitmap, "base64");
      ensure(
        bits.length === (2 * 4 ** (level - 1)) / 8,
        "Unexpected admitted bitmap",
      );
      for (let i = 0; i < bits.length * 8; i++)
        if (bits[i >> 3] & (1 << (i & 7)))
          codes.push(i.toString(4).padStart(level, "0"));
    }
  } else if (level > 3) {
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
  }
  if (level > 3) {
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
        Buffer.from(
          await (
            await get(
              host,
              "meshes/" +
                code +
                (v3 ? "?profile=3&namespace=" + s.namespace : ""),
            )
          ).arrayBuffer(),
        ),
      ),
    );
    ensure(left.equals(right), "Replica differs at " + code);
    const { metadata } = await (
      v3 ? decode_terrain_bytes_v3 : decode_terrain_bytes_v2
    )(gunzipSync(left, { maxOutputLength: 16 * 1024 * 1024 }));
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
