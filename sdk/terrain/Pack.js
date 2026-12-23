import { stable_json } from "./Identity.js";
import { TERRAIN_MESH_PROFILE, inventory_profile } from "./Profile.js";
const encoder = new TextEncoder();
const MAGIC = "FTMESH01";
const TYPES = {
  positions: Float32Array,
  uvs: Float32Array,
  indices: Uint32Array,
  patterns: Int32Array,
  iterations: Float64Array,
};
const align = (length) => Math.ceil(length / 8) * 8;
export function pack_terrain_mesh(mesh, metadata) {
  return pack_mesh_attributes(mesh, metadata, TERRAIN_MESH_PROFILE, TYPES);
}

export function pack_mesh_attributes(mesh, metadata, profile, types) {
  if (
    metadata &&
    (Object.hasOwn(metadata, "profile") ||
      Object.hasOwn(metadata, "terrain_profile")) &&
    inventory_profile(metadata) !== profile
  )
    throw Error("Contradictory mesh packing profile");
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1)
    throw new Error("Terrain binary encoding requires a little-endian host");
  let byte_length = 0;
  const attributes = {};
  for (const [name, Type] of Object.entries(types)) {
    const array = mesh[name];
    if (!(array instanceof Type))
      throw new Error(`Invalid mesh attribute: ${name}`);
    attributes[name] = {
      offset: byte_length,
      length: array.length,
      bytes: array.byteLength,
    };
    byte_length = align(byte_length + array.byteLength);
  }
  const header = encoder.encode(
    stable_json({
      ...metadata,
      magic: MAGIC,
      profile,
      vertex_count: mesh.vertex_count,
      triangle_count: mesh.triangle_count,
      maximum_height: mesh.maximum_height,
      source_sha256: mesh.source_sha256,
      byte_length,
      attributes,
    }),
  );
  const payload_offset = 16 + align(header.length);
  const raw = new Uint8Array(payload_offset + byte_length);
  raw.set(encoder.encode(MAGIC));
  new DataView(raw.buffer).setUint32(8, header.length, true);
  raw.set(header, 16);
  for (const name of Object.keys(types)) {
    const array = mesh[name];
    raw.set(
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
      payload_offset + attributes[name].offset,
    );
  }
  return raw;
}
