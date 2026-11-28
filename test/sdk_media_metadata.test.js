import assert from "node:assert/strict";
import test from "node:test";
import {
  catalog_category_kind,
  model_category_from_path,
} from "@fracto/sdk/FractoEnvironmentCatalog.js";
import {
  media_metadata_or_null,
  media_type_for_format,
  validate_media_metadata,
} from "@fracto/sdk/FractoMediaMetadata.js";

const image = {
  schema_version: 1,
  type: "image",
  format: "jpg",
  width: 1024,
  height: 768,
  duration_s: null,
  frame_rate: null,
  video_codec: null,
  audio_codec: null,
};
const video = {
  ...image,
  type: "video",
  format: "mp4",
  duration_s: 16,
  frame_rate: 30,
  video_codec: "h264",
  audio_codec: "aac",
};

test("media shares the catalog; only its kind differs from 3D categories", () => {
  assert.equal(catalog_category_kind("media"), "media");
  for (const category of ["material", "component", "area"])
    assert.equal(catalog_category_kind(category), "model");
  assert.equal(
    model_category_from_path("media/screen-pong/asset.json"),
    "media",
  );
  assert.throws(() => catalog_category_kind("sound"), /invalid_record/);
});

test("media metadata validates images, video and audio by their facts", () => {
  assert.equal(validate_media_metadata(image), image);
  assert.equal(validate_media_metadata(video), video);
  assert.equal(
    validate_media_metadata({
      ...video,
      type: "audio",
      format: "mp3",
      width: null,
      height: null,
      frame_rate: null,
      video_codec: null,
    }).type,
    "audio",
  );
  assert.equal(media_type_for_format("PNG"), "image");
  assert.equal(media_type_for_format("glb"), null);
  for (const bad of [
    { ...image, format: "mp4" },
    { ...image, duration_s: 3 },
    { ...video, duration_s: null },
    { ...image, width: 0 },
    { ...image, extra: true },
    { ...video, video_codec: "h 264" },
  ])
    assert.throws(() => validate_media_metadata(bad), /invalid_media_metadata/);
  assert.equal(media_metadata_or_null({ model_category: "material" }), null);
  assert.equal(
    media_metadata_or_null({ model_category: "media", media: image }),
    image,
  );
});
