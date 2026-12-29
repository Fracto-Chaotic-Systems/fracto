import { tone_layout_v3 } from "./Window.js";

// Transport version is independent of terrain profile. Views never copy payloads.
export const BLOCK_PATH = "blocks/v1/";
export const BULK_BUILD = "v3-blocks-2", BULK_CENTRES = 24, BULK_SOURCES = 120;
export const HEADER = 256 * 1024,
  PAGE = 16 * 1024 ** 2,
  GROUP = PAGE / 2;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export function frame(header, parts, limit = PAGE) {
  const buffers = parts.map((x) =>
    x instanceof ArrayBuffer ? new Uint8Array(x) : x,
  );
  const bytes = encoder.encode(
    JSON.stringify({
      ...header,
      version: 1,
      lengths: buffers.map((x) => x.byteLength),
    }),
  );
  const length = buffers.reduce((s, x) => s + x.byteLength, 0);
  if (bytes.length > HEADER || length > limit || parts.length > 150)
    throw Error("Oversized block");
  const out = new Uint8Array(4 + bytes.length + length);
  new DataView(out.buffer).setUint32(0, bytes.length);
  out.set(bytes, 4);
  let offset = 4 + bytes.length;
  for (const b of buffers) {
    out.set(b, offset);
    offset += b.byteLength;
  }
  return out;
}
export function unframe(data, limit = PAGE) {
  const b = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
  if (n > HEADER || n + 4 > b.length || b.length - n - 4 > limit)
    throw Error("Invalid block size");
  const h = JSON.parse(decoder.decode(b.subarray(4, 4 + n)));
  if (h.version !== 1 || !Array.isArray(h.lengths) || h.lengths.length > 150)
    throw Error("Invalid block header");
  let pos = 4 + n;
  const parts = h.lengths.map((size) => {
    if (!Number.isSafeInteger(size) || size < 0 || size > b.length - pos)
      throw Error("Invalid block length");
    pos += size;
    return b.subarray(pos - size, pos);
  });
  if (pos !== b.length) throw Error("Unexpected trailing bytes");
  return { header: h, parts };
}
// A reflected placement can refer to the same physical tile as its centre.
export function dictionary(windows) {
  const sources = [],
    indices = new Map();
  const ref = (slot) => {
    if (!slot) return null;
    const { short_code, source_sha256, mirror_y } = slot;
    if (!indices.has(short_code)) {
      indices.set(short_code, sources.length);
      sources.push([short_code, source_sha256]);
    }
    const i = indices.get(short_code);
    if (sources[i][1] !== source_sha256)
      throw Error("Source changed within page");
    return mirror_y ? -1 - i : i;
  };
  const centres = windows.map(({ slots, ...m }) => {
    ref(m);
    return { ...m, slots: slots.map(ref) };
  });
  return { centres, sources };
}
export function expand({ centres, sources }) {
  if (
    !Array.isArray(centres) ||
    centres.length > BULK_CENTRES ||
    !Array.isArray(sources) ||
    sources.length > 150
  )
    throw Error("Invalid block page");
  return centres.map((m) => ({
    ...m,
    slots: m.slots.map((i) => {
      if (i === null) return null;
      if (!Number.isInteger(i)) throw Error("Invalid slot");
      const [short_code, source_sha256] = sources[i < 0 ? -1 - i : i];
      return { short_code, mirror_y: i < 0, source_sha256 };
    }),
  }));
}

// Keep compressed inputs beyond the worker's smaller decoded halo. Scope the
// cache to one namespace and source generation. Hints never establish trust.
export class BlockSources {
  entries = new Map();
  bytes = 0;
  constructor(limit = 48 * 1024 ** 2) {
    this.limit = limit;
  }
  hints(codes, decoded = [], limit = 64) {
    const known = new Map(decoded),
      hints = new Map();
    for (const code of codes) {
      for (const slot of [
        { short_code: code },
        ...tone_layout_v3(code).slots,
      ]) {
        if (!slot) continue;
        const c = slot.short_code;
        const sha = this.entries.get(c)?.sha ?? known.get(c);
        if (sha) hints.set(c, sha);
        if (hints.size === limit) return [...hints];
      }
    }
    return [...hints];
  }
  remember({ sources }, frames) {
    // Resolve every hit before admitting new entries that could evict it.
    for (const [code, sha] of sources) {
      const hit = this.entries.get(code);
      if (!frames.has(code) && hit?.sha === sha) frames.set(code, hit.bytes);
    }
    for (const [code, sha] of sources) {
      const data = frames.get(code);
      if (!data) continue;
      const old = this.entries.get(code);
      this.entries.delete(code);
      this.bytes -= old?.bytes.length ?? 0;
      if (data.length > this.limit) continue;
      const bytes = data === old?.bytes ? data : Uint8Array.from(data);
      this.entries.set(code, { sha, bytes });
      this.bytes += bytes.length;
      while (this.bytes > this.limit) {
        const first = this.entries.keys().next().value;
        this.bytes -= this.entries.get(first).bytes.length;
        this.entries.delete(first);
      }
    }
  }
}
