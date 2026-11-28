import { normalize_model_folder } from "./FractoEnvironmentCatalog.js";
import { MEDIA_FORMATS } from "./FractoMediaMetadata.js";

// Media feeds: named, read-only playback lists drawn from media catalog folders.
// A feed's contents are whatever media records are in its folder now, so media
// added to the folder joins the feed without a code change. Optional per-record
// display hints (data, not code) refine how a player shows an item.
const fail = (code = "invalid_media_feed") => {
  throw new Error(code);
};
const key_pattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const id_pattern = /^[a-z][a-z0-9-]{0,63}$/;
const digest = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const plain = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const exact = (value, keys) =>
  plain(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const fraction = (value) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= 1;

export function validate_media_feed_key(key) {
  if (typeof key !== "string" || key.length > 64 || !key_pattern.test(key))
    fail("invalid_media_feed_key");
  return key;
}

/** Display hints: `zoom_out` reveals an image from a focal region to its whole frame. */
export function validate_media_hints(hints) {
  if (!plain(hints) || Object.keys(hints).some((key) => key !== "zoom_out"))
    fail();
  if (Object.hasOwn(hints, "zoom_out")) {
    const zoom = hints.zoom_out;
    if (
      !exact(zoom, ["x", "y", "width"]) ||
      !fraction(zoom.x) ||
      !fraction(zoom.y) ||
      !fraction(zoom.width) ||
      zoom.width === 0
    )
      fail();
  }
  return hints;
}

/** The asset service's `models/media/feeds.json`. */
export function validate_media_feeds_config(config) {
  if (
    !exact(config, ["schema_version", "feeds"]) ||
    config.schema_version !== 1 ||
    !plain(config.feeds) ||
    Object.keys(config.feeds).length > 100
  )
    fail();
  for (const [key, feed] of Object.entries(config.feeds)) {
    validate_media_feed_key(key);
    if (
      !exact(feed, ["folder", "include_subfolders", "hints"]) ||
      !normalize_model_folder(feed.folder) ||
      normalize_model_folder(feed.folder) !== feed.folder ||
      typeof feed.include_subfolders !== "boolean" ||
      !plain(feed.hints) ||
      Object.keys(feed.hints).some((id) => !id_pattern.test(id))
    )
      fail();
    Object.values(feed.hints).forEach(validate_media_hints);
  }
  return config;
}

/** Whether a record's folder belongs to a feed. */
export const media_feed_contains = (feed, folder_path) => {
  const folder = normalize_model_folder(folder_path ?? "");
  return (
    folder === feed.folder ||
    (feed.include_subfolders && folder.startsWith(feed.folder + "/"))
  );
};

/** Content-addressed file path of a feed item, relative to the feed runtime root. */
export const media_feed_file = (id, sha256, format) =>
  `files/${id}/${sha256}.${format}`;

const FEED_ITEM_KEYS = [
  "id",
  "name",
  "type",
  "format",
  "sha256",
  "width",
  "height",
  "duration_s",
  "file",
  "hints",
];
/** A feed as served to players: the folder's current media, sorted by id. */
export function validate_media_feed(feed) {
  if (
    !exact(feed, ["schema_version", "feed", "folder", "items"]) ||
    feed.schema_version !== 1 ||
    !Array.isArray(feed.items) ||
    feed.items.length > 2000
  )
    fail();
  validate_media_feed_key(feed.feed);
  if (normalize_model_folder(feed.folder) !== feed.folder || !feed.folder)
    fail();
  const seen = new Set();
  for (const item of feed.items) {
    if (
      !exact(item, FEED_ITEM_KEYS) ||
      !id_pattern.test(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== "string" ||
      item.name.length > 255 ||
      !Object.hasOwn(MEDIA_FORMATS, item.type) ||
      !MEDIA_FORMATS[item.type].includes(item.format) ||
      !digest(item.sha256) ||
      item.file !== media_feed_file(item.id, item.sha256, item.format) ||
      ![item.width, item.height].every(
        (value) => value === null || (Number.isInteger(value) && value > 0),
      ) ||
      !(
        item.duration_s === null ||
        (typeof item.duration_s === "number" && item.duration_s > 0)
      )
    )
      fail();
    validate_media_hints(item.hints);
    seen.add(item.id);
  }
  return feed;
}
