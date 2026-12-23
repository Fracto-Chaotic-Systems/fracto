import { create_tone_builder_v3 } from "@fracto/sdk/terrain/TonesV3.js";
import { terrain_namespace } from "@fracto/sdk/terrain/Cache.js";
import {
  check_mesh_identity,
  MESH_SYNC_VERSION,
  WINDOW_SYNC_VERSION,
} from "@fracto/sdk/terrain/SyncProtocol.js";
import {
  matches_peer_validation,
  mesh_validation_receipt,
} from "@fracto/sdk/terrain/PeerValidation.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  inventory_profile,
  store_profile,
  TERRAIN_MESH_PROFILE as v1,
  TERRAIN_MESH_PROFILE_V2 as v2,
  TERRAIN_MESH_PROFILE_V3 as v3,
} from "@fracto/sdk/terrain/Profile.js";
import { stable_json } from "@fracto/sdk/terrain/Identity.js";
import {
  create_window_reader,
  create_window_reader_v3,
  window_hashes_v3,
  tone_layout_v3,
} from "@fracto/sdk/terrain/Window.js";
import { pack_terrain_mesh } from "@fracto/sdk/terrain/Pack.js";
import { build_terrain_tile } from "@fracto/sdk/terrain/Mesh.js";
import { derive_terrain_geometry_v2 } from "@fracto/sdk/terrain/GeometryV2.js";
import {
  pack_terrain_mesh_v2,
  decode_terrain_bytes_v2,
} from "@fracto/sdk/terrain/MeshV2.js";
import {
  pack_terrain_mesh_v3,
  decode_terrain_bytes_v3,
  decode_terrain_gzip_v3,
  validate_mesh_source_v3,
} from "@fracto/sdk/terrain/MeshV3.js";
import {
  encode_terrain_mesh_v3,
  decode_terrain_mesh_v3,
} from "@fracto/sdk/terrain/MeshV3Node.js";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const solid = (n) => Array.from({ length: 256 }, () => Array(256).fill([0, n]));
const tile = Array.from({ length: 256 }, (_, x) =>
  Array.from({ length: 256 }, (_, y) =>
    x === y ? null : [x % 3, (x + y) / 2],
  ),
);
const options = {
  source_generation: "g2",
  has: (c) => c === "022",
  read_tile: () => tile,
};
const fixture = () => create_window_reader_v3(options)("022");

function sameSurface(a, b) {
  for (const k of ["heights", "validity", "patterns", "iterations"])
    assert.equal(sha(a[k]), sha(b[k]), k);
  for (const k of [
    "minimum_height",
    "maximum_height",
    "vertex_count",
    "triangle_count",
    "source_sha256",
  ])
    assert.equal(a.metadata[k], b.metadata[k], k);
  assert.equal(
    sha(derive_terrain_geometry_v2(a).indices),
    sha(derive_terrain_geometry_v2(b).indices),
  );
}

test("explicit profiles must be exact and v3 requires explicit selection", () => {
  assert.equal(inventory_profile({}), v1);
  assert.ok(Object.isFrozen(v3));
  assert.equal(v3.boundary_policy, v2.boundary_policy);
  for (const profile of [v1, v2, v3])
    assert.equal(
      inventory_profile({ profile: { ...profile }, terrain_profile: profile }),
      profile,
    );
  for (const profile of [
    undefined,
    null,
    { version: 2 },
    { ...v3, version: 4 },
    { ...v3, tone_radius: 1 },
    { ...v2, palette: v3.palette },
    { ...v1, extra: true },
  ])
    assert.throws(() => inventory_profile({ profile }));
  assert.throws(() => inventory_profile({ profile: v3, terrain_profile: v2 }));
  assert.equal(store_profile({terrain_profile:v3}),v3);
  assert.throws(() => create_window_reader({ ...options, profile: v3 }));
  assert.throws(() =>
    create_window_reader_v3({ ...options, terrain_profile: v2 }),
  );
});

