import { MESH_VALIDATION_VERSION } from "./InventoryJournal.js";
import { stable_json } from "./Identity.js";

// This is an assertion from an authenticated, configured peer, not a signature
// or an authority supplied by a browser. Only emit after validating actual bytes
// against a durable local receipt. Namespace binds the complete build profile.
export const MESH_PEER_VALIDATION = "validated-peer-v1";
export function mesh_validation_receipt(code, record, identity) {
  return {
    version: MESH_VALIDATION_VERSION,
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
    stable_json(receipt) ===
      stable_json(mesh_validation_receipt(code, record, identity))
  );
}
