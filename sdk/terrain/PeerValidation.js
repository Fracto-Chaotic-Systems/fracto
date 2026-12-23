import { window_fields } from "./Dependencies.js";
import { validation_version } from "./InventoryJournal.js";
import {
  TERRAIN_MESH_PROFILE,
  TERRAIN_MESH_PROFILE_V2,
  TERRAIN_MESH_PROFILE_V3,
} from "./Profile.js";
import { stable_json } from "./Identity.js";

// This is an assertion from an authenticated, configured peer, not a signature
// or an authority supplied by a browser. Only emit after validating actual bytes
// against a durable local receipt. Namespace binds the complete build profile.
export const MESH_PEER_VALIDATION = "validated-peer-v1";
export const WINDOW_PEER_VALIDATION_V3 = "validated-peer-v3";
export const WINDOW_PEER_VALIDATION = "validated-peer-v2";
export function mesh_validation_receipt(code, record, identity) {
  return {
    version: validation_version(record, identity.profile),
    ...window_fields(record, identity.profile),
    short_code: code,
    sha256: record.sha256,
    bytes: record.bytes,
    namespace: identity.namespace,
    source_generation: identity.source_generation,
    profile: identity.profile,
  };
}
export function matches_peer_validation(receipt, code, record, identity) {
  return (
    Boolean(receipt) &&
    stable_json(identity.profile) ===
      stable_json(
        record.window_sha256
          ? identity.profile?.version === 3
            ? TERRAIN_MESH_PROFILE_V3
            : TERRAIN_MESH_PROFILE_V2
          : TERRAIN_MESH_PROFILE,
      ) &&
    stable_json(receipt) ===
      stable_json(mesh_validation_receipt(code, record, identity))
  );
}