test("legacy golden files and canonical v3 Node and Web Streams round trips", async () => {
  const old = await create_window_reader(options)("022"),
    w = await fixture();
  assert.equal(
    terrain_namespace({ source_generation: "g2", profile: v3 }),
    w.metadata.namespace,
  );
  const before = pack_terrain_mesh_v2(old),
    raw = pack_terrain_mesh_v3(w);
  assert.equal(
    sha(pack_terrain_mesh(build_terrain_tile(tile), {})),
    "872ad4cd162ce494e7215c56a6799f382d154687095e407306223d4748fdc192",
  );
  assert.equal(old.metadata.namespace, "6d822eec440d1ead708f9cd055881f2c");
  assert.equal(
    old.metadata.window_sha256,
    "800cca83c065700197f2f5186c7880d584594cb14bf7d05d2c58185940ea553d",
  );
  assert.equal(
    sha(before),
    "144a15d6015d3bf903a3da79265199533083936b433495566bb861604f5891d5",
  );
  assert.equal(w.metadata.namespace, "0a5f0469e3532f8e3c27f910a9475287");
  assert.equal(
    w.metadata.window_sha256,
    "46ad437db9cd70470703c158eb2f3d90718e6726804ce72e31b384afd45af2a9",
  );
  assert.equal(
    sha(raw),
    "35d7809bc269c82e1d2533bb2959857390834df53e868d4132e3eb5c3646ab85",
  );
  const { compressed, raw_bytes } = encode_terrain_mesh_v3(w);
  assert.equal(raw_bytes, raw.length);
  assert.equal(
    sha(compressed),
    "66931d2dff9cb92326c62dd2dbe24b8667df08730b294cfc1f3f5fc8015e35c0",
  );
  assert.equal(sha(gunzipSync(compressed)), sha(raw));
  const node = await decode_terrain_mesh_v3(compressed, (b) =>
    createHash("sha256").update(b).digest(),
  );
  const web = await decode_terrain_gzip_v3(compressed);
  assert.deepEqual(web.metadata, node.metadata);
  sameSurface(node, web);
  assert.equal(sha(web.tones), sha(node.tones));
  sameSurface(await decode_terrain_bytes_v2(before), node);
  await validate_mesh_source_v3(raw, w);
  await assert.rejects(decode_terrain_bytes_v3(before));
  await assert.rejects(decode_terrain_bytes_v2(raw));
});

test("maximal level-34 header and offset-selected halo reproduce the v2 surface", async () => {
  const code = "0".repeat(32) + "30";
  const input = {
    source_generation: "x".repeat(128),
    has: () => true,
    read_tile: (c) => (c === code ? tile : solid(parseInt(c.slice(-3), 4) + 1)),
  };
  const w = await create_window_reader_v3(input)(code),
    old = await create_window_reader(input)(code);
  assert.equal(w.metadata.neighbor_mask, 0xffffff);
  assert.equal(old.metadata.neighbor_mask, 255);
  assert.deepEqual(
    [6, 7, 8, 11, 12, 15, 16, 17].map((i) => w.metadata.slots[i]),
    old.metadata.slots,
  );
  assert.throws(() => tone_layout_v3(code + "0"));
  const { compressed } = encode_terrain_mesh_v3(w);
  const mesh = await decode_terrain_gzip_v3(compressed);
  assert.equal(mesh.metadata.byte_length, 1124432);
  assert.equal(sha(mesh.tones), sha(create_tone_builder_v3()(w)));
  sameSurface(mesh, await decode_terrain_bytes_v2(pack_terrain_mesh_v2(old)));
  sameSurface(mesh, await decode_terrain_mesh_v3(compressed));
});

test("only bit 23 present, changed outer source invalidates identity even at identical tones", async () => {
  const read = async (missing) => {
    const outer = solid(9);
    if (missing) outer[10][20] = null;
    return create_window_reader_v3({
      ...options,
      has: (c) => ["000", "030"].includes(c),
      read_tile: (c) => (c === "030" ? outer : solid(9)),
    })("000");
  };
  const a = await read(false),
    b = await read(true);
  assert.equal(a.metadata.neighbor_mask, 1 << 23);
  assert.equal(a.metadata.namespace, b.metadata.namespace);
  assert.notEqual(a.metadata.window_sha256, b.metadata.window_sha256);
  const raw = pack_terrain_mesh_v3(a),
    x = await decode_terrain_bytes_v3(raw),
    y = await decode_terrain_bytes_v3(pack_terrain_mesh_v3(b));
  await assert.rejects(
    decode_terrain_bytes_v3(
      await forge(raw, (h) => {
        h.slots[23].source_sha256 = b.metadata.slots[23].source_sha256;
      }),
    ),
  );
  sameSurface(x, y);
  assert.equal(sha(x.tones), sha(y.tones));
  await assert.rejects(validate_mesh_source_v3(raw, b), /mismatch/);
});

const headerLength = (b) =>
  new DataView(b.buffer, b.byteOffset).getUint32(8, true);
