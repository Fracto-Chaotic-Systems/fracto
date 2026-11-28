import { preview_component_variant } from "./FractoComponentVariant.js";

// Publication log: the release history of a component for play, newest first.
// Each entry is a deliberate publish decision with a commit-like message. The
// message lives here, never in the content-addressed release manifest, so the
// same scene always produces the same release.
export const PUBLICATION_SCHEMA_VERSION = 1;
export const PUBLICATION_MESSAGE_LIMIT = 200;
export const PUBLICATION_LOG_LIMIT = 1000;

const fail = (code = "invalid_component_publication") => {
  throw new Error(code);
};
const digest = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const key_pattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const exact = (value, keys) => {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    fail();
};

export function validate_publication_key(key) {
  if (typeof key !== "string" || key.length > 64 || !key_pattern.test(key))
    fail("invalid_publication_key");
  return key;
}

// Publication key for a component without one yet: its name as a slug.
export function publication_key_from_name(name) {
  const key = String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  return validate_publication_key(key);
}

export function validate_publication_message(message) {
  if (typeof message !== "string") fail("invalid_publication_message");
  const trimmed = message.trim().replace(/\s+/g, " ");
  if (
    !trimmed ||
    trimmed.length > PUBLICATION_MESSAGE_LIMIT ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  )
    fail("invalid_publication_message");
  return trimmed;
}

// A variant is a past decision carried forward with every publish: its base
// moves to the published revision, and it must still apply there.
export function rebase_component_variant(variant, revision) {
  return { ...variant, base: { ...variant.base, scene_revision: revision } };
}

function validate_publication_variant(variant, entry) {
  exact(variant, [
    "key",
    "name",
    "revision",
    "base",
    "role_groups",
    "overrides",
  ]);
  exact(variant.base, ["component_id", "scene_revision"]);
  if (
    !key_pattern.test(variant.key) ||
    typeof variant.name !== "string" ||
    !variant.name.trim() ||
    variant.name.length > 120 ||
    !Number.isInteger(variant.revision) ||
    variant.revision < 1 ||
    variant.base.scene_revision !== entry.source_revision ||
    !variant.role_groups ||
    typeof variant.role_groups !== "object" ||
    Array.isArray(variant.role_groups) ||
    !Array.isArray(variant.overrides)
  )
    fail();
}

export function validate_publication_entry(entry) {
  exact(entry, [
    "release",
    "source_revision",
    "source_document_sha256",
    "previous_release",
    "published_at",
    "message",
    "variants",
  ]);
  if (
    !digest(entry.release) ||
    !Number.isInteger(entry.source_revision) ||
    entry.source_revision < 1 ||
    !digest(entry.source_document_sha256) ||
    !(entry.previous_release === null || digest(entry.previous_release)) ||
    typeof entry.published_at !== "string" ||
    Number.isNaN(Date.parse(entry.published_at)) ||
    entry.message !== validate_publication_message(entry.message) ||
    !Array.isArray(entry.variants) ||
    entry.variants.length > 100 ||
    new Set(entry.variants.map((v) => v?.key)).size !== entry.variants.length
  )
    fail();
  for (const variant of entry.variants)
    validate_publication_variant(variant, entry);
  return entry;
}

export function validate_publication_log(log) {
  exact(log, ["schema_version", "key", "component_id", "entries"]);
  if (
    log.schema_version !== PUBLICATION_SCHEMA_VERSION ||
    typeof log.component_id !== "string" ||
    !uuid.test(log.component_id) ||
    !Array.isArray(log.entries) ||
    !log.entries.length ||
    log.entries.length > PUBLICATION_LOG_LIMIT
  )
    fail();
  validate_publication_key(log.key);
  log.entries.forEach((entry, i) => {
    validate_publication_entry(entry);
    const older = log.entries[i + 1];
    if (entry.previous_release !== (older ? older.release : null)) fail();
    if (older && entry.source_revision < older.source_revision) fail();
  });
  return log;
}

// The release the game plays: the newest publish decision.
export const current_publication = (log) => log?.entries[0] ?? null;

// Resolve a published variant for play against the published scene.
export function published_variant_document(document, entry, variant_key) {
  const variant = entry.variants.find((v) => v.key === variant_key);
  if (!variant) fail("unknown_published_variant");
  return preview_component_variant(document, variant, entry.source_revision);
}

// Stable bytes for writing a log file.
export const publication_log_json = (log) =>
  JSON.stringify(validate_publication_log(log), null, 2) + "\n";
