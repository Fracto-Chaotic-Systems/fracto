import { frame, unframe } from "./BlockFrames.js";
import { MESH_BATCH_BYTES, OPERATOR_REPLICATION_FILES, mesh_sync_error } from "./SyncProtocol.js";

export const REPLICA_TYPE = "application/x-fracto-replica";
export function encodeReplica({ files, ...header }) {
  const descriptors = files.map(({data, ...record}) => record);
  return Buffer.from(frame({ ...header, files: descriptors }, files.map(f => f.data),
    MESH_BATCH_BYTES).buffer);
}
export function decodeReplica(bytes) {
  try {
    const { header, parts } = unframe(bytes, MESH_BATCH_BYTES);
    const { files, lengths, version, ...envelope } = header;
    if (!Array.isArray(files) || files.length !== parts.length ||
        files.length > OPERATOR_REPLICATION_FILES) throw Error();
    return { ...envelope, files: files.map((file, i) => {
      if (file.record.bytes !== parts[i].length) throw Error();
      return { ...file, data: Buffer.from(parts[i].buffer, parts[i].byteOffset, parts[i].length) };
    }) };
  } catch {
    throw mesh_sync_error("invalid_mesh_request", 400);
  }
}
