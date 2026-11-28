import assert from "node:assert/strict";
import test from "node:test";
import {
  media_feed_contains,
  media_feed_file,
  validate_media_feed,
  validate_media_feeds_config,
  validate_media_hints,
} from "@fracto/sdk/FractoMediaFeed.js";

const config = {
  schema_version: 1,
  feeds: {
    "tv-screens": {
      folder: "tv screens",
      include_subfolders: true,
      hints: { "screen-a": { zoom_out: { x: 0.4, y: 0.2, width: 0.25 } } },
    },
  },
};

test("feed configuration names a folder and optional display hints", () => {
  assert.equal(validate_media_feeds_config(config), config);
  const feed = config.feeds["tv-screens"];
  assert.ok(media_feed_contains(feed, "tv screens"));
  assert.ok(media_feed_contains(feed, "tv screens/later"));
  assert.ok(!media_feed_contains(feed, "tv screensaver"));
  assert.ok(
    !media_feed_contains(
      { ...feed, include_subfolders: false },
      "tv screens/later",
    ),
  );
  for (const bad of [
    { ...config, schema_version: 2 },
    { schema_version: 1, feeds: { "TV Screens": config.feeds["tv-screens"] } },
    { schema_version: 1, feeds: { x: { ...feed, folder: "" } } },
  ])
    assert.throws(() => validate_media_feeds_config(bad));
  assert.throws(() =>
    validate_media_hints({ zoom_out: { x: 2, y: 0, width: 0.5 } }),
  );
  assert.throws(() => validate_media_hints({ speed: 3 }));
});

test("served feeds carry content-addressed files", () => {
  const item = {
    id: "screen-a",
    name: "a",
    type: "video",
    format: "mp4",
    sha256: "a".repeat(64),
    width: 640,
    height: 480,
    duration_s: 16,
    file: media_feed_file("screen-a", "a".repeat(64), "mp4"),
    hints: {},
  };
  const feed = {
    schema_version: 1,
    feed: "tv-screens",
    folder: "tv screens",
    items: [item],
  };
  assert.equal(validate_media_feed(feed), feed);
  for (const bad of [
    { ...item, file: "files/screen-a/other.mp4" },
    { ...item, format: "png" },
    { ...item, extra: 1 },
  ])
    assert.throws(() => validate_media_feed({ ...feed, items: [bad] }));
  assert.throws(() => validate_media_feed({ ...feed, items: [item, item] }));
});
