import { asset_relative_path } from "../FractoAssetArchive.js";
import {
  canonical_manifest,
  transfer_error,
  transfer_hash,
} from "./InstrumentTransfer.js";

export function asset_file_path(value) {
  try {
    if (
      typeof value !== "string" ||
      value.includes("\\") ||
      asset_relative_path(value) !== value ||
      value.split("/").some((part) => part.startsWith("."))
    )
      throw new Error();
  } catch {
    throw transfer_error("invalid_path", 400);
  }
  return value;
}
export const canonical_asset_manifest = (value) =>
  canonical_manifest(value, {
    path_validator: asset_file_path,
    allow_empty: true,
  });

/** Source catalog owns the only allowed publication roots; no arbitrary paths. */
export function asset_catalog(text) {
  let catalog;
  try {
    catalog = JSON.parse(text);
  } catch {
    throw transfer_error("invalid_manifest", 400);
  }
  if (
    catalog?.schema_version !== 1 ||
    !Array.isArray(catalog.assets) ||
    catalog.assets.length > 2000
  )
    throw transfer_error("invalid_manifest", 400);
  const ids = new Set(),
    roots = new Set();
  for (const item of catalog.assets) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(item.id) ||
      ids.has(item.id)
    )
      throw transfer_error("invalid_manifest", 400);
    const record = asset_file_path(item.record),
      parts = record.split("/");
    if (
      parts.length !== 3 ||
      !["ingredients", "composites", "environments", "media", "midi"].includes(
        parts[0],
      ) ||
      parts[1] !== item.id ||
      parts[2] !== "asset.json" ||
      roots.has(record.toLowerCase())
    )
      throw transfer_error("invalid_manifest", 400);
    ids.add(item.id);
    roots.add(record.toLowerCase());
  }
  return catalog;
}
export function validate_asset_package(value, catalog_text) {
  const manifest = canonical_asset_manifest(value),
    catalog = asset_catalog(catalog_text);
  const catalog_file = manifest.files.find((file) => file.kind === "catalog");
  if (
    catalog_file.bytes !== Buffer.byteLength(catalog_text) ||
    transfer_hash(catalog_text) !== manifest.catalog_sha256
  )
    throw transfer_error("invalid_manifest", 400);
  const roots = catalog.assets.map((item) =>
    item.record.slice(0, -"asset.json".length),
  );
  for (const file of manifest.files) {
    if (file.relative_path === "catalog.json") continue;
    const owner = roots.find((root) => file.relative_path.startsWith(root));
    if (
      !owner ||
      file.kind !==
        (file.relative_path === owner + "asset.json" ? "index" : "original")
    )
      throw transfer_error("invalid_manifest", 400);
  }
  for (const item of catalog.assets)
    if (
      !manifest.files.some(
        (file) => file.relative_path === item.record && file.kind === "index",
      )
    )
      throw transfer_error("invalid_manifest", 400);
  return manifest;
}