const start = (n) => 16 + 8 * Math.ceil(n / 8);
async function forge(raw, mutate) {
  const h = JSON.parse(
    new TextDecoder().decode(raw.subarray(16, 16 + headerLength(raw))),
  );
  await mutate(h);
  const header = new TextEncoder().encode(stable_json(h));
  const result = new Uint8Array(start(header.length) + h.byte_length);
  result.set(raw.subarray(0, 16));
  new DataView(result.buffer).setUint32(8, header.length, true);
  result.set(header, 16);
  result.set(raw.subarray(start(headerLength(raw))), start(header.length));
  return result;
}
test("reject wrong identity, layout, masks and self-hashed forged centre aliases", async () => {
  const w = await fixture(),
    raw = pack_terrain_mesh_v3(w);
  const i = w.metadata.slots.findIndex((s) => s?.short_code === "022");
  assert.ok(i >= 0);
  for (const mutate of [
    (h) => (h.namespace = "0".repeat(32)),
    (h) => (h.window_sha256 = "0".repeat(64)),
    (h) => (h.source_generation = "new"),
    (h) => h.bounds.left++,
    (h) => (h.profile.tone_radius = 1),
    (h) => (h.terrain_profile = v2),
    (h) => (h.histogram = []),
    (h) => (h.attributes.tones.extra = true),
    (h) => (h.neighbor_mask += 2 ** 24),
    (h) => (h.neighbor_mask += 0.5),
    (h) => h.slots.push(null),
    (h) => h.slots.pop(),
    (h) => (h.slots[i].extra = true),
    (h) => (h.slots[i].short_code = "012"),
    (h) => (h.slots[i].mirror_y = false),
    (h) => (h.slots[i].source_sha256 = "f".repeat(64)),
    (h) => {
      h.slots[i] = null;
      h.neighbor_mask = 0;
    },
    (h) => h.attributes.tones.offset++,
    (h) => h.attributes.iterations.length--,
  ]) {
    const forged = await forge(raw, async (h) => {
      mutate(h);
      if (
        !h.terrain_profile &&
        h.profile.tone_radius === 2 &&
        stable_json(h.slots) !== stable_json(w.metadata.slots)
      )
        Object.assign(h, await window_hashes_v3(h));
    });
    await assert.rejects(
      decode_terrain_bytes_v3(forged),
      undefined,
      String(mutate),
    );
  }
});
test("bounded decoders reject truncation, corrupt attributes and oversized payloads", async () => {
  const w = await fixture(),
    raw = pack_terrain_mesh_v3(w);
  const {
    metadata: { attributes },
  } = await decode_terrain_bytes_v3(raw);
  const offset = start(headerLength(raw));
  for (const name of Object.keys(attributes)) {
    const broken = raw.slice();
    broken[offset + attributes[name].offset] ^= 1;
    await assert.rejects(decode_terrain_bytes_v3(broken), undefined, name);
  }
  for (const i of [
    12,
    offset + attributes.validity.offset + attributes.validity.bytes,
  ]) {
    const broken = raw.slice();
    broken[i] = 1;
    await assert.rejects(decode_terrain_bytes_v3(broken));
  }
  const changed = raw.slice();
  changed[offset + attributes.tones.offset + 1] ^= 1;
  await assert.rejects(validate_mesh_source_v3(changed, w), /mismatch/);
  await assert.rejects(decode_terrain_bytes_v3(raw.slice(0, -1)));
  const oversized = raw.slice();
  new DataView(oversized.buffer).setUint32(8, 65537, true);
  await assert.rejects(decode_terrain_bytes_v3(oversized));
  for (const bad of [
    gzipSync(raw).subarray(0, -5),
    gzipSync(new Uint8Array(16 + 65536 + 1124432 + 1)),
  ]) {
    await assert.rejects(decode_terrain_mesh_v3(bad));
    await assert.rejects(decode_terrain_gzip_v3(bad));
  }
});

test("staged v3 is ineligible for existing sync protocols and peer validation", async () => {
  const { metadata } = await fixture();
  for (const version of [MESH_SYNC_VERSION, WINDOW_SYNC_VERSION]) {
    assert.throws(
      () => check_mesh_identity({ ...metadata, version }),
      /mesh_catalog_incompatible/,
    );
  }
  const record = { sha256: "a".repeat(64), bytes: 100 };
  const receipt = mesh_validation_receipt("022", record, metadata);
  assert.equal(
    matches_peer_validation(receipt, "022", record, metadata),
    false,
  );
  assert.throws(() => pack_terrain_mesh({}, metadata), /profile/);
});
