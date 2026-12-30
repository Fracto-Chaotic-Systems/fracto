import { constants, gunzipSync } from "node:zlib";
import { window_codec } from "./WindowCodec.js";
import { MAX_COMPACT_BYTES } from "./CompactMesh.js";
import { same_window, current_window } from "./Dependencies.js";
import { createHash } from "node:crypto";
const fail = (code) => Object.assign(new Error(code), { code, status: 409 });
export const numerical_source_sha256 = (source) =>
  createHash("sha256").update(JSON.stringify(source)).digest("hex");

// Only online v3 receives opt in. An independent audit always reads fresh samples.
const receivingReaders = new WeakMap();
/** Accept a mesh on the word of a trusted peer (ADR-0038). The caller has
 * compared the bytes with the SHA-256 the peer sent and authenticated its
 * receipt. Only the header is unpacked. Its window must agree with the local
 * coverage and every digest recorded here; digests not seen before are learned
 * from it, without reading a numerical tile or the geometry.
 */
export async function accept_peer_mesh(bytes, code, store, record) {
  const index = store.window_index;
  const codec = window_codec(store.inventory.profile);
  let header = null;
  try {
    for (let n = 16384; !header; n *= 4) {
      header = await codec.header(
        gunzipSync(bytes.subarray(0, n), {
          finishFlush: constants.Z_SYNC_FLUSH,
          maxOutputLength: MAX_COMPACT_BYTES,
        }),
      );
      if (!header && n >= bytes.length) throw Error();
    }
    if (bytes.readUInt32LE(bytes.length - 4) !== header.raw_bytes) throw Error();
  } catch {
    throw fail("invalid_mesh_file");
  }
  const { metadata } = header;
  if (
    metadata.short_code !== code ||
    metadata.namespace !== store.inventory.namespace ||
    metadata.source_generation !== store.source_identity.source_generation ||
    !same_window(record, metadata)
  )
    throw fail("mesh_source_mismatch");
  const offered = new Map(
    [metadata, ...metadata.slots.filter(Boolean)].map((s) => [
      s.short_code,
      s.source_sha256,
    ]),
  );
  if (!index.matches(code, metadata, offered)) throw fail("mesh_window_mismatch");
  const learn = index.bulk ?? index.observe;
  await Promise.all(
    [...offered]
      .filter(([c]) => !index.digest(c))
      .map(async ([c, sha]) => learn?.(c, sha)),
  );
  store.assert_window(code, metadata);
  return { bytes, metadata, recovered: false };
}
// The caller verifies the transport SHA-256 and authenticates peer receipts.
// Even trusted transfers must agree with the actual header and active coverage.
export async function validate_window_mesh(
  bytes,
  code,
  store,
  {
    record,
    trusted = false,
    read_tile,
    reuse_sources = false,
    peerValidated = false,
  } = {},
) {
  const index = store.window_index;
  const codec = window_codec(store.inventory.profile);
  let raw, metadata;
  try {
    raw = gunzipSync(bytes, {
      maxOutputLength: codec.work === 3 ? MAX_COMPACT_BYTES : 16 * 1024 * 1024,
    });
    ({ metadata } = await codec.decode(raw));
  } catch {
    throw fail("invalid_mesh_file");
  }
  if (
    metadata.short_code !== code ||
    metadata.namespace !== store.inventory.namespace ||
    metadata.source_generation !== store.source_identity.source_generation ||
    (record && !same_window(record, metadata))
  )
    throw fail("mesh_source_mismatch");
  // A replica can first encounter sources in this window. The final
  // assert_window still checks the full local identity before publication.
  const learning = !trusted && index.indexed?.(code) && index.has(code);
  if (!learning && !current_window(index, code, metadata))
    throw fail("mesh_window_mismatch");
  const replica = peerValidated && codec.work === 3 && reuse_sources;
  if (!trusted && !(replica && current_window(index, code, metadata))) {
    let window;
    try {
      const reuse =
        reuse_sources && codec.work === 3 && typeof index.digest === "function";
      let cached = reuse && receivingReaders.get(store);
      if (
        !cached ||
        cached.index !== index ||
        cached.read_tile !== read_tile ||
        cached.namespace !== metadata.namespace
      ) {
        const reader = codec.reader({
          ...(reuse && { capacity: 128, cache_bytes: 128 * 1024 * 1024 }),
          source_generation: metadata.source_generation,
          has: (c) => index.has(c),
          read_tile,
          expected_digest:
            index.observe ?? (reuse ? (c) => index.digest(c) : undefined),
        });
        cached = { reader, index, read_tile, namespace: metadata.namespace };
        if (reuse) receivingReaders.set(store, cached);
      }
      if (replica) {
        // Never learn a numerical digest from the mesh. The independent
        // snapshot comparison below also checks coverage and slot order.
        const codes = new Set([
          code,
          ...metadata.slots.filter(Boolean).map((s) => s.short_code),
        ]);
        await Promise.all(
          [...codes]
            .filter((c) => index.has(c) && !index.digest(c))
            .map((c) => cached.reader.resolve(c)),
        );
      } else window = await cached.reader(code);
    } catch {
      throw fail("mesh_source_unavailable");
    }
    try {
      if (!replica) await codec.validate(raw, window);
    } catch {
      throw fail("mesh_content_mismatch");
    }
  }
  store.assert_window(code, metadata);
  return { bytes, metadata, recovered: false };
}
